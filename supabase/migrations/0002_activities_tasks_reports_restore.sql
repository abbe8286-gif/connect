-- Connect CRM 0002: activities, tasks, saved reports, configurable stages and
-- categories, date-outcome values, dashboard layout and transactional backup restore.
-- Additive only: no existing rows are changed or removed.

-- ---------------------------------------------------------------------------
-- Configuration columns
-- ---------------------------------------------------------------------------

-- Stages referenced by history cannot be deleted (stage_events keeps the FK), so they are hidden instead.
alter table public.stages add column hidden boolean not null default false;

alter table public.profiles
  add column date_outcomes text[] not null default array['Mutual interest', 'Unsure', 'Not continuing', 'No outcome recorded'],
  add column dashboard_widgets text[];

-- ---------------------------------------------------------------------------
-- Activities: interactions with a connection (calls, messages, meetings, ...)
-- ---------------------------------------------------------------------------

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  connection_id uuid not null,
  type text not null check (type in ('call', 'message', 'meeting', 'interaction', 'other')),
  occurred_at timestamptz not null default now(),
  notes text check (notes is null or length(notes) <= 500),
  date_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, connection_id) references public.connections (owner_id, id) on delete cascade,
  foreign key (date_id, connection_id) references public.dates (id, connection_id) on delete set null (date_id)
);

-- ---------------------------------------------------------------------------
-- Tasks and follow-ups
-- ---------------------------------------------------------------------------

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 120),
  connection_id uuid,
  date_id uuid,
  due_at timestamptz,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  notes text check (notes is null or length(notes) <= 1000),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_id is null or connection_id is not null),
  foreign key (owner_id, connection_id) references public.connections (owner_id, id) on delete cascade,
  foreign key (date_id, connection_id) references public.dates (id, connection_id) on delete set null (date_id)
);

-- ---------------------------------------------------------------------------
-- Saved report configurations (validated client-side against an allowlist)
-- ---------------------------------------------------------------------------

create table public.saved_reports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  config jsonb not null check (jsonb_typeof(config) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index on public.activities (owner_id, occurred_at);
create index on public.activities (connection_id);
create index on public.tasks (owner_id, due_at);
create index on public.tasks (connection_id);
create index on public.saved_reports (owner_id);

create trigger activities_updated_at before update on public.activities for each row execute function public.set_updated_at();
create trigger tasks_updated_at before update on public.tasks for each row execute function public.set_updated_at();
create trigger saved_reports_updated_at before update on public.saved_reports for each row execute function public.set_updated_at();

alter table public.activities enable row level security;
alter table public.tasks enable row level security;
alter table public.saved_reports enable row level security;

create policy "own activities" on public.activities
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "own tasks" on public.tasks
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "own saved reports" on public.saved_reports
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Stage history: restores insert their own history, so the trigger stands down.
-- ---------------------------------------------------------------------------

create or replace function public.log_stage_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_reason text := nullif(current_setting('crm.stage_reason', true), '');
begin
  if current_setting('crm.restoring', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    insert into public.stage_events (owner_id, connection_id, from_stage_id, to_stage_id, reason)
    values (new.owner_id, new.id, null, new.stage_id, v_reason);
  elsif new.stage_id is distinct from old.stage_id then
    insert into public.stage_events (owner_id, connection_id, from_stage_id, to_stage_id, reason)
    values (new.owner_id, new.id, old.stage_id, new.stage_id, v_reason);
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Backup restore: one transaction, runs as the caller so RLS applies to every row.
--   replace: deletes the caller's data, then inserts the backup.
--   merge:   inserts backup rows whose ids do not exist yet; existing rows are kept.
-- The client remaps ids before a replace so a backup can be restored into any account.
-- ---------------------------------------------------------------------------

create or replace function public.restore_backup(p_data jsonb, p_mode text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_counts jsonb := '{}'::jsonb;
  v_rows int;
begin
  if v_owner is null then
    raise exception 'Not signed in';
  end if;
  if p_mode not in ('replace', 'merge') then
    raise exception 'Unknown restore mode: %', p_mode;
  end if;

  perform set_config('crm.restoring', 'on', true);

  if p_mode = 'replace' then
    delete from public.expenses where owner_id = v_owner;
    delete from public.budgets where owner_id = v_owner;
    delete from public.tasks where owner_id = v_owner;
    delete from public.saved_reports where owner_id = v_owner;
    delete from public.connections where owner_id = v_owner; -- cascades dates, activities, stage history
    delete from public.stages where owner_id = v_owner;
    delete from public.expense_categories where owner_id = v_owner;

    update public.profiles set
      base_currency = coalesce(p_data -> 'profile' ->> 'base_currency', base_currency),
      timezone = coalesce(p_data -> 'profile' ->> 'timezone', timezone),
      sources = case when p_data -> 'profile' ? 'sources'
        then array(select jsonb_array_elements_text(p_data -> 'profile' -> 'sources')) else sources end,
      date_outcomes = case when p_data -> 'profile' ? 'date_outcomes'
        then array(select jsonb_array_elements_text(p_data -> 'profile' -> 'date_outcomes')) else date_outcomes end
    where id = v_owner;
  end if;

  insert into public.stages (id, owner_id, name, position, kind, color, hidden)
  select r.id, v_owner, r.name, r.position, r.kind, r.color, coalesce(r.hidden, false)
  from jsonb_to_recordset(coalesce(p_data -> 'stages', '[]')) as r(id uuid, name text, position int, kind text, color text, hidden boolean)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('stages', v_rows);

  insert into public.expense_categories (id, owner_id, label, position, active)
  select r.id, v_owner, r.label, r.position, coalesce(r.active, true)
  from jsonb_to_recordset(coalesce(p_data -> 'categories', '[]')) as r(id uuid, label text, position int, active boolean)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('categories', v_rows);

  insert into public.connections (id, owner_id, display_name, city, source, first_contact_on, stage_id, goals, notes, archived_at, created_at, updated_at)
  select r.id, v_owner, r.display_name, r.city, r.source, r.first_contact_on, r.stage_id, r.goals, r.notes, r.archived_at,
    coalesce(r.created_at, now()), coalesce(r.updated_at, now())
  from jsonb_to_recordset(coalesce(p_data -> 'connections', '[]')) as r(
    id uuid, display_name text, city text, source text, first_contact_on date, stage_id uuid, goals text, notes text,
    archived_at timestamptz, created_at timestamptz, updated_at timestamptz)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('connections', v_rows);

  insert into public.stage_events (id, owner_id, connection_id, from_stage_id, to_stage_id, reason, changed_at)
  select r.id, v_owner, r.connection_id, r.from_stage_id, r.to_stage_id, r.reason, r.changed_at
  from jsonb_to_recordset(coalesce(p_data -> 'stageEvents', '[]')) as r(
    id uuid, connection_id uuid, from_stage_id uuid, to_stage_id uuid, reason text, changed_at timestamptz)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('stageEvents', v_rows);

  insert into public.dates (id, owner_id, connection_id, starts_at, ends_at, status, venue, planned_cost, outcome, notes, created_at, updated_at)
  select r.id, v_owner, r.connection_id, r.starts_at, r.ends_at, r.status, r.venue, r.planned_cost, r.outcome, r.notes,
    coalesce(r.created_at, now()), coalesce(r.updated_at, now())
  from jsonb_to_recordset(coalesce(p_data -> 'dates', '[]')) as r(
    id uuid, connection_id uuid, starts_at timestamptz, ends_at timestamptz, status text, venue text,
    planned_cost numeric, outcome text, notes text, created_at timestamptz, updated_at timestamptz)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('dates', v_rows);

  insert into public.expenses (id, owner_id, connection_id, date_id, category_id, spent_on, amount, currency, exchange_rate, description, created_at, updated_at)
  select r.id, v_owner, r.connection_id, r.date_id, r.category_id, r.spent_on, r.amount, r.currency, r.exchange_rate, r.description,
    coalesce(r.created_at, now()), coalesce(r.updated_at, now())
  from jsonb_to_recordset(coalesce(p_data -> 'expenses', '[]')) as r(
    id uuid, connection_id uuid, date_id uuid, category_id uuid, spent_on date, amount numeric, currency text,
    exchange_rate numeric, description text, created_at timestamptz, updated_at timestamptz)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('expenses', v_rows);

  insert into public.budgets (id, owner_id, month, limit_amount, currency, connection_id)
  select r.id, v_owner, r.month, r.limit_amount, r.currency, r.connection_id
  from jsonb_to_recordset(coalesce(p_data -> 'budgets', '[]')) as r(id uuid, month date, limit_amount numeric, currency text, connection_id uuid)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('budgets', v_rows);

  insert into public.activities (id, owner_id, connection_id, type, occurred_at, notes, date_id)
  select r.id, v_owner, r.connection_id, r.type, r.occurred_at, r.notes, r.date_id
  from jsonb_to_recordset(coalesce(p_data -> 'activities', '[]')) as r(
    id uuid, connection_id uuid, type text, occurred_at timestamptz, notes text, date_id uuid)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('activities', v_rows);

  insert into public.tasks (id, owner_id, title, connection_id, date_id, due_at, priority, notes, completed_at)
  select r.id, v_owner, r.title, r.connection_id, r.date_id, r.due_at, r.priority, r.notes, r.completed_at
  from jsonb_to_recordset(coalesce(p_data -> 'tasks', '[]')) as r(
    id uuid, title text, connection_id uuid, date_id uuid, due_at timestamptz, priority text, notes text, completed_at timestamptz)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('tasks', v_rows);

  insert into public.saved_reports (id, owner_id, name, config)
  select r.id, v_owner, r.name, r.config
  from jsonb_to_recordset(coalesce(p_data -> 'savedReports', '[]')) as r(id uuid, name text, config jsonb)
  on conflict (id) do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('savedReports', v_rows);

  perform set_config('crm.restoring', 'off', true);
  return v_counts;
end;
$$;

revoke execute on function public.restore_backup(jsonb, text) from public, anon;
grant execute on function public.restore_backup(jsonb, text) to authenticated;

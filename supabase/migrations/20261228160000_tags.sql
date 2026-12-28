-- Connect CRM: tags and tag assignments, with the same ownership and MFA rules as every other
-- table, plus backup restore support. Additive only: no existing rows are changed or removed.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  category text check (category is null or length(trim(category)) between 1 and 60),
  color text not null default '#64748b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);
-- Names are unique per owner regardless of case and surrounding spaces, archived tags included.
create unique index tags_owner_name on public.tags (owner_id, lower(trim(name)));

-- Composite foreign keys keep both ends of an assignment in the assignment owner's account.
create table public.connection_tags (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  connection_id uuid not null,
  tag_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, connection_id, tag_id),
  foreign key (owner_id, connection_id) references public.connections (owner_id, id) on delete cascade,
  foreign key (owner_id, tag_id) references public.tags (owner_id, id) on delete cascade
);
create index connection_tags_tag on public.connection_tags (owner_id, tag_id);

create trigger tags_updated_at before update on public.tags for each row execute function public.set_updated_at();
create trigger connection_tags_updated_at before update on public.connection_tags for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Access control: signed-in owners only, aal2 once MFA is enrolled (as 0003).
-- ---------------------------------------------------------------------------

revoke all on public.tags, public.connection_tags from public, anon;
grant select, insert, update, delete on public.tags, public.connection_tags to authenticated;

alter table public.tags enable row level security;
alter table public.connection_tags enable row level security;

create policy "own tags" on public.tags
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "own connection tags" on public.connection_tags
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "require mfa when enrolled" on public.tags as restrictive for all to authenticated
  using ((select public.mfa_satisfied())) with check ((select public.mfa_satisfied()));
create policy "require mfa when enrolled" on public.connection_tags as restrictive for all to authenticated
  using ((select public.mfa_satisfied())) with check ((select public.mfa_satisfied()));

-- ---------------------------------------------------------------------------
-- Backup restore (replaces the 0002 version; adds tags and tag assignments).
--   replace: deletes the caller's data, then inserts the backup.
--   merge:   inserts backup rows whose ids do not exist yet; existing rows are kept. A backup
--            tag whose name already exists is not duplicated: its assignments go to the
--            existing tag of that name.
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
    delete from public.connections where owner_id = v_owner; -- cascades dates, activities, stage history, tag assignments
    delete from public.tags where owner_id = v_owner;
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

  -- No conflict target: a tag that clashes on id or on name is skipped.
  insert into public.tags (id, owner_id, name, category, color, archived_at, created_at, updated_at)
  select r.id, v_owner, r.name, r.category, coalesce(r.color, '#64748b'), r.archived_at,
    coalesce(r.created_at, now()), coalesce(r.updated_at, now())
  from jsonb_to_recordset(coalesce(p_data -> 'tags', '[]')) as r(
    id uuid, name text, category text, color text, archived_at timestamptz, created_at timestamptz, updated_at timestamptz)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('tags', v_rows);

  -- Each assignment points at the caller's tag with the backup tag's name, which is the
  -- restored tag itself unless a same-named tag already existed.
  insert into public.connection_tags (id, owner_id, connection_id, tag_id, created_at, updated_at)
  select r.id, v_owner, r.connection_id, coalesce(t.id, r.tag_id), coalesce(r.created_at, now()), coalesce(r.updated_at, now())
  from jsonb_to_recordset(coalesce(p_data -> 'connectionTags', '[]')) as r(
    id uuid, connection_id uuid, tag_id uuid, created_at timestamptz, updated_at timestamptz)
  left join jsonb_to_recordset(coalesce(p_data -> 'tags', '[]')) as bt(id uuid, name text) on bt.id = r.tag_id
  left join public.tags t on t.owner_id = v_owner and lower(trim(t.name)) = lower(trim(bt.name))
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  v_counts := v_counts || jsonb_build_object('connectionTags', v_rows);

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

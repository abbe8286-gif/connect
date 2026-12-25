-- Connect CRM: initial schema (MVP).
-- Apply in the Supabase SQL editor or with `supabase db push`. Requires Postgres 15+.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  base_currency char(3) not null default 'SEK' check (base_currency ~ '^[A-Z]{3}$'),
  timezone text not null default 'Europe/Stockholm',
  sources text[] not null default array['Hinge', 'Tinder', 'Bumble', 'Friends', 'Event', 'Other'],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.stages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  position int not null,
  kind text not null check (kind in ('active', 'closed')),
  color text not null default '#64748b',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);

create table public.connections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 80),
  city text,
  source text,
  first_contact_on date not null default current_date,
  stage_id uuid not null,
  goals text,
  notes text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, stage_id) references public.stages (owner_id, id)
);

create table public.stage_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  connection_id uuid not null,
  from_stage_id uuid,
  to_stage_id uuid not null,
  reason text,
  changed_at timestamptz not null default now(),
  foreign key (owner_id, connection_id) references public.connections (owner_id, id) on delete cascade,
  foreign key (owner_id, from_stage_id) references public.stages (owner_id, id),
  foreign key (owner_id, to_stage_id) references public.stages (owner_id, id)
);

create table public.dates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  connection_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  status text not null default 'planned' check (status in ('planned', 'completed', 'cancelled', 'postponed')),
  venue text,
  planned_cost numeric(12, 2) check (planned_cost >= 0),
  outcome text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at),
  unique (owner_id, id),
  unique (id, connection_id),
  foreign key (owner_id, connection_id) references public.connections (owner_id, id) on delete cascade
);

create table public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 40),
  position int not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  connection_id uuid,
  date_id uuid,
  category_id uuid not null,
  spent_on date not null default current_date,
  amount numeric(12, 2) not null check (amount > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  exchange_rate numeric(14, 6) not null default 1 check (exchange_rate > 0),
  base_amount numeric(12, 2) generated always as (round(amount * exchange_rate, 2)) stored,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_id is null or connection_id is not null),
  foreign key (owner_id, connection_id) references public.connections (owner_id, id) on delete set null (connection_id),
  foreign key (owner_id, date_id) references public.dates (owner_id, id) on delete set null (date_id),
  foreign key (date_id, connection_id) references public.dates (id, connection_id) on delete set null (date_id),
  foreign key (owner_id, category_id) references public.expense_categories (owner_id, id)
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  limit_amount numeric(12, 2) not null check (limit_amount >= 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  connection_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (owner_id, month, connection_id),
  foreign key (owner_id, connection_id) references public.connections (owner_id, id) on delete cascade
);

create index on public.connections (owner_id, stage_id);
create index on public.stage_events (owner_id, connection_id, changed_at);
create index on public.dates (owner_id, starts_at);
create index on public.dates (connection_id);
create index on public.expenses (owner_id, spent_on);
create index on public.expenses (connection_id);
create index on public.expenses (date_id);
create index on public.budgets (owner_id, month);

-- updated_at maintenance
create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger stages_updated_at before update on public.stages for each row execute function public.set_updated_at();
create trigger connections_updated_at before update on public.connections for each row execute function public.set_updated_at();
create trigger dates_updated_at before update on public.dates for each row execute function public.set_updated_at();
create trigger expense_categories_updated_at before update on public.expense_categories for each row execute function public.set_updated_at();
create trigger expenses_updated_at before update on public.expenses for each row execute function public.set_updated_at();
create trigger budgets_updated_at before update on public.budgets for each row execute function public.set_updated_at();

-- Deleting a connection clears expenses.connection_id and (via the cascaded date delete)
-- expenses.date_id in an unspecified order; clearing both together keeps the
-- "date_id requires connection_id" check satisfied whichever runs first.
create or replace function public.expenses_clear_orphan_date()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.connection_id is null then
    new.date_id := null;
  end if;
  return new;
end;
$$;

create trigger expenses_clear_orphan_date before update on public.expenses
for each row execute function public.expenses_clear_orphan_date();

-- ---------------------------------------------------------------------------
-- Stage history: every insert and stage change writes a stage_events row.
-- ---------------------------------------------------------------------------

create or replace function public.log_stage_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_reason text := nullif(current_setting('crm.stage_reason', true), '');
begin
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

create trigger connections_stage_history
after insert or update of stage_id on public.connections
for each row execute function public.log_stage_change();

-- Changes stage and records an optional reason in the same transaction.
-- Runs as the caller, so row-level security still applies.
create or replace function public.change_connection_stage(
  p_connection_id uuid,
  p_stage_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform set_config('crm.stage_reason', coalesce(p_reason, ''), true);
  update public.connections set stage_id = p_stage_id where id = p_connection_id;
  if not found then
    raise exception 'Connection not found';
  end if;
  perform set_config('crm.stage_reason', '', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Defaults for a new account
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);

  insert into public.stages (owner_id, name, position, kind, color) values
    (new.id, 'New connection', 1, 'active', '#64748b'),
    (new.id, 'Initial contact', 2, 'active', '#0ea5e9'),
    (new.id, 'Getting to know', 3, 'active', '#6366f1'),
    (new.id, 'Date scheduled', 4, 'active', '#a855f7'),
    (new.id, 'First date completed', 5, 'active', '#ec4899'),
    (new.id, 'Regular dating', 6, 'active', '#f97316'),
    (new.id, 'Mutually agreed relationship', 7, 'active', '#16a34a'),
    (new.id, 'On hold', 8, 'closed', '#a3a3a3'),
    (new.id, 'No longer in contact', 9, 'closed', '#737373'),
    (new.id, 'Not compatible', 10, 'closed', '#525252');

  insert into public.expense_categories (owner_id, label, position) values
    (new.id, 'Food & drinks', 1),
    (new.id, 'Activities', 2),
    (new.id, 'Transport', 3),
    (new.id, 'Gifts', 4),
    (new.id, 'Subscriptions', 5),
    (new.id, 'Personal care', 6),
    (new.id, 'Other', 7);

  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row-level security: every row belongs to exactly one owner.
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.stages enable row level security;
alter table public.connections enable row level security;
alter table public.stage_events enable row level security;
alter table public.dates enable row level security;
alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;
alter table public.budgets enable row level security;

create policy "own profile" on public.profiles
  for all to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "own stages" on public.stages
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "own connections" on public.connections
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

-- Stage history is append-only: no update or delete policy.
create policy "read own stage events" on public.stage_events
  for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "insert own stage events" on public.stage_events
  for insert to authenticated
  with check (owner_id = (select auth.uid()));

create policy "own dates" on public.dates
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "own expense categories" on public.expense_categories
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "own expenses" on public.expenses
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "own budgets" on public.budgets
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

revoke execute on function public.change_connection_stage(uuid, uuid, text) from public, anon;
grant execute on function public.change_connection_stage(uuid, uuid, text) to authenticated;

-- Connect CRM 0003: once the owner has a verified MFA factor, every data table requires an
-- aal2 session. Accounts without MFA keep working with aal1. A password alone can then no
-- longer read or change data through the API, not just through the UI.

create or replace function public.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors
      where user_id = (select auth.uid()) and status = 'verified'
    );
$$;

revoke execute on function public.mfa_satisfied() from public, anon;
grant execute on function public.mfa_satisfied() to authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'stages', 'connections', 'stage_events', 'dates', 'expense_categories',
    'expenses', 'budgets', 'activities', 'tasks', 'saved_reports'
  ] loop
    execute format(
      'create policy "require mfa when enrolled" on public.%I as restrictive for all to authenticated
         using ((select public.mfa_satisfied())) with check ((select public.mfa_satisfied()))',
      t
    );
  end loop;
end;
$$;

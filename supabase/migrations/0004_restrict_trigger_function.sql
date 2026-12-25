-- Connect CRM 0004: handle_new_user runs only as the auth.users trigger; it must not be
-- callable through the API (Supabase security advisor lints 0028/0029).
revoke execute on function public.handle_new_user() from public, anon, authenticated;

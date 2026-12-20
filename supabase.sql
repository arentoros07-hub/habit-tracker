create table public.ritm_accounts (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  body jsonb not null check (jsonb_typeof(body) = 'object')
);

alter table public.ritm_accounts enable row level security;
revoke all on public.ritm_accounts from anon, authenticated;
grant select, insert, update on public.ritm_accounts to authenticated;

create policy "Own tracker" on public.ritm_accounts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

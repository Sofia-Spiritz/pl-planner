create table public.planner_evidence (
  snapshot text primary key check (snapshot = 'profit'),
  as_of date not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and (payload->>'version') is not distinct from '1'),
  loaded_at timestamptz not null default now()
);

alter table public.planner_evidence enable row level security;
revoke all on public.planner_evidence from public, anon, authenticated;
grant select on public.planner_evidence to authenticated;
grant select, insert, update on public.planner_evidence to service_role;
create policy "Dashboard users read profit evidence" on public.planner_evidence
  for select to authenticated using ((select public.is_dashboard_user()));

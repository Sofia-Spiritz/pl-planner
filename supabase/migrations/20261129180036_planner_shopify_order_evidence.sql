create table public.planner_shopify_batches (
  id text primary key check (id ~ '^[a-f0-9]{64}$'),
  from_day date not null,
  through_day date not null check (through_day >= from_day),
  row_count integer not null check (row_count > 0),
  published boolean not null default false
);
create unique index planner_shopify_single_published on public.planner_shopify_batches (published) where published;
create table public.planner_shopify_lines (
  batch_id text not null references public.planner_shopify_batches (id),
  row_no integer not null check (row_no > 0),
  day date not null,
  order_ref text not null,
  market text not null,
  sku text not null,
  line_type text not null,
  units integer not null,
  gross bigint not null,
  discounts bigint not null,
  reversals bigint not null,
  net_sales bigint not null,
  tax bigint not null,
  shipping bigint not null,
  total bigint not null,
  primary key (batch_id, row_no)
);
create index planner_shopify_sku_day on public.planner_shopify_lines (sku, day, row_no) where line_type = 'product';
create index planner_shopify_order_ref on public.planner_shopify_lines (order_ref, day, row_no);
alter table public.planner_shopify_batches enable row level security;
alter table public.planner_shopify_lines enable row level security;
revoke all on public.planner_shopify_batches, public.planner_shopify_lines from public, anon, authenticated;
grant select on public.planner_shopify_batches, public.planner_shopify_lines to authenticated;
grant select, insert, update on public.planner_shopify_batches, public.planner_shopify_lines to service_role;
create policy "Dashboard users read published Shopify batches" on public.planner_shopify_batches
  for select to authenticated using (published and (select public.is_dashboard_user()));
create policy "Dashboard users read published Shopify lines" on public.planner_shopify_lines
  for select to authenticated using ((select public.is_dashboard_user()) and exists (
    select 1 from public.planner_shopify_batches b where b.id = batch_id and b.published
  ));

-- RLS separation regression test for the live portal schema.
-- Uses only synthetic users and rows, and wraps all fixture writes in a transaction
-- that is rolled back at the end. Run with pgTAP on a disposable/test database,
-- never against the production project.
begin;

select plan(10);

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) values
  ('90000000-0000-4000-8000-000000000101', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'rls-supplier-a@example.invalid', '', now(), now(), now(), '{}', '{}'),
  ('90000000-0000-4000-8000-000000000102', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'rls-supplier-b@example.invalid', '', now(), now(), now(), '{}', '{}'),
  ('90000000-0000-4000-8000-000000000103', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'rls-internal@example.invalid', '', now(), now(), now(), '{}', '{}');

insert into public.suppliers (id, code, name) values
  ('90000000-0000-4000-8000-000000000001', 'RLS-TEST-A', 'Synthetic supplier A'),
  ('90000000-0000-4000-8000-000000000002', 'RLS-TEST-B', 'Synthetic supplier B');

insert into public.profiles (user_id, full_name, role, supplier_id) values
  ('90000000-0000-4000-8000-000000000101', 'Synthetic supplier A user', 'supplier', '90000000-0000-4000-8000-000000000001'),
  ('90000000-0000-4000-8000-000000000102', 'Synthetic supplier B user', 'supplier', '90000000-0000-4000-8000-000000000002'),
  ('90000000-0000-4000-8000-000000000103', 'Synthetic internal user', 'internal', null);

insert into public.orders (id, po_number, supplier_id, material_code, product_name, quantity, status, shared_at) values
  ('90000000-0000-4000-8000-000000000201', 'RLS-TEST-A-SHARED', '90000000-0000-4000-8000-000000000001', 'TEST-A', 'Synthetic shared order A', 10, 'sent', now()),
  ('90000000-0000-4000-8000-000000000202', 'RLS-TEST-A-DRAFT', '90000000-0000-4000-8000-000000000001', 'TEST-A2', 'Synthetic unshared order A', 10, 'draft', null),
  ('90000000-0000-4000-8000-000000000203', 'RLS-TEST-B-SHARED', '90000000-0000-4000-8000-000000000002', 'TEST-B', 'Synthetic shared order B', 10, 'sent', now());

insert into public.order_internal_planning (order_id, unit_cost, currency, internal_notes)
values ('90000000-0000-4000-8000-000000000201', 1.25, 'EUR', 'Synthetic internal-only note');

insert into public.production_plan_lines (id, order_id, planned_quantity, planned_ready_date, status, supplier_id)
values
  ('90000000-0000-4000-8000-000000000301', '90000000-0000-4000-8000-000000000201', 10, current_date, 'planned', '90000000-0000-4000-8000-000000000001'),
  ('90000000-0000-4000-8000-000000000302', '90000000-0000-4000-8000-000000000203', 10, current_date, 'planned', '90000000-0000-4000-8000-000000000002');

insert into public.shipments (id, shipment_number, supplier_id, status)
values
  ('90000000-0000-4000-8000-000000000401', 'RLS-TEST-SHIP-A', '90000000-0000-4000-8000-000000000001', 'draft'),
  ('90000000-0000-4000-8000-000000000402', 'RLS-TEST-SHIP-B', '90000000-0000-4000-8000-000000000002', 'draft');

insert into public.supplier_prices (id, supplier_id, item_code, current_price, currency, changed_by)
values
  ('90000000-0000-4000-8000-000000000501', '90000000-0000-4000-8000-000000000001', 'RLS-TEST-A', 1.25, 'EUR', '90000000-0000-4000-8000-000000000101'),
  ('90000000-0000-4000-8000-000000000502', '90000000-0000-4000-8000-000000000002', 'RLS-TEST-B', 2.50, 'EUR', '90000000-0000-4000-8000-000000000102');

set local role authenticated;
select set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000101', true);
select is((select count(*)::int from public.orders), 1, 'supplier A sees only its shared order');
select is((select count(*)::int from public.orders where id = '90000000-0000-4000-8000-000000000202'), 0, 'supplier A cannot see its unshared order');
select is((select count(*)::int from public.orders where id = '90000000-0000-4000-8000-000000000203'), 0, 'supplier A cannot see supplier B order');
select is((select count(*)::int from public.production_plan_lines), 1, 'supplier A sees only its plan lines');
select is((select count(*)::int from public.shipments), 1, 'supplier A sees only its shipments');
select is((select count(*)::int from public.supplier_prices), 1, 'supplier A sees only its price rows');
select is((select count(*)::int from public.order_internal_planning), 0, 'supplier A cannot read internal planning');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000103', true);
select is((select count(*)::int from public.orders), 3, 'internal profile sees all synthetic orders');
select is((select count(*)::int from public.order_internal_planning), 1, 'internal profile can read internal planning');

select * from finish();
rollback;

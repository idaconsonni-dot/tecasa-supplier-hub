-- RLS separation regression test for the deployed portal schema.
-- All users and rows are synthetic. The deliberate exception at the end rolls
-- the whole fixture block back, so this test never persists or edits live data.
do $rls_test$
declare
  n integer;
begin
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

  insert into public.sap_purchase_supply (
    doc_entry, line_num, doc_num, supplier_code, supplier_name, item_code,
    description, due_date, open_quantity, warehouse_code, sync_run_id, source_updated_at
  ) values
    (900000000001, 0, 900000001, 'P00010', 'Synthetic SAP supplier', 'TEST-A', 'Synthetic PO A', current_date, 10, 'TEST', '90000000-0000-4000-8000-000000000601', now()),
    (900000000002, 0, 900000002, 'P00010', 'Synthetic SAP supplier', 'TEST-B', 'Synthetic PO B', current_date, 10, 'TEST', '90000000-0000-4000-8000-000000000602', now());

  insert into public.production_plan_lines (
    id, order_id, planned_quantity, planned_ready_date, status, supplier_id, sap_doc_entry, sap_line_num, sap_po_number
  ) values
    ('90000000-0000-4000-8000-000000000301', '90000000-0000-4000-8000-000000000201', 10, current_date, 'planned', '90000000-0000-4000-8000-000000000001', 900000000001, 0, 900000001),
    ('90000000-0000-4000-8000-000000000302', '90000000-0000-4000-8000-000000000203', 10, current_date, 'planned', '90000000-0000-4000-8000-000000000002', 900000000002, 0, 900000002);

  insert into public.shipments (id, shipment_number, supplier_id, status)
  values
    ('90000000-0000-4000-8000-000000000401', 'RLS-TEST-SHIP-A', '90000000-0000-4000-8000-000000000001', 'draft'),
    ('90000000-0000-4000-8000-000000000402', 'RLS-TEST-SHIP-B', '90000000-0000-4000-8000-000000000002', 'draft');

  insert into public.supplier_prices (id, supplier_id, item_code, current_price, currency, changed_by)
  values
    ('90000000-0000-4000-8000-000000000501', '90000000-0000-4000-8000-000000000001', 'RLS-TEST-A', 1.25, 'EUR', '90000000-0000-4000-8000-000000000101'),
    ('90000000-0000-4000-8000-000000000502', '90000000-0000-4000-8000-000000000002', 'RLS-TEST-B', 2.50, 'EUR', '90000000-0000-4000-8000-000000000102');

  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000101', true);
  select count(*) into n from public.orders;
  if n <> 1 then raise exception 'supplier A expected 1 shared order, got %', n; end if;
  select count(*) into n from public.orders where id = '90000000-0000-4000-8000-000000000202';
  if n <> 0 then raise exception 'supplier A can read its unshared order'; end if;
  select count(*) into n from public.orders where id = '90000000-0000-4000-8000-000000000203';
  if n <> 0 then raise exception 'supplier A can read supplier B order'; end if;
  select count(*) into n from public.production_plan_lines;
  if n <> 1 then raise exception 'supplier A expected 1 plan line, got %', n; end if;
  select count(*) into n from public.shipments;
  if n <> 1 then raise exception 'supplier A expected 1 shipment, got %', n; end if;
  select count(*) into n from public.supplier_prices;
  if n <> 1 then raise exception 'supplier A expected 1 price row, got %', n; end if;
  select count(*) into n from public.order_internal_planning;
  if n <> 0 then raise exception 'supplier A can read internal planning'; end if;

  perform set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000102', true);
  select count(*) into n from public.orders;
  if n <> 1 then raise exception 'supplier B expected only its shared order, got %', n; end if;
  select count(*) into n from public.production_plan_lines;
  if n <> 1 then raise exception 'supplier B expected only its plan line, got %', n; end if;
  select count(*) into n from public.shipments;
  if n <> 1 then raise exception 'supplier B expected only its shipment, got %', n; end if;
  select count(*) into n from public.supplier_prices;
  if n <> 1 then raise exception 'supplier B expected only its price row, got %', n; end if;

  perform set_config('request.jwt.claim.sub', '90000000-0000-4000-8000-000000000103', true);
  select count(*) into n from public.orders;
  if n <> 3 then raise exception 'internal profile expected all 3 synthetic orders, got %', n; end if;
  select count(*) into n from public.order_internal_planning;
  if n <> 1 then raise exception 'internal profile expected internal planning row, got %', n; end if;

  raise exception using errcode = 'Z0001', message = 'RLS tests passed; fixture rollback follows';
exception
  when sqlstate 'Z0001' then
    raise notice 'RLS separation tests passed; all synthetic fixture rows rolled back.';
end
$rls_test$;

-- Repeatable demo-data seed. It only creates/replaces rows with this script's
-- tenant-scoped fixture IDs and marker text. Run setup_demo_test_users.sql first.
DO $seed$
DECLARE
  tenant_admin_email TEXT := 'replace_with_new_tenant_admin@example.invalid';
  tenant_admin_id UUID;
  demo_tenant_id UUID;
  item_ids UUID[];
  party_ids UUID[];
  expense_id UUID;
  operation_id UUID;
  v_invoice_id UUID;
  fixture_invoice_ids UUID[];
  i INTEGER;
  item_index INTEGER;
  party_index INTEGER;
  invoice_date DATE;
  quantity NUMERIC;
  sale_price NUMERIC;
  total NUMERIC;
  paid NUMERIC;
  payment_type TEXT;
  expense_categories TEXT[] := ARRAY[
    'Diesel', 'Packaging', 'Salary', 'Rent', 'Transport', 'Utilities'
  ];
  expense_notes TEXT;
BEGIN
  IF tenant_admin_email LIKE 'replace_with_%' THEN
    RAISE EXCEPTION 'Replace the tenant-admin email before running this script.';
  END IF;

  SELECT id INTO tenant_admin_id
  FROM auth.users
  WHERE lower(email) = lower(tenant_admin_email);
  IF tenant_admin_id IS NULL THEN
    RAISE EXCEPTION 'Tenant-admin Auth user not found. Run setup_demo_test_users.sql first.';
  END IF;

  SELECT tenant_id INTO demo_tenant_id
  FROM public.tenant_members
  WHERE user_id = tenant_admin_id AND role = 'tenant_admin';
  IF demo_tenant_id IS NULL OR (
    SELECT COUNT(*) FROM public.tenant_members
    WHERE user_id = tenant_admin_id AND role = 'tenant_admin'
  ) <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one tenant_admin membership for the configured user.';
  END IF;

  item_ids := ARRAY[
    md5(demo_tenant_id::TEXT || ':bill-demo:item:1')::UUID,
    md5(demo_tenant_id::TEXT || ':bill-demo:item:2')::UUID,
    md5(demo_tenant_id::TEXT || ':bill-demo:item:3')::UUID
  ];
  party_ids := ARRAY[
    md5(demo_tenant_id::TEXT || ':bill-demo:party:1')::UUID,
    md5(demo_tenant_id::TEXT || ':bill-demo:party:2')::UUID,
    md5(demo_tenant_id::TEXT || ':bill-demo:party:3')::UUID,
    md5(demo_tenant_id::TEXT || ':bill-demo:party:4')::UUID
  ];

  -- Refuse to overwrite any row that uses a fixture ID but is not ours.
  IF EXISTS (
    SELECT 1 FROM public.items
    WHERE id = ANY(item_ids)
      AND (tenant_id <> demo_tenant_id OR name NOT LIKE 'DEMO FIXTURE - %')
  ) OR EXISTS (
    SELECT 1 FROM public.parties
    WHERE id = ANY(party_ids)
      AND (tenant_id <> demo_tenant_id OR name NOT LIKE 'DEMO FIXTURE - %')
  ) THEN
    RAISE EXCEPTION 'A fixture ID is already used by a non-demo record; no data was changed.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.expenses
    WHERE id = ANY(ARRAY(
      SELECT md5(demo_tenant_id::TEXT || ':bill-demo:expense:' || n)::UUID
      FROM generate_series(1, 18) AS series(n)
    ))
      AND (tenant_id <> demo_tenant_id OR COALESCE(notes, '') NOT LIKE 'DEMO FIXTURE:%')
  ) THEN
    RAISE EXCEPTION 'A demo expense ID is already used by a non-demo record; no data was changed.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.stock_adjustments
    WHERE id = ANY(ARRAY(
      SELECT md5(demo_tenant_id::TEXT || ':bill-demo:opening:' || n)::UUID
      FROM generate_series(1, 3) AS series(n)
    ))
      AND (tenant_id <> demo_tenant_id OR notes <> 'DEMO FIXTURE: opening stock')
  ) THEN
    RAISE EXCEPTION 'A demo stock-adjustment ID is already used by a non-demo record.';
  END IF;

  -- Deterministic invoice idempotency IDs identify only invoices created by this seed.
  SELECT COALESCE(array_agg(op.invoice_id), ARRAY[]::UUID[])
  INTO fixture_invoice_ids
  FROM public.invoice_creation_operations op
  WHERE op.tenant_id = demo_tenant_id
    AND op.operation_id = ANY(ARRAY(
      SELECT md5(demo_tenant_id::TEXT || ':bill-demo:invoice:' || n)::UUID
      FROM generate_series(1, 12) AS series(n)
    ));

  IF EXISTS (
    SELECT 1
    FROM public.invoice_creation_operations op
    JOIN public.invoices inv ON inv.id = op.invoice_id
    WHERE op.tenant_id = demo_tenant_id
      AND op.operation_id = ANY(ARRAY(
        SELECT md5(demo_tenant_id::TEXT || ':bill-demo:invoice:' || n)::UUID
        FROM generate_series(1, 12) AS series(n)
      ))
      AND (inv.tenant_id <> demo_tenant_id OR COALESCE(inv.notes, '') NOT LIKE 'DEMO FIXTURE:%')
  ) THEN
    RAISE EXCEPTION 'A demo invoice operation ID is associated with a non-demo invoice.';
  END IF;

  -- Remove only prior fixture audit rows, invoice stock movements, and invoices.
  DELETE FROM public.audit_logs al
  WHERE al.tenant_id = demo_tenant_id
    AND (
      al.record_id = ANY(item_ids)
      OR al.record_id = ANY(party_ids)
      OR al.record_id = ANY(ARRAY(
        SELECT md5(demo_tenant_id::TEXT || ':bill-demo:expense:' || n)::UUID
        FROM generate_series(1, 18) AS series(n)
      ))
      OR al.record_id = ANY(ARRAY(
        SELECT md5(demo_tenant_id::TEXT || ':bill-demo:opening:' || n)::UUID
        FROM generate_series(1, 3) AS series(n)
      ))
      OR al.record_id = ANY(fixture_invoice_ids)
      OR al.new_data->>'invoice_id' = ANY(SELECT unnest(fixture_invoice_ids)::TEXT)
      OR al.new_data->>'reference_id' = ANY(SELECT unnest(fixture_invoice_ids)::TEXT)
    );

  -- Reverse only fixture invoice effects so unrelated test transactions remain intact.
  FOR i IN 1..COALESCE(array_length(fixture_invoice_ids, 1), 0) LOOP
    v_invoice_id := fixture_invoice_ids[i];

    UPDATE public.items it
    SET current_stock = it.current_stock + used.quantity
    FROM (
      SELECT item_id, SUM(quantity) AS quantity
      FROM public.invoice_items ii
      WHERE ii.invoice_id = v_invoice_id AND ii.tenant_id = demo_tenant_id AND ii.item_id IS NOT NULL
      GROUP BY item_id
    ) used
    WHERE it.id = used.item_id AND it.tenant_id = demo_tenant_id;

    UPDATE public.parties p
    SET balance = p.balance - inv.balance_due
    FROM public.invoices inv
    WHERE inv.id = v_invoice_id
      AND inv.tenant_id = demo_tenant_id
      AND inv.payment_type = 'credit'
      AND inv.party_id = p.id
      AND p.tenant_id = demo_tenant_id;
  END LOOP;

  DELETE FROM public.stock_adjustments
  WHERE tenant_id = demo_tenant_id
    AND (
      reference_id = ANY(fixture_invoice_ids)
      OR (item_id = ANY(item_ids) AND notes = 'DEMO FIXTURE: opening stock')
    );
  DELETE FROM public.invoices
  WHERE id = ANY(fixture_invoice_ids) AND tenant_id = demo_tenant_id;

  DELETE FROM public.expenses
  WHERE tenant_id = demo_tenant_id
    AND id = ANY(ARRAY(
      SELECT md5(demo_tenant_id::TEXT || ':bill-demo:expense:' || n)::UUID
      FROM generate_series(1, 18) AS series(n)
    ));

  -- This identity is used by create_invoice's authorization checks and its audit triggers.
  PERFORM set_config('request.jwt.claim.sub', tenant_admin_id::TEXT, TRUE);
  PERFORM set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', tenant_admin_id, 'role', 'authenticated')::TEXT,
    TRUE
  );

  INSERT INTO public.items AS existing_item (
    id, tenant_id, name, unit, sale_price, purchase_price, opening_stock,
    current_stock, low_stock_threshold, hsn_code, deleted_at
  ) VALUES
    (item_ids[1], demo_tenant_id, 'DEMO FIXTURE - Aloo Sev', 'Kg', 180, 145, 300, 300, 25, '210690', NULL),
    (item_ids[2], demo_tenant_id, 'DEMO FIXTURE - Masala Peanuts', 'Kg', 240, 190, 180, 180, 20, '200811', NULL),
    (item_ids[3], demo_tenant_id, 'DEMO FIXTURE - Khakhra Pack', 'Box', 120, 85, 12, 12, 15, '190590', NULL)
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    unit = EXCLUDED.unit,
    sale_price = EXCLUDED.sale_price,
    purchase_price = EXCLUDED.purchase_price,
    opening_stock = EXCLUDED.opening_stock,
    low_stock_threshold = EXCLUDED.low_stock_threshold,
    hsn_code = EXCLUDED.hsn_code,
    deleted_at = NULL
  WHERE existing_item.tenant_id = demo_tenant_id;

  INSERT INTO public.parties AS existing_party (
    id, tenant_id, name, billing_name, phone, address, type, balance, deleted_at
  ) VALUES
    (party_ids[1], demo_tenant_id, 'DEMO FIXTURE - Raj Traders', 'Raj Traders', '9000001001', 'Bhavnagar, Gujarat', 'customer', 0, NULL),
    (party_ids[2], demo_tenant_id, 'DEMO FIXTURE - Krishna Stores', 'Krishna Stores', '9000001002', 'Rajkot, Gujarat', 'customer', 0, NULL),
    (party_ids[3], demo_tenant_id, 'DEMO FIXTURE - Patel Provision', 'Patel Provision', '9000001003', 'Ahmedabad, Gujarat', 'customer', 0, NULL),
    (party_ids[4], demo_tenant_id, 'DEMO FIXTURE - Gujarat Wholesale', 'Gujarat Wholesale', '9000001004', 'Surat, Gujarat', 'supplier', 0, NULL)
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    billing_name = EXCLUDED.billing_name,
    phone = EXCLUDED.phone,
    address = EXCLUDED.address,
    type = EXCLUDED.type,
    deleted_at = NULL
  WHERE existing_party.tenant_id = demo_tenant_id;

  INSERT INTO public.stock_adjustments (
    id, tenant_id, item_id, type, quantity, unit_cost, date, notes
  )
  SELECT
    md5(demo_tenant_id::TEXT || ':bill-demo:opening:' || n)::UUID,
    demo_tenant_id,
    item_ids[n],
    'opening',
    CASE n WHEN 1 THEN 300 WHEN 2 THEN 180 ELSE 12 END,
    CASE n WHEN 1 THEN 145 WHEN 2 THEN 190 ELSE 85 END,
    CURRENT_DATE,
    'DEMO FIXTURE: opening stock'
  FROM generate_series(1, 3) AS series(n);

  -- Seed twelve sales over roughly six months, mixing paid cash and credit sales.
  FOR i IN 1..12 LOOP
    item_index := ((i - 1) % 3) + 1;
    party_index := ((i - 1) % 3) + 1;
    quantity := ((i - 1) % 4) + 1;
    sale_price := CASE item_index WHEN 1 THEN 180 WHEN 2 THEN 240 ELSE 120 END;
    invoice_date := CURRENT_DATE - ((i - 1) * 15);
    payment_type := CASE WHEN i % 3 = 0 THEN 'credit' ELSE 'cash' END;
    total := quantity * sale_price;
    IF payment_type = 'credit' THEN
      paid := total / 2;
    ELSE
      paid := total;
    END IF;
    operation_id := md5(demo_tenant_id::TEXT || ':bill-demo:invoice:' || i)::UUID;

    PERFORM public.create_invoice(
      demo_tenant_id,
      operation_id,
      invoice_date,
      party_ids[party_index],
      CASE party_index
        WHEN 1 THEN 'Raj Traders'
        WHEN 2 THEN 'Krishna Stores'
        ELSE 'Patel Provision'
      END,
      payment_type,
      CASE WHEN i % 2 = 0 THEN 'upi' ELSE 'cash' END,
      paid,
      'DEMO FIXTURE: rolling report sale ' || i,
      jsonb_build_array(jsonb_build_object(
        'item_id', item_ids[item_index],
        'item_name', CASE item_index
          WHEN 1 THEN 'DEMO FIXTURE - Aloo Sev'
          WHEN 2 THEN 'DEMO FIXTURE - Masala Peanuts'
          ELSE 'DEMO FIXTURE - Khakhra Pack'
        END,
        'quantity', quantity,
        'unit', CASE item_index WHEN 3 THEN 'Box' ELSE 'Kg' END,
        'rate', sale_price,
        'tax_percent', 0,
        'discount_percent', 0
      ))
    );
  END LOOP;

  -- Eighteen dated expenses support category and monthly report checks.
  FOR i IN 1..18 LOOP
    expense_id := md5(demo_tenant_id::TEXT || ':bill-demo:expense:' || i)::UUID;
    expense_notes := 'DEMO FIXTURE: rolling report expense ' || i;
    INSERT INTO public.expenses (
      id, tenant_id, date, category, amount, payment_status, payment_mode, notes
    ) VALUES (
      expense_id,
      demo_tenant_id,
      CURRENT_DATE - ((i - 1) * 10),
      expense_categories[((i - 1) % array_length(expense_categories, 1)) + 1],
      350 + (i * 125),
      CASE WHEN i % 5 = 0 THEN 'unpaid' ELSE 'paid' END,
      CASE WHEN i % 3 = 0 THEN 'bank' WHEN i % 3 = 1 THEN 'cash' ELSE 'upi' END,
      expense_notes
    );
  END LOOP;

  RAISE NOTICE 'Demo data seeded in tenant %: 3 items, 4 parties, 12 invoices, 18 expenses.',
    demo_tenant_id;
END;
$seed$;

SELECT t.id AS demo_tenant_id,
       (SELECT COUNT(*) FROM public.items i WHERE i.tenant_id = t.id AND i.name LIKE 'DEMO FIXTURE - %') AS demo_items,
       (SELECT COUNT(*) FROM public.parties p WHERE p.tenant_id = t.id AND p.name LIKE 'DEMO FIXTURE - %') AS demo_parties,
       (SELECT COUNT(*) FROM public.invoices i WHERE i.tenant_id = t.id AND i.notes LIKE 'DEMO FIXTURE:%') AS demo_invoices,
       (SELECT COUNT(*) FROM public.expenses e WHERE e.tenant_id = t.id AND e.notes LIKE 'DEMO FIXTURE:%') AS demo_expenses
FROM public.tenants t
WHERE EXISTS (
  SELECT 1 FROM public.items i
  WHERE i.tenant_id = t.id AND i.name LIKE 'DEMO FIXTURE - %'
)
ORDER BY t.created_at DESC;

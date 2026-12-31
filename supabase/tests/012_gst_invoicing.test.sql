BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(18);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) VALUES
  (
    'c1000000-0000-4000-8000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'gst-admin@example.invalid', '',
    NOW(), NOW(), NOW(), '{}'::JSONB, '{}'::JSONB
  ),
  (
    'c1000000-0000-4000-8000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'gst-worker@example.invalid', '',
    NOW(), NOW(), NOW(), '{}'::JSONB, '{}'::JSONB
  );

INSERT INTO public.tenants (id, name)
VALUES ('c2000000-0000-4000-8000-000000000001', 'GST test tenant');

INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001', 'tenant_admin'),
  ('c2000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000002', 'worker');

-- 1. GSTIN validation
SELECT ok(public.is_valid_gstin('27AAPFU0939F1ZV'), 'valid GSTIN passes checksum');
SELECT ok(NOT public.is_valid_gstin('27AAPFU0939F1Z0'), 'bad checksum GSTIN rejected');
SELECT ok(NOT public.is_valid_gstin('99AAPFU0939F1ZV'), 'invalid state code GSTIN rejected');

-- 2. Legacy invoice remains legacy with NULL GST snapshot
INSERT INTO public.invoices (
  id, tenant_id, party_name, subtotal, tax_amount, discount_amount, total_amount, amount_paid, balance_due
) VALUES (
  'c3000000-0000-4000-8000-000000000001',
  'c2000000-0000-4000-8000-000000000001',
  'Legacy Customer',
  100, 0, 0, 100, 100, 0
);
SELECT is(
  (SELECT document_type FROM public.invoices WHERE id = 'c3000000-0000-4000-8000-000000000001'),
  'legacy',
  'existing invoices default to legacy document_type'
);
SELECT is(
  (SELECT cgst_amount FROM public.invoices WHERE id = 'c3000000-0000-4000-8000-000000000001'),
  NULL::NUMERIC,
  'legacy invoice does not fabricate GST amounts'
);

-- 3. Seller profile RLS: admin can insert, worker cannot
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000002', TRUE);

SELECT throws_ok(
  $$
    INSERT INTO public.tenant_gst_profiles (
      tenant_id, legal_name, gst_registered, gstin, address_line1, city, state_code, state_name
    ) VALUES (
      'c2000000-0000-4000-8000-000000000001', 'Worker Co', TRUE, '27AAPFU0939F1ZV', 'Main Rd', 'Pune', '27', 'Maharashtra'
    )
  $$,
  '42501',
  NULL,
  'worker cannot create tenant GST profile'
);

SELECT set_config('request.jwt.claim.sub', 'c1000000-0000-4000-8000-000000000001', TRUE);

INSERT INTO public.tenant_gst_profiles (
  tenant_id, legal_name, trade_name, gst_registered, gstin, address_line1, city, state_code, state_name, pincode
) VALUES (
  'c2000000-0000-4000-8000-000000000001',
  'Eatera Foods Pvt Ltd',
  'Eatera Foods',
  TRUE,
  '27AAPFU0939F1ZV',
  '12 Industrial Area',
  'Pune',
  '27',
  'Maharashtra',
  '411001'
);

SELECT is(
  (SELECT profile_version FROM public.tenant_gst_profiles WHERE tenant_id = 'c2000000-0000-4000-8000-000000000001'),
  1,
  'initial seller GST profile has version 1'
);

-- 4. Missing place of supply rejected
SELECT throws_ok(
  $$
    SELECT public.create_invoice(
      'c2000000-0000-4000-8000-000000000001',
      'c5000000-0000-4000-8000-000000000001',
      '2026-12-31',
      NULL,
      'Walk-in Customer',
      'cash',
      'cash',
      0,
      NULL,
      '[{"item_name":"Snack","quantity":1,"unit":"Pcs","rate":100,"tax_percent":18,"discount_percent":0}]'::JSONB,
      '{"document_type":"gst_tax_invoice"}'::JSONB
    )
  $$,
  '22023',
  'Place of supply state is required for a GST tax invoice.',
  'missing place of supply is rejected'
);

-- 5. Intrastate GST calculation with discount before tax and per-line 2dp rounding
--    qty=1, rate=100, disc=10% => taxable=90.00, CGST 9%=8.10, SGST 9%=8.10, total=106.20
SELECT is(
  (
    SELECT (
      public.create_invoice(
        'c2000000-0000-4000-8000-000000000001',
        'c5000000-0000-4000-8000-000000000002',
        '2026-12-31',
        NULL,
        'Pune Buyer',
        'cash',
        'cash',
        0,
        NULL,
        '[{"item_name":"Snack","hsn_code":"2106","quantity":1,"unit":"Pcs","rate":100,"tax_percent":18,"discount_percent":10}]'::JSONB,
        '{"document_type":"gst_tax_invoice","place_of_supply_state_code":"27"}'::JSONB
      ) ->> 'total_amount'
    )::NUMERIC
  ),
  106.20::NUMERIC,
  'intrastate discounted invoice total is calculated accurately'
);

SELECT is(
  (SELECT cgst_amount FROM public.invoices WHERE tenant_id = 'c2000000-0000-4000-8000-000000000001' AND supply_type = 'intrastate'),
  8.10::NUMERIC,
  'intrastate CGST amount persisted'
);
SELECT is(
  (SELECT sgst_amount FROM public.invoices WHERE tenant_id = 'c2000000-0000-4000-8000-000000000001' AND supply_type = 'intrastate'),
  8.10::NUMERIC,
  'intrastate SGST amount persisted'
);
SELECT is(
  (SELECT igst_amount FROM public.invoices WHERE tenant_id = 'c2000000-0000-4000-8000-000000000001' AND supply_type = 'intrastate'),
  0.00::NUMERIC,
  'intrastate IGST amount is zero'
);

-- 6. Idempotency rejects changed place of supply under same operation ID
SELECT throws_ok(
  $$
    SELECT public.create_invoice(
      'c2000000-0000-4000-8000-000000000001',
      'c5000000-0000-4000-8000-000000000002',
      '2026-12-31',
      NULL,
      'Pune Buyer',
      'cash',
      'cash',
      0,
      NULL,
      '[{"item_name":"Snack","hsn_code":"2106","quantity":1,"unit":"Pcs","rate":100,"tax_percent":18,"discount_percent":10}]'::JSONB,
      '{"document_type":"gst_tax_invoice","place_of_supply_state_code":"29"}'::JSONB
    )
  $$,
  '55000',
  'Invoice operation ID was already used with different data.',
  'idempotency rejects altered GST place of supply'
);

-- 7. Interstate GST calculation (27 -> 29 Karnataka)
SELECT is(
  (
    SELECT (
      public.create_invoice(
        'c2000000-0000-4000-8000-000000000001',
        'c5000000-0000-4000-8000-000000000003',
        '2026-12-31',
        NULL,
        'Bengaluru Buyer',
        'cash',
        'cash',
        0,
        NULL,
        '[{"item_name":"Snack","hsn_code":"2106","quantity":1,"unit":"Pcs","rate":10.05,"tax_percent":18,"discount_percent":0}]'::JSONB,
        '{"document_type":"gst_tax_invoice","place_of_supply_state_code":"29"}'::JSONB
      ) ->> 'igst_amount'
    )::NUMERIC
  ),
  1.81::NUMERIC,
  'interstate IGST rounds per line to 2dp (10.05 * 18% = 1.809 -> 1.81)'
);

-- 8. Offline seller snapshot preserved even after tenant GST profile changes
UPDATE public.tenant_gst_profiles
SET legal_name = 'Eatera Foods Updated Ltd'
WHERE tenant_id = 'c2000000-0000-4000-8000-000000000001';

SELECT is(
  (SELECT profile_version FROM public.tenant_gst_profiles WHERE tenant_id = 'c2000000-0000-4000-8000-000000000001'),
  2,
  'updating seller GST profile increments version'
);

SELECT is(
  (
    SELECT public.create_invoice(
      'c2000000-0000-4000-8000-000000000001',
      'c5000000-0000-4000-8000-000000000004',
      '2026-12-31',
      NULL,
      'Offline Buyer',
      'cash',
      'cash',
      0,
      NULL,
      '[{"item_name":"Snack","hsn_code":"2106","quantity":1,"unit":"Pcs","rate":100,"tax_percent":5,"discount_percent":0}]'::JSONB,
      '{"document_type":"gst_tax_invoice","place_of_supply_state_code":"27","seller_snapshot":{"legal_name":"Eatera Foods Pvt Ltd","gstin":"27AAPFU0939F1ZV","state_code":"27","address":"12 Industrial Area, Pune","profile_version":1}}'::JSONB
    ) ->> 'seller_legal_name'
  ),
  'Eatera Foods Pvt Ltd',
  'offline seller snapshot is preserved instead of substituting latest profile'
);

SELECT is(
  (SELECT seller_legal_name FROM public.invoices WHERE tenant_id = 'c2000000-0000-4000-8000-000000000001' AND supply_type = 'interstate'),
  'Eatera Foods Pvt Ltd',
  'previously issued invoice retains original seller legal name'
);

SELECT is(
  (SELECT COUNT(*)::INTEGER FROM public.invoices WHERE tenant_id = 'c2000000-0000-4000-8000-000000000001' AND document_type = 'gst_tax_invoice'),
  3,
  'all three GST tax invoices persisted cleanly'
);

SELECT * FROM finish();
ROLLBACK;

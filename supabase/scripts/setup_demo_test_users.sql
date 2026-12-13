-- Configure these four email addresses after creating the accounts in
-- Supabase Dashboard > Authentication > Users. This script resolves Auth UUIDs
-- dynamically; no UUID copy/paste is required.
DO $setup$
DECLARE
  super_admin_email TEXT := 'replace_with_new_super_admin@example.invalid';
  tenant_admin_email TEXT := 'replace_with_new_tenant_admin@example.invalid';
  worker_email TEXT := 'replace_with_new_worker@example.invalid';
  distributor_email TEXT := 'replace_with_new_distributor@example.invalid';
  super_admin_id UUID;
  tenant_admin_id UUID;
  worker_id UUID;
  distributor_id UUID;
  demo_tenant_id UUID;
  worker_old_tenant_id UUID;
  distributor_old_tenant_id UUID;
  tenant_count INTEGER;
  demo_tenant_name TEXT;
  demo_tenant_status TEXT;
  super_admin_old_tenant_id UUID;
BEGIN
  IF super_admin_email LIKE 'replace_with_%'
    OR tenant_admin_email LIKE 'replace_with_%'
    OR worker_email LIKE 'replace_with_%'
    OR distributor_email LIKE 'replace_with_%' THEN
    RAISE EXCEPTION 'Replace all four example email addresses before running this script.';
  END IF;

  IF (
    SELECT COUNT(DISTINCT email)
    FROM unnest(ARRAY[
      lower(super_admin_email), lower(tenant_admin_email),
      lower(worker_email), lower(distributor_email)
    ]) AS configured(email)
  ) <> 4 THEN
    RAISE EXCEPTION 'Each test role must use a different email address.';
  END IF;

  SELECT id INTO super_admin_id FROM auth.users WHERE lower(email) = lower(super_admin_email);
  SELECT id INTO tenant_admin_id FROM auth.users WHERE lower(email) = lower(tenant_admin_email);
  SELECT id INTO worker_id FROM auth.users WHERE lower(email) = lower(worker_email);
  SELECT id INTO distributor_id FROM auth.users WHERE lower(email) = lower(distributor_email);

  IF super_admin_id IS NULL OR tenant_admin_id IS NULL OR worker_id IS NULL OR distributor_id IS NULL THEN
    RAISE EXCEPTION
      'One or more Auth users were not found. Create all four accounts in Supabase Auth first.';
  END IF;

  IF super_admin_id = tenant_admin_id
    OR super_admin_id = worker_id
    OR super_admin_id = distributor_id
    OR tenant_admin_id = worker_id
    OR tenant_admin_id = distributor_id
    OR worker_id = distributor_id THEN
    RAISE EXCEPTION 'Each role must use a distinct Auth account.';
  END IF;

  SELECT COUNT(*), (array_agg(tenant_id))[1]
  INTO tenant_count, demo_tenant_id
  FROM public.tenant_members
  WHERE user_id = tenant_admin_id AND role = 'tenant_admin';
  IF tenant_count <> 1 THEN
    RAISE EXCEPTION
      'The configured tenant-admin user must have exactly one tenant_admin membership; found %.',
      tenant_count;
  END IF;
  IF (SELECT COUNT(*) FROM public.tenant_members WHERE user_id = tenant_admin_id) <> 1 THEN
    RAISE EXCEPTION 'The dedicated tenant-admin account must have no other tenant memberships.';
  END IF;

  SELECT name, status INTO demo_tenant_name, demo_tenant_status
  FROM public.tenants
  WHERE id = demo_tenant_id;
  IF NOT FOUND OR demo_tenant_status <> 'active' THEN
    RAISE EXCEPTION 'The tenant-admin user''s tenant must exist and be active; no tenant data was changed.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.items
    WHERE tenant_id = demo_tenant_id AND name NOT LIKE 'DEMO FIXTURE - %'
  ) OR EXISTS (
    SELECT 1 FROM public.parties
    WHERE tenant_id = demo_tenant_id AND name NOT LIKE 'DEMO FIXTURE - %'
  ) OR EXISTS (
    SELECT 1 FROM public.invoices
    WHERE tenant_id = demo_tenant_id AND COALESCE(notes, '') NOT LIKE 'DEMO FIXTURE:%'
  ) OR EXISTS (
    SELECT 1 FROM public.expenses
    WHERE tenant_id = demo_tenant_id AND COALESCE(notes, '') NOT LIKE 'DEMO FIXTURE:%'
  ) OR EXISTS (
    SELECT 1 FROM public.stock_adjustments
    WHERE tenant_id = demo_tenant_id
      AND COALESCE(notes, '') NOT LIKE 'DEMO FIXTURE:%'
      AND NOT EXISTS (
        SELECT 1
        FROM public.invoices inv
        WHERE inv.id = stock_adjustments.reference_id
          AND inv.tenant_id = demo_tenant_id
          AND COALESCE(inv.notes, '') LIKE 'DEMO FIXTURE:%'
      )
  ) THEN
    RAISE EXCEPTION
      'The selected tenant contains non-demo business data. Use a fresh tenant-admin Auth account; no data was changed.';
  END IF;

  SELECT COUNT(*), (array_agg(tenant_id))[1]
  INTO tenant_count, super_admin_old_tenant_id
  FROM public.tenant_members
  WHERE user_id = super_admin_id;
  IF tenant_count <> 1 OR super_admin_old_tenant_id = demo_tenant_id THEN
    RAISE EXCEPTION 'The dedicated super-admin account must have exactly one separate signup-created tenant.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.items WHERE tenant_id = super_admin_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.parties WHERE tenant_id = super_admin_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.invoices WHERE tenant_id = super_admin_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.expenses WHERE tenant_id = super_admin_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.stock_adjustments WHERE tenant_id = super_admin_old_tenant_id) THEN
    RAISE EXCEPTION
      'The proposed super-admin account has business data in its own tenant; refusing to promote it.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.users
    WHERE id IN (tenant_admin_id, worker_id, distributor_id)
      AND system_role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'A non-super-admin test account is already a super admin; no roles were changed.';
  END IF;

  -- These accounts are expected to be newly created. Their signup-trigger
  -- memberships may be removed only when they point to an empty auto-tenant.
  SELECT COUNT(*), (array_agg(tenant_id))[1]
  INTO tenant_count, worker_old_tenant_id
  FROM public.tenant_members
  WHERE user_id = worker_id;
  IF tenant_count > 1 OR (tenant_count = 1 AND worker_old_tenant_id <> demo_tenant_id AND (
    EXISTS (SELECT 1 FROM public.items WHERE tenant_id = worker_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.parties WHERE tenant_id = worker_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.invoices WHERE tenant_id = worker_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.expenses WHERE tenant_id = worker_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.stock_adjustments WHERE tenant_id = worker_old_tenant_id)
  )) THEN
    RAISE EXCEPTION
      'Worker account has multiple memberships or business data in its non-demo tenant; refusing to alter it.';
  END IF;

  SELECT COUNT(*), (array_agg(tenant_id))[1]
  INTO tenant_count, distributor_old_tenant_id
  FROM public.tenant_members
  WHERE user_id = distributor_id;
  IF tenant_count > 1 OR (tenant_count = 1 AND distributor_old_tenant_id <> demo_tenant_id AND (
    EXISTS (SELECT 1 FROM public.items WHERE tenant_id = distributor_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.parties WHERE tenant_id = distributor_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.invoices WHERE tenant_id = distributor_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.expenses WHERE tenant_id = distributor_old_tenant_id)
    OR EXISTS (SELECT 1 FROM public.stock_adjustments WHERE tenant_id = distributor_old_tenant_id)
  )) THEN
    RAISE EXCEPTION
      'Distributor account has multiple memberships or business data in its non-demo tenant; refusing to alter it.';
  END IF;

  INSERT INTO public.users (id, system_role)
  VALUES (super_admin_id, 'super_admin')
  ON CONFLICT (id) DO UPDATE SET system_role = 'super_admin';

  INSERT INTO public.users (id, system_role)
  VALUES (tenant_admin_id, 'user'), (worker_id, 'user'), (distributor_id, 'user')
  ON CONFLICT (id) DO UPDATE SET system_role = 'user';

  DELETE FROM public.tenant_members
  WHERE user_id IN (worker_id, distributor_id)
    AND tenant_id <> demo_tenant_id;

  INSERT INTO public.tenant_members (tenant_id, user_id, role)
  VALUES
    (demo_tenant_id, super_admin_id, 'worker'),
    (demo_tenant_id, tenant_admin_id, 'tenant_admin'),
    (demo_tenant_id, worker_id, 'worker'),
    (demo_tenant_id, distributor_id, 'distributor')
  ON CONFLICT (tenant_id, user_id) DO UPDATE SET role = EXCLUDED.role;

  RAISE NOTICE 'Demo tenant configured: % (%)', demo_tenant_name, demo_tenant_id;
END;
$setup$;

SELECT t.id AS demo_tenant_id, t.name AS demo_tenant_name,
       u.email, tm.role AS tenant_role, pu.system_role
FROM public.tenants t
JOIN public.tenant_members tm ON tm.tenant_id = t.id
JOIN auth.users u ON u.id = tm.user_id
JOIN public.users pu ON pu.id = u.id
WHERE EXISTS (
  SELECT 1 FROM public.tenant_members m
  JOIN public.users p ON p.id = m.user_id
  WHERE m.tenant_id = t.id AND p.system_role = 'super_admin'
)
AND EXISTS (SELECT 1 FROM public.tenant_members m WHERE m.tenant_id = t.id AND m.role = 'distributor')
AND EXISTS (SELECT 1 FROM public.tenant_members m WHERE m.tenant_id = t.id AND m.role = 'worker')
ORDER BY t.name, tm.role, u.email;

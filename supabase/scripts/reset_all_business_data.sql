-- DANGER: removes business data from every tenant. It does not remove auth users,
-- public.users, tenants, or tenant_members. Review the counts before confirming.

SELECT 'items' AS table_name, COUNT(*) AS row_count FROM public.items
UNION ALL SELECT 'parties', COUNT(*) FROM public.parties
UNION ALL SELECT 'invoices', COUNT(*) FROM public.invoices
UNION ALL SELECT 'invoice_items', COUNT(*) FROM public.invoice_items
UNION ALL SELECT 'stock_adjustments', COUNT(*) FROM public.stock_adjustments
UNION ALL SELECT 'expenses', COUNT(*) FROM public.expenses
UNION ALL SELECT 'invoice_creation_operations', COUNT(*) FROM public.invoice_creation_operations
UNION ALL SELECT 'business audit logs', COUNT(*) FROM public.audit_logs
  WHERE table_name IN ('items', 'parties', 'invoices', 'invoice_items', 'stock_adjustments', 'expenses');

DO $reset$
DECLARE
  -- Change only this value after reviewing the counts above.
  confirmation TEXT := 'NOT CONFIRMED';
BEGIN
  IF confirmation <> 'DELETE ALL TENANT BUSINESS DATA' THEN
    RAISE EXCEPTION
      'Reset cancelled. Review the counts, then set confirmation to DELETE ALL TENANT BUSINESS DATA.';
  END IF;

  DELETE FROM public.audit_logs
  WHERE table_name IN ('items', 'parties', 'invoices', 'invoice_items', 'stock_adjustments', 'expenses');

  DELETE FROM public.invoice_creation_operations;
  DELETE FROM public.invoice_items;
  DELETE FROM public.stock_adjustments;
  DELETE FROM public.invoices;
  DELETE FROM public.expenses;
  DELETE FROM public.parties;
  DELETE FROM public.items;
END;
$reset$;

-- Invoice-number sequences are intentionally preserved; official numbers are not reused.

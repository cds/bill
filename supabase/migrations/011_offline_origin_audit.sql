ALTER TABLE public.items
  ADD COLUMN IF NOT EXISTS created_from_offline BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS offline_operation_id UUID,
  ADD COLUMN IF NOT EXISTS offline_payload_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS offline_synced_at TIMESTAMPTZ;

ALTER TABLE public.parties
  ADD COLUMN IF NOT EXISTS created_from_offline BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS offline_operation_id UUID,
  ADD COLUMN IF NOT EXISTS offline_payload_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS offline_synced_at TIMESTAMPTZ;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS created_from_offline BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS offline_operation_id UUID,
  ADD COLUMN IF NOT EXISTS offline_payload_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS offline_synced_at TIMESTAMPTZ;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS created_from_offline BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS offline_operation_id UUID,
  ADD COLUMN IF NOT EXISTS offline_payload_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS offline_synced_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_items_offline_operation
  ON public.items (tenant_id, offline_operation_id)
  WHERE offline_operation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_parties_offline_operation
  ON public.parties (tenant_id, offline_operation_id)
  WHERE offline_operation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_offline_operation
  ON public.invoices (tenant_id, offline_operation_id)
  WHERE offline_operation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_offline_operation
  ON public.expenses (tenant_id, offline_operation_id)
  WHERE offline_operation_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.mark_invoice_created_offline(
  p_tenant_id UUID,
  p_invoice_id UUID,
  p_operation_id UUID,
  p_payload JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR (
    NOT is_super_admin() AND NOT EXISTS (
      SELECT 1 FROM public.tenant_members
      WHERE tenant_id = p_tenant_id AND user_id = auth.uid()
    )
  ) THEN
    RAISE EXCEPTION 'User is not authorized for this tenant.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.invoice_creation_operations
    WHERE tenant_id = p_tenant_id
      AND operation_id = p_operation_id
      AND invoice_id = p_invoice_id
  ) THEN
    RAISE EXCEPTION 'Invoice operation does not match the created invoice.'
      USING ERRCODE = '23503';
  END IF;

  UPDATE public.invoices
  SET created_from_offline = TRUE,
      offline_operation_id = p_operation_id,
      offline_payload_snapshot = p_payload,
      offline_synced_at = COALESCE(offline_synced_at, NOW())
  WHERE id = p_invoice_id AND tenant_id = p_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found in the selected tenant.'
      USING ERRCODE = '23503';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_invoice_created_offline(UUID, UUID, UUID, JSONB)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_invoice_created_offline(UUID, UUID, UUID, JSONB)
  TO authenticated;

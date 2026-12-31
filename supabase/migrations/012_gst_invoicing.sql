-- ============================================================
-- Migration 012: India GST Invoice Support (Initial Release)
-- ============================================================
-- Confirmed scope:
-- - GST tax breakup on invoices only (no e-invoicing/IRN, QR, or e-way bill)
-- - One GST profile/GSTIN per tenant (dedicated tenant_gst_profiles table)
-- - User-entered rates, tax-exclusive pricing
-- - Line discounts applied before GST; each GST component rounded per line to 2dp
-- - Intrastate => CGST + SGST; Interstate => IGST
-- - Standard taxable supplies only (no exemptions/nil/RCM/export/SEZ/composition/UTGST/cess)
-- - Existing invoices remain unchanged as document_type = 'legacy' with NULL GST fields
-- - Offline invoices may submit a captured seller_snapshot which is validated, not silently replaced
-- ============================================================

-- 1. Canonical Indian GST state/UT code lookup (01-38, excluding deprecated 25)
CREATE OR REPLACE FUNCTION public.gst_state_name(p_code TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE BTRIM(COALESCE(p_code, ''))
    WHEN '01' THEN 'Jammu and Kashmir'
    WHEN '02' THEN 'Himachal Pradesh'
    WHEN '03' THEN 'Punjab'
    WHEN '04' THEN 'Chandigarh'
    WHEN '05' THEN 'Uttarakhand'
    WHEN '06' THEN 'Haryana'
    WHEN '07' THEN 'Delhi'
    WHEN '08' THEN 'Rajasthan'
    WHEN '09' THEN 'Uttar Pradesh'
    WHEN '10' THEN 'Bihar'
    WHEN '11' THEN 'Sikkim'
    WHEN '12' THEN 'Arunachal Pradesh'
    WHEN '13' THEN 'Nagaland'
    WHEN '14' THEN 'Manipur'
    WHEN '15' THEN 'Mizoram'
    WHEN '16' THEN 'Tripura'
    WHEN '17' THEN 'Meghalaya'
    WHEN '18' THEN 'Assam'
    WHEN '19' THEN 'West Bengal'
    WHEN '20' THEN 'Jharkhand'
    WHEN '21' THEN 'Odisha'
    WHEN '22' THEN 'Chhattisgarh'
    WHEN '23' THEN 'Madhya Pradesh'
    WHEN '24' THEN 'Gujarat'
    WHEN '26' THEN 'Dadra and Nagar Haveli and Daman and Diu'
    WHEN '27' THEN 'Maharashtra'
    WHEN '28' THEN 'Andhra Pradesh (Old)'
    WHEN '29' THEN 'Karnataka'
    WHEN '30' THEN 'Goa'
    WHEN '31' THEN 'Lakshadweep'
    WHEN '32' THEN 'Kerala'
    WHEN '33' THEN 'Tamil Nadu'
    WHEN '34' THEN 'Puducherry'
    WHEN '35' THEN 'Andaman and Nicobar Islands'
    WHEN '36' THEN 'Telangana'
    WHEN '37' THEN 'Andhra Pradesh'
    WHEN '38' THEN 'Ladakh'
    ELSE NULL
  END;
$$;

-- 2. GSTIN format + mod-36 checksum validator
CREATE OR REPLACE FUNCTION public.is_valid_gstin(p_gstin TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_gstin TEXT;
  v_chars CONSTANT TEXT := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  v_sum INTEGER := 0;
  v_code INTEGER;
  v_factor INTEGER;
  v_product INTEGER;
  v_check TEXT;
  i INTEGER;
BEGIN
  v_gstin := UPPER(BTRIM(COALESCE(p_gstin, '')));
  IF LENGTH(v_gstin) <> 15 THEN
    RETURN FALSE;
  END IF;
  IF v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' THEN
    RETURN FALSE;
  END IF;
  IF public.gst_state_name(SUBSTRING(v_gstin FROM 1 FOR 2)) IS NULL THEN
    RETURN FALSE;
  END IF;

  FOR i IN 1..14 LOOP
    v_code := STRPOS(v_chars, SUBSTRING(v_gstin FROM i FOR 1)) - 1;
    IF v_code < 0 THEN
      RETURN FALSE;
    END IF;
    v_factor := CASE WHEN (i % 2) = 1 THEN 1 ELSE 2 END;
    v_product := v_code * v_factor;
    v_sum := v_sum + (v_product / 36) + (v_product % 36);
  END LOOP;

  v_check := SUBSTRING(v_chars FROM (((36 - (v_sum % 36)) % 36) + 1) FOR 1);
  RETURN v_check = SUBSTRING(v_gstin FROM 15 FOR 1);
END;
$$;

-- 3. Dedicated tenant GST seller profile table (one row per tenant)
CREATE TABLE IF NOT EXISTS public.tenant_gst_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  legal_name TEXT NOT NULL CHECK (NULLIF(BTRIM(legal_name), '') IS NOT NULL),
  trade_name TEXT,
  gst_registered BOOLEAN NOT NULL DEFAULT TRUE,
  gstin TEXT,
  address_line1 TEXT NOT NULL CHECK (NULLIF(BTRIM(address_line1), '') IS NOT NULL),
  address_line2 TEXT,
  city TEXT NOT NULL CHECK (NULLIF(BTRIM(city), '') IS NOT NULL),
  state_code TEXT NOT NULL CHECK (public.gst_state_name(state_code) IS NOT NULL),
  state_name TEXT NOT NULL,
  pincode TEXT,
  country TEXT NOT NULL DEFAULT 'India',
  profile_version INTEGER NOT NULL DEFAULT 1 CHECK (profile_version >= 1),
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT tenant_gst_profiles_gstin_required_when_registered CHECK (
    (NOT gst_registered) OR (gstin IS NOT NULL)
  ),
  CONSTRAINT tenant_gst_profiles_gstin_state_match CHECK (
    gstin IS NULL OR SUBSTRING(gstin FROM 1 FOR 2) = state_code
  )
);

CREATE OR REPLACE FUNCTION public.prepare_tenant_gst_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.legal_name := BTRIM(NEW.legal_name);
  NEW.trade_name := NULLIF(BTRIM(COALESCE(NEW.trade_name, '')), '');
  NEW.address_line1 := BTRIM(NEW.address_line1);
  NEW.address_line2 := NULLIF(BTRIM(COALESCE(NEW.address_line2, '')), '');
  NEW.city := BTRIM(NEW.city);
  NEW.state_code := BTRIM(NEW.state_code);
  NEW.pincode := NULLIF(BTRIM(COALESCE(NEW.pincode, '')), '');
  NEW.country := COALESCE(NULLIF(BTRIM(COALESCE(NEW.country, '')), ''), 'India');
  NEW.gstin := NULLIF(UPPER(BTRIM(COALESCE(NEW.gstin, ''))), '');

  IF public.gst_state_name(NEW.state_code) IS NULL THEN
    RAISE EXCEPTION 'Invalid Indian GST state code: %', NEW.state_code
      USING ERRCODE = '22023';
  END IF;
  NEW.state_name := public.gst_state_name(NEW.state_code);

  IF NEW.gst_registered AND NEW.gstin IS NULL THEN
    RAISE EXCEPTION 'GSTIN is required when GST registration is enabled.'
      USING ERRCODE = '22023';
  END IF;

  IF NEW.gstin IS NOT NULL THEN
    IF NOT public.is_valid_gstin(NEW.gstin) THEN
      RAISE EXCEPTION 'Seller GSTIN format or checksum is invalid.'
        USING ERRCODE = '22023';
    END IF;
    IF SUBSTRING(NEW.gstin FROM 1 FOR 2) <> NEW.state_code THEN
      RAISE EXCEPTION 'Seller GSTIN state code (%) does not match selected state (%).',
        SUBSTRING(NEW.gstin FROM 1 FOR 2), NEW.state_code
        USING ERRCODE = '22023';
    END IF;
  END IF;

  NEW.updated_at := NOW();
  NEW.updated_by := auth.uid();

  IF TG_OP = 'UPDATE' THEN
    IF (
      NEW.legal_name IS DISTINCT FROM OLD.legal_name OR
      NEW.trade_name IS DISTINCT FROM OLD.trade_name OR
      NEW.gst_registered IS DISTINCT FROM OLD.gst_registered OR
      NEW.gstin IS DISTINCT FROM OLD.gstin OR
      NEW.address_line1 IS DISTINCT FROM OLD.address_line1 OR
      NEW.address_line2 IS DISTINCT FROM OLD.address_line2 OR
      NEW.city IS DISTINCT FROM OLD.city OR
      NEW.state_code IS DISTINCT FROM OLD.state_code OR
      NEW.pincode IS DISTINCT FROM OLD.pincode OR
      NEW.country IS DISTINCT FROM OLD.country
    ) THEN
      NEW.profile_version := OLD.profile_version + 1;
      NEW.effective_from := CURRENT_DATE;
    ELSE
      NEW.profile_version := OLD.profile_version;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_prepare_tenant_gst_profile ON public.tenant_gst_profiles;
CREATE TRIGGER tr_prepare_tenant_gst_profile
  BEFORE INSERT OR UPDATE ON public.tenant_gst_profiles
  FOR EACH ROW EXECUTE FUNCTION public.prepare_tenant_gst_profile();

REVOKE ALL ON FUNCTION public.prepare_tenant_gst_profile() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS tr_audit_tenant_gst_profiles ON public.tenant_gst_profiles;
CREATE TRIGGER tr_audit_tenant_gst_profiles
  AFTER INSERT OR UPDATE ON public.tenant_gst_profiles
  FOR EACH ROW EXECUTE FUNCTION public.log_audit_event();

ALTER TABLE public.tenant_gst_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Super Admin ALL tenant_gst_profiles" ON public.tenant_gst_profiles;
CREATE POLICY "Super Admin ALL tenant_gst_profiles" ON public.tenant_gst_profiles
  FOR ALL USING (is_super_admin()) WITH CHECK (is_super_admin());

DROP POLICY IF EXISTS "Tenant User SELECT tenant_gst_profiles" ON public.tenant_gst_profiles;
CREATE POLICY "Tenant User SELECT tenant_gst_profiles" ON public.tenant_gst_profiles
  FOR SELECT USING (
    NOT is_super_admin() AND tenant_id IN (SELECT get_user_tenant_ids())
  );

DROP POLICY IF EXISTS "Tenant Admin INSERT tenant_gst_profiles" ON public.tenant_gst_profiles;
CREATE POLICY "Tenant Admin INSERT tenant_gst_profiles" ON public.tenant_gst_profiles
  FOR INSERT WITH CHECK (
    NOT is_super_admin()
    AND tenant_id IN (SELECT get_user_tenant_ids())
    AND is_tenant_admin(tenant_id)
  );

DROP POLICY IF EXISTS "Tenant Admin UPDATE tenant_gst_profiles" ON public.tenant_gst_profiles;
CREATE POLICY "Tenant Admin UPDATE tenant_gst_profiles" ON public.tenant_gst_profiles
  FOR UPDATE
  USING (
    NOT is_super_admin()
    AND tenant_id IN (SELECT get_user_tenant_ids())
    AND is_tenant_admin(tenant_id)
  )
  WITH CHECK (
    NOT is_super_admin()
    AND tenant_id IN (SELECT get_user_tenant_ids())
    AND is_tenant_admin(tenant_id)
  );

-- 4. Extend parties with structured address & GST registration fields
ALTER TABLE public.parties
  ADD COLUMN IF NOT EXISTS gstin TEXT,
  ADD COLUMN IF NOT EXISTS gst_registration_type TEXT NOT NULL DEFAULT 'unregistered',
  ADD COLUMN IF NOT EXISTS address_line1 TEXT,
  ADD COLUMN IF NOT EXISTS address_line2 TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS state_code TEXT,
  ADD COLUMN IF NOT EXISTS state_name TEXT,
  ADD COLUMN IF NOT EXISTS pincode TEXT,
  ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'India';

ALTER TABLE public.parties
  DROP CONSTRAINT IF EXISTS parties_gst_registration_type_check,
  ADD CONSTRAINT parties_gst_registration_type_check
    CHECK (gst_registration_type IN ('registered', 'unregistered'));

ALTER TABLE public.parties
  DROP CONSTRAINT IF EXISTS parties_gstin_required_when_registered,
  ADD CONSTRAINT parties_gstin_required_when_registered
    CHECK (gst_registration_type <> 'registered' OR gstin IS NOT NULL);

ALTER TABLE public.parties
  DROP CONSTRAINT IF EXISTS parties_state_code_valid,
  ADD CONSTRAINT parties_state_code_valid
    CHECK (state_code IS NULL OR public.gst_state_name(state_code) IS NOT NULL);

ALTER TABLE public.parties
  DROP CONSTRAINT IF EXISTS parties_gstin_state_match,
  ADD CONSTRAINT parties_gstin_state_match
    CHECK (gstin IS NULL OR state_code IS NULL OR SUBSTRING(gstin FROM 1 FOR 2) = state_code);

CREATE OR REPLACE FUNCTION public.validate_party_gst_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.gstin := NULLIF(UPPER(BTRIM(COALESCE(NEW.gstin, ''))), '');
  NEW.address_line1 := NULLIF(BTRIM(COALESCE(NEW.address_line1, '')), '');
  NEW.address_line2 := NULLIF(BTRIM(COALESCE(NEW.address_line2, '')), '');
  NEW.city := NULLIF(BTRIM(COALESCE(NEW.city, '')), '');
  NEW.state_code := NULLIF(BTRIM(COALESCE(NEW.state_code, '')), '');
  NEW.pincode := NULLIF(BTRIM(COALESCE(NEW.pincode, '')), '');
  NEW.country := COALESCE(NULLIF(BTRIM(COALESCE(NEW.country, '')), ''), 'India');
  NEW.gst_registration_type := COALESCE(NEW.gst_registration_type, 'unregistered');

  IF NEW.state_code IS NOT NULL THEN
    IF public.gst_state_name(NEW.state_code) IS NULL THEN
      RAISE EXCEPTION 'Invalid Indian GST state code: %', NEW.state_code
        USING ERRCODE = '22023';
    END IF;
    NEW.state_name := public.gst_state_name(NEW.state_code);
  ELSE
    NEW.state_name := NULL;
  END IF;

  IF NEW.gstin IS NOT NULL THEN
    IF NOT public.is_valid_gstin(NEW.gstin) THEN
      RAISE EXCEPTION 'Customer GSTIN format or checksum is invalid.'
        USING ERRCODE = '22023';
    END IF;
    IF NEW.state_code IS NULL THEN
      NEW.state_code := SUBSTRING(NEW.gstin FROM 1 FOR 2);
      NEW.state_name := public.gst_state_name(NEW.state_code);
    ELSIF SUBSTRING(NEW.gstin FROM 1 FOR 2) <> NEW.state_code THEN
      RAISE EXCEPTION 'Customer GSTIN state code (%) does not match selected state (%).',
        SUBSTRING(NEW.gstin FROM 1 FOR 2), NEW.state_code
        USING ERRCODE = '22023';
    END IF;
    NEW.gst_registration_type := 'registered';
  ELSIF NEW.gst_registration_type = 'registered' THEN
    RAISE EXCEPTION 'GSTIN is required when GST registration type is set to Registered.'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_validate_party_gst_fields ON public.parties;
CREATE TRIGGER tr_validate_party_gst_fields
  BEFORE INSERT OR UPDATE ON public.parties
  FOR EACH ROW EXECUTE FUNCTION public.validate_party_gst_fields();

-- 5. Extend invoices with immutable GST document snapshot columns
--    Existing rows keep document_type = 'legacy' and NULL GST snapshot fields.
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS document_type TEXT NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS tax_calculation_version TEXT,
  ADD COLUMN IF NOT EXISTS seller_legal_name TEXT,
  ADD COLUMN IF NOT EXISTS seller_trade_name TEXT,
  ADD COLUMN IF NOT EXISTS seller_gstin TEXT,
  ADD COLUMN IF NOT EXISTS seller_address TEXT,
  ADD COLUMN IF NOT EXISTS seller_state_code TEXT,
  ADD COLUMN IF NOT EXISTS seller_state_name TEXT,
  ADD COLUMN IF NOT EXISTS seller_profile_version INTEGER,
  ADD COLUMN IF NOT EXISTS buyer_name TEXT,
  ADD COLUMN IF NOT EXISTS buyer_gstin TEXT,
  ADD COLUMN IF NOT EXISTS buyer_registration_type TEXT,
  ADD COLUMN IF NOT EXISTS buyer_address TEXT,
  ADD COLUMN IF NOT EXISTS buyer_state_code TEXT,
  ADD COLUMN IF NOT EXISTS buyer_state_name TEXT,
  ADD COLUMN IF NOT EXISTS place_of_supply_state_code TEXT,
  ADD COLUMN IF NOT EXISTS place_of_supply_state_name TEXT,
  ADD COLUMN IF NOT EXISTS supply_type TEXT,
  ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(12,2);

ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_document_type_check,
  ADD CONSTRAINT invoices_document_type_check
    CHECK (document_type IN ('legacy', 'non_gst', 'gst_tax_invoice'));

ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_buyer_reg_type_check,
  ADD CONSTRAINT invoices_buyer_reg_type_check
    CHECK (buyer_registration_type IS NULL OR buyer_registration_type IN ('registered', 'unregistered'));

ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_supply_type_check,
  ADD CONSTRAINT invoices_supply_type_check
    CHECK (supply_type IS NULL OR supply_type IN ('intrastate', 'interstate'));

ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_gst_snapshot_consistency,
  ADD CONSTRAINT invoices_gst_snapshot_consistency
    CHECK (
      document_type <> 'gst_tax_invoice' OR (
        tax_calculation_version IS NOT NULL
        AND seller_legal_name IS NOT NULL
        AND seller_gstin IS NOT NULL
        AND seller_state_code IS NOT NULL
        AND place_of_supply_state_code IS NOT NULL
        AND supply_type IS NOT NULL
        AND taxable_amount IS NOT NULL
        AND cgst_amount IS NOT NULL
        AND sgst_amount IS NOT NULL
        AND igst_amount IS NOT NULL
        AND (
          (supply_type = 'intrastate' AND igst_amount = 0)
          OR (supply_type = 'interstate' AND cgst_amount = 0 AND sgst_amount = 0)
        )
      )
    );

CREATE INDEX IF NOT EXISTS idx_invoices_tenant_doc_date
  ON public.invoices (tenant_id, document_type, invoice_date DESC);

-- 6. Extend invoice_items with line-level HSN & GST component snapshot columns
ALTER TABLE public.invoice_items
  ADD COLUMN IF NOT EXISTS hsn_code TEXT,
  ADD COLUMN IF NOT EXISTS taxable_value NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS cgst_rate NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS sgst_rate NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS igst_rate NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(12,2);

-- 7. Canonical server-side GST profile formatting helper
CREATE OR REPLACE FUNCTION public.format_gst_address(
  p_line1 TEXT,
  p_line2 TEXT,
  p_city TEXT,
  p_state_name TEXT,
  p_state_code TEXT,
  p_pincode TEXT,
  p_country TEXT
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT NULLIF(
    ARRAY_TO_STRING(
      ARRAY_REMOVE(ARRAY[
        NULLIF(BTRIM(COALESCE(p_line1, '')), ''),
        NULLIF(BTRIM(COALESCE(p_line2, '')), ''),
        NULLIF(ARRAY_TO_STRING(ARRAY_REMOVE(ARRAY[
          NULLIF(BTRIM(COALESCE(p_city, '')), ''),
          NULLIF(BTRIM(COALESCE(p_pincode, '')), '')
        ], NULL), ' - '), ''),
        CASE
          WHEN NULLIF(BTRIM(COALESCE(p_state_name, '')), '') IS NOT NULL
            AND NULLIF(BTRIM(COALESCE(p_state_code, '')), '') IS NOT NULL
            THEN BTRIM(p_state_name) || ' (' || BTRIM(p_state_code) || ')'
          ELSE NULLIF(BTRIM(COALESCE(p_state_name, '')), '')
        END,
        CASE
          WHEN NULLIF(BTRIM(COALESCE(p_country, '')), '') IS NOT NULL
            AND LOWER(BTRIM(p_country)) <> 'india'
            THEN BTRIM(p_country)
          ELSE NULL
        END
      ], NULL),
      ', '
    ),
    ''
  );
$$;

-- 8. Replace create_invoice with GST-aware authoritative transaction
DROP FUNCTION IF EXISTS public.create_invoice(
  UUID, UUID, DATE, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT, JSONB
);

CREATE OR REPLACE FUNCTION public.create_invoice(
  p_tenant_id UUID,
  p_operation_id UUID,
  p_invoice_date DATE,
  p_party_id UUID,
  p_party_name TEXT,
  p_payment_type TEXT,
  p_payment_method TEXT,
  p_amount_paid NUMERIC,
  p_notes TEXT,
  p_items JSONB,
  p_gst_details JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_operation RECORD;
  v_party RECORD;
  v_item RECORD;
  v_profile public.tenant_gst_profiles%ROWTYPE;
  v_line JSONB;
  v_item_id UUID;
  v_item_name TEXT;
  v_hsn_code TEXT;
  v_quantity NUMERIC;
  v_unit TEXT;
  v_rate NUMERIC;
  v_tax_percent NUMERIC;
  v_discount_percent NUMERIC;
  v_line_amount NUMERIC;
  v_line_discount NUMERIC;
  v_taxable_value NUMERIC;
  v_cgst_rate NUMERIC;
  v_cgst_amount NUMERIC;
  v_sgst_rate NUMERIC;
  v_sgst_amount NUMERIC;
  v_igst_rate NUMERIC;
  v_igst_amount NUMERIC;
  v_line_tax NUMERIC;
  v_subtotal NUMERIC := 0;
  v_tax NUMERIC := 0;
  v_discount NUMERIC := 0;
  v_taxable_total NUMERIC := 0;
  v_cgst_total NUMERIC := 0;
  v_sgst_total NUMERIC := 0;
  v_igst_total NUMERIC := 0;
  v_total NUMERIC;
  v_paid NUMERIC;
  v_balance NUMERIC;
  v_invoice_date DATE;
  v_party_name TEXT;
  v_payment_type TEXT;
  v_payment_method TEXT;
  v_document_type TEXT := 'legacy';
  v_tax_calc_version TEXT;
  v_seller_json JSONB;
  v_buyer_json JSONB;
  v_seller_legal_name TEXT;
  v_seller_trade_name TEXT;
  v_seller_gstin TEXT;
  v_seller_address TEXT;
  v_seller_state_code TEXT;
  v_seller_state_name TEXT;
  v_seller_profile_version INTEGER;
  v_buyer_name TEXT;
  v_buyer_gstin TEXT;
  v_buyer_reg_type TEXT;
  v_buyer_address TEXT;
  v_buyer_state_code TEXT;
  v_buyer_state_name TEXT;
  v_pos_state_code TEXT;
  v_pos_state_name TEXT;
  v_supply_type TEXT;
  v_normalized_items JSONB := '[]'::JSONB;
  v_gst_payload JSONB;
  v_request_payload JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF p_tenant_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.tenants WHERE id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Tenant not found.' USING ERRCODE = '42501';
  END IF;
  IF NOT is_super_admin() AND NOT EXISTS (
    SELECT 1
    FROM public.tenant_members
    WHERE tenant_id = p_tenant_id
      AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'User is not a member of the selected tenant.'
      USING ERRCODE = '42501';
  END IF;
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION 'An invoice operation ID is required.' USING ERRCODE = '22023';
  END IF;
  IF NULLIF(BTRIM(p_party_name), '') IS NULL THEN
    RAISE EXCEPTION 'Party name is required.' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one invoice item is required.' USING ERRCODE = '22023';
  END IF;

  v_invoice_date := COALESCE(p_invoice_date, CURRENT_DATE);
  v_party_name := p_party_name;
  v_payment_type := COALESCE(p_payment_type, 'cash');
  v_payment_method := COALESCE(p_payment_method, 'cash');
  IF v_payment_type NOT IN ('cash', 'credit') THEN
    RAISE EXCEPTION 'Invalid payment type.' USING ERRCODE = '22023';
  END IF;
  IF v_payment_method NOT IN ('cash', 'upi', 'bank') THEN
    RAISE EXCEPTION 'Invalid payment method.' USING ERRCODE = '22023';
  END IF;

  -- Determine and validate GST document context
  IF p_gst_details IS NOT NULL THEN
    IF jsonb_typeof(p_gst_details) <> 'object' THEN
      RAISE EXCEPTION 'GST details must be a JSON object.' USING ERRCODE = '22023';
    END IF;
    v_document_type := COALESCE(NULLIF(BTRIM(p_gst_details->>'document_type'), ''), 'legacy');
    IF v_document_type NOT IN ('legacy', 'non_gst', 'gst_tax_invoice') THEN
      RAISE EXCEPTION 'Invalid invoice document type.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_document_type = 'gst_tax_invoice' THEN
    v_tax_calc_version := 'gst_v1';
    v_pos_state_code := NULLIF(BTRIM(COALESCE(p_gst_details->>'place_of_supply_state_code', '')), '');
    IF v_pos_state_code IS NULL OR public.gst_state_name(v_pos_state_code) IS NULL THEN
      RAISE EXCEPTION 'Place of supply state is required for a GST tax invoice.'
        USING ERRCODE = '22023';
    END IF;
    v_pos_state_name := public.gst_state_name(v_pos_state_code);

    -- Seller snapshot: use caller-captured snapshot (offline rule) if provided, else tenant profile
    v_seller_json := p_gst_details->'seller_snapshot';
    IF v_seller_json IS NOT NULL AND jsonb_typeof(v_seller_json) <> 'null' THEN
      IF jsonb_typeof(v_seller_json) <> 'object' THEN
        RAISE EXCEPTION 'Invalid seller GST snapshot.' USING ERRCODE = '22023';
      END IF;
      v_seller_legal_name := NULLIF(BTRIM(COALESCE(v_seller_json->>'legal_name', '')), '');
      v_seller_trade_name := NULLIF(BTRIM(COALESCE(v_seller_json->>'trade_name', '')), '');
      v_seller_gstin := NULLIF(UPPER(BTRIM(COALESCE(v_seller_json->>'gstin', ''))), '');
      v_seller_address := NULLIF(BTRIM(COALESCE(v_seller_json->>'address', '')), '');
      v_seller_state_code := NULLIF(BTRIM(COALESCE(v_seller_json->>'state_code', '')), '');
      v_seller_profile_version := NULLIF(v_seller_json->>'profile_version', '')::INTEGER;

      IF v_seller_legal_name IS NULL THEN
        RAISE EXCEPTION 'Seller legal name is required for a GST tax invoice.'
          USING ERRCODE = '22023';
      END IF;
      IF v_seller_state_code IS NULL OR public.gst_state_name(v_seller_state_code) IS NULL THEN
        RAISE EXCEPTION 'Seller registered state code is invalid.'
          USING ERRCODE = '22023';
      END IF;
      IF v_seller_gstin IS NULL OR NOT public.is_valid_gstin(v_seller_gstin) THEN
        RAISE EXCEPTION 'Seller GSTIN format or checksum is invalid.'
          USING ERRCODE = '22023';
      END IF;
      IF SUBSTRING(v_seller_gstin FROM 1 FOR 2) <> v_seller_state_code THEN
        RAISE EXCEPTION 'Seller GSTIN state code (%) does not match seller state (%).',
          SUBSTRING(v_seller_gstin FROM 1 FOR 2), v_seller_state_code
          USING ERRCODE = '22023';
      END IF;
      v_seller_state_name := public.gst_state_name(v_seller_state_code);
    ELSE
      SELECT * INTO v_profile
      FROM public.tenant_gst_profiles
      WHERE tenant_id = p_tenant_id;

      IF NOT FOUND OR NOT v_profile.gst_registered OR v_profile.gstin IS NULL THEN
        RAISE EXCEPTION 'Configure a registered seller GST profile before creating a GST tax invoice.'
          USING ERRCODE = '22023';
      END IF;

      v_seller_legal_name := v_profile.legal_name;
      v_seller_trade_name := v_profile.trade_name;
      v_seller_gstin := v_profile.gstin;
      v_seller_address := public.format_gst_address(
        v_profile.address_line1,
        v_profile.address_line2,
        v_profile.city,
        v_profile.state_name,
        v_profile.state_code,
        v_profile.pincode,
        v_profile.country
      );
      v_seller_state_code := v_profile.state_code;
      v_seller_state_name := v_profile.state_name;
      v_seller_profile_version := v_profile.profile_version;
    END IF;

    -- Buyer snapshot: use captured snapshot if supplied, else populate from selected party record
    v_buyer_json := p_gst_details->'buyer_snapshot';
    IF v_buyer_json IS NOT NULL AND jsonb_typeof(v_buyer_json) <> 'null' THEN
      IF jsonb_typeof(v_buyer_json) <> 'object' THEN
        RAISE EXCEPTION 'Invalid buyer GST snapshot.' USING ERRCODE = '22023';
      END IF;
      v_buyer_name := COALESCE(NULLIF(BTRIM(COALESCE(v_buyer_json->>'name', '')), ''), v_party_name);
      v_buyer_gstin := NULLIF(UPPER(BTRIM(COALESCE(v_buyer_json->>'gstin', ''))), '');
      v_buyer_reg_type := COALESCE(NULLIF(BTRIM(COALESCE(v_buyer_json->>'registration_type', '')), ''), 'unregistered');
      v_buyer_address := NULLIF(BTRIM(COALESCE(v_buyer_json->>'address', '')), '');
      v_buyer_state_code := NULLIF(BTRIM(COALESCE(v_buyer_json->>'state_code', '')), '');
    ELSIF p_party_id IS NOT NULL THEN
      SELECT * INTO v_party
      FROM public.parties
      WHERE id = p_party_id
        AND tenant_id = p_tenant_id
        AND deleted_at IS NULL;
      IF FOUND THEN
        v_buyer_name := COALESCE(NULLIF(BTRIM(COALESCE(v_party.billing_name, '')), ''), v_party.name);
        v_buyer_gstin := v_party.gstin;
        v_buyer_reg_type := COALESCE(v_party.gst_registration_type, 'unregistered');
        v_buyer_address := COALESCE(
          public.format_gst_address(
            v_party.address_line1,
            v_party.address_line2,
            v_party.city,
            v_party.state_name,
            v_party.state_code,
            v_party.pincode,
            v_party.country
          ),
          NULLIF(BTRIM(COALESCE(v_party.address, '')), '')
        );
        v_buyer_state_code := v_party.state_code;
      ELSE
        v_buyer_name := v_party_name;
        v_buyer_reg_type := 'unregistered';
      END IF;
    ELSE
      v_buyer_name := v_party_name;
      v_buyer_reg_type := 'unregistered';
    END IF;

    IF v_buyer_reg_type NOT IN ('registered', 'unregistered') THEN
      RAISE EXCEPTION 'Invalid buyer GST registration type.' USING ERRCODE = '22023';
    END IF;
    IF v_buyer_state_code IS NOT NULL AND public.gst_state_name(v_buyer_state_code) IS NULL THEN
      RAISE EXCEPTION 'Buyer state code is invalid.' USING ERRCODE = '22023';
    END IF;
    IF v_buyer_reg_type = 'registered' AND v_buyer_gstin IS NULL THEN
      RAISE EXCEPTION 'Buyer GSTIN is required for a registered customer.' USING ERRCODE = '22023';
    END IF;
    IF v_buyer_gstin IS NOT NULL THEN
      IF NOT public.is_valid_gstin(v_buyer_gstin) THEN
        RAISE EXCEPTION 'Buyer GSTIN format or checksum is invalid.' USING ERRCODE = '22023';
      END IF;
      IF v_buyer_state_code IS NULL THEN
        v_buyer_state_code := SUBSTRING(v_buyer_gstin FROM 1 FOR 2);
      ELSIF SUBSTRING(v_buyer_gstin FROM 1 FOR 2) <> v_buyer_state_code THEN
        RAISE EXCEPTION 'Buyer GSTIN state code (%) does not match buyer state (%).',
          SUBSTRING(v_buyer_gstin FROM 1 FOR 2), v_buyer_state_code
          USING ERRCODE = '22023';
      END IF;
      v_buyer_reg_type := 'registered';
    END IF;
    v_buyer_state_name := CASE
      WHEN v_buyer_state_code IS NOT NULL THEN public.gst_state_name(v_buyer_state_code)
      ELSE NULL
    END;

    v_supply_type := CASE
      WHEN v_seller_state_code = v_pos_state_code THEN 'intrastate'
      ELSE 'interstate'
    END;
  END IF;

  -- Calculate line amounts and normalize payload for idempotency
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_line) <> 'object' THEN
      RAISE EXCEPTION 'Invoice items must be objects.' USING ERRCODE = '22023';
    END IF;

    v_item_id := NULLIF(v_line->>'item_id', '')::UUID;
    v_item_name := v_line->>'item_name';
    v_hsn_code := NULLIF(BTRIM(COALESCE(v_line->>'hsn_code', '')), '');
    v_quantity := NULLIF(v_line->>'quantity', '')::NUMERIC;
    v_unit := COALESCE(NULLIF(v_line->>'unit', ''), 'Pcs');
    v_rate := NULLIF(v_line->>'rate', '')::NUMERIC;
    v_tax_percent := COALESCE(NULLIF(v_line->>'tax_percent', '')::NUMERIC, 0);
    v_discount_percent := COALESCE(NULLIF(v_line->>'discount_percent', '')::NUMERIC, 0);

    IF NULLIF(BTRIM(v_item_name), '') IS NULL
      OR COALESCE(v_quantity, 0) <= 0
      OR COALESCE(v_rate, -1) < 0
      OR v_tax_percent < 0
      OR v_tax_percent > 100
      OR v_discount_percent < 0
      OR v_discount_percent > 100 THEN
      RAISE EXCEPTION 'Invoice item quantity, name, rate, tax, or discount is invalid.'
        USING ERRCODE = '22023';
    END IF;

    IF v_document_type = 'gst_tax_invoice' THEN
      v_line_amount := ROUND(v_quantity * v_rate, 2);
      v_line_discount := ROUND(v_line_amount * v_discount_percent / 100, 2);
      v_taxable_value := v_line_amount - v_line_discount;

      IF v_supply_type = 'intrastate' THEN
        v_cgst_rate := ROUND(v_tax_percent / 2, 2);
        v_sgst_rate := ROUND(v_tax_percent / 2, 2);
        v_igst_rate := 0;
        v_cgst_amount := ROUND(v_taxable_value * v_cgst_rate / 100, 2);
        v_sgst_amount := ROUND(v_taxable_value * v_sgst_rate / 100, 2);
        v_igst_amount := 0;
        v_line_tax := v_cgst_amount + v_sgst_amount;
      ELSE
        v_cgst_rate := 0;
        v_sgst_rate := 0;
        v_igst_rate := v_tax_percent;
        v_cgst_amount := 0;
        v_sgst_amount := 0;
        v_igst_amount := ROUND(v_taxable_value * v_igst_rate / 100, 2);
        v_line_tax := v_igst_amount;
      END IF;

      v_taxable_total := v_taxable_total + v_taxable_value;
      v_cgst_total := v_cgst_total + v_cgst_amount;
      v_sgst_total := v_sgst_total + v_sgst_amount;
      v_igst_total := v_igst_total + v_igst_amount;
      v_subtotal := v_subtotal + v_line_amount;
      v_discount := v_discount + v_line_discount;
      v_tax := v_tax + v_line_tax;

      v_normalized_items := v_normalized_items || jsonb_build_array(jsonb_build_object(
        'item_id', v_item_id,
        'item_name', v_item_name,
        'hsn_code', v_hsn_code,
        'quantity', v_quantity,
        'unit', v_unit,
        'rate', v_rate,
        'tax_percent', v_tax_percent,
        'discount_percent', v_discount_percent
      ));
    ELSE
      v_line_amount := v_quantity * v_rate;
      v_line_discount := v_line_amount * v_discount_percent / 100;
      v_line_tax := (v_line_amount - v_line_discount) * v_tax_percent / 100;
      v_subtotal := v_subtotal + v_line_amount;
      v_discount := v_discount + v_line_discount;
      v_tax := v_tax + v_line_tax;

      v_normalized_items := v_normalized_items || jsonb_build_array(jsonb_build_object(
        'item_id', v_item_id,
        'item_name', v_item_name,
        'quantity', v_quantity,
        'unit', v_unit,
        'rate', v_rate,
        'tax_percent', v_tax_percent,
        'discount_percent', v_discount_percent
      ));
    END IF;
  END LOOP;

  IF v_document_type = 'gst_tax_invoice' THEN
    v_total := v_taxable_total + v_tax;
  ELSE
    v_total := v_subtotal - v_discount + v_tax;
  END IF;

  v_paid := CASE
    WHEN v_payment_type = 'cash' THEN v_total
    ELSE COALESCE(p_amount_paid, 0)
  END;
  IF v_paid < 0 THEN
    RAISE EXCEPTION 'Amount paid cannot be negative.' USING ERRCODE = '22023';
  END IF;
  v_balance := v_total - v_paid;

  v_request_payload := jsonb_build_object(
    'invoice_date', v_invoice_date,
    'party_id', p_party_id,
    'party_name', v_party_name,
    'payment_type', v_payment_type,
    'payment_method', v_payment_method,
    'amount_paid', v_paid,
    'notes', NULLIF(p_notes, ''),
    'items', v_normalized_items
  );

  IF v_document_type = 'gst_tax_invoice' THEN
    v_gst_payload := jsonb_build_object(
      'document_type', v_document_type,
      'tax_calculation_version', v_tax_calc_version,
      'place_of_supply_state_code', v_pos_state_code,
      'supply_type', v_supply_type,
      'seller_snapshot', jsonb_build_object(
        'legal_name', v_seller_legal_name,
        'trade_name', v_seller_trade_name,
        'gstin', v_seller_gstin,
        'address', v_seller_address,
        'state_code', v_seller_state_code,
        'profile_version', v_seller_profile_version
      ),
      'buyer_snapshot', jsonb_build_object(
        'name', v_buyer_name,
        'gstin', v_buyer_gstin,
        'registration_type', v_buyer_reg_type,
        'address', v_buyer_address,
        'state_code', v_buyer_state_code
      )
    );
    v_request_payload := v_request_payload || jsonb_build_object('gst_details', v_gst_payload);
  ELSIF p_gst_details IS NOT NULL THEN
    v_request_payload := v_request_payload || jsonb_build_object(
      'gst_details', jsonb_build_object('document_type', v_document_type)
    );
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_tenant_id::TEXT || ':' || p_operation_id::TEXT, 0)
  );

  SELECT request_payload, invoice_id
  INTO v_operation
  FROM public.invoice_creation_operations
  WHERE tenant_id = p_tenant_id
    AND operation_id = p_operation_id;

  IF FOUND THEN
    IF v_operation.request_payload IS DISTINCT FROM v_request_payload THEN
      RAISE EXCEPTION 'Invoice operation ID was already used with different data.'
        USING ERRCODE = '55000';
    END IF;

    SELECT * INTO v_invoice
    FROM public.invoices
    WHERE id = v_operation.invoice_id
      AND tenant_id = p_tenant_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Previously created invoice could not be found.'
        USING ERRCODE = '23503';
    END IF;
    RETURN to_jsonb(v_invoice);
  END IF;

  IF p_party_id IS NOT NULL THEN
    SELECT id INTO v_party
    FROM public.parties
    WHERE id = p_party_id
      AND tenant_id = p_tenant_id
      AND deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Party not found in the selected tenant.'
        USING ERRCODE = '23503';
    END IF;
  END IF;

  INSERT INTO public.invoices (
    tenant_id, invoice_date, party_id, party_name, payment_type, payment_method,
    subtotal, tax_amount, discount_amount, total_amount, amount_paid, balance_due, notes,
    document_type, tax_calculation_version,
    seller_legal_name, seller_trade_name, seller_gstin, seller_address,
    seller_state_code, seller_state_name, seller_profile_version,
    buyer_name, buyer_gstin, buyer_registration_type, buyer_address,
    buyer_state_code, buyer_state_name,
    place_of_supply_state_code, place_of_supply_state_name, supply_type,
    taxable_amount, cgst_amount, sgst_amount, igst_amount
  ) VALUES (
    p_tenant_id, v_invoice_date, p_party_id, v_party_name, v_payment_type, v_payment_method,
    v_subtotal, v_tax, v_discount, v_total, v_paid, v_balance, NULLIF(p_notes, ''),
    v_document_type, v_tax_calc_version,
    v_seller_legal_name, v_seller_trade_name, v_seller_gstin, v_seller_address,
    v_seller_state_code, v_seller_state_name, v_seller_profile_version,
    v_buyer_name, v_buyer_gstin, v_buyer_reg_type, v_buyer_address,
    v_buyer_state_code, v_buyer_state_name,
    v_pos_state_code, v_pos_state_name, v_supply_type,
    CASE WHEN v_document_type = 'gst_tax_invoice' THEN v_taxable_total ELSE NULL END,
    CASE WHEN v_document_type = 'gst_tax_invoice' THEN v_cgst_total ELSE NULL END,
    CASE WHEN v_document_type = 'gst_tax_invoice' THEN v_sgst_total ELSE NULL END,
    CASE WHEN v_document_type = 'gst_tax_invoice' THEN v_igst_total ELSE NULL END
  )
  RETURNING * INTO v_invoice;

  FOR v_line IN SELECT value FROM jsonb_array_elements(v_normalized_items)
  LOOP
    v_item_id := NULLIF(v_line->>'item_id', '')::UUID;
    v_item_name := v_line->>'item_name';
    v_hsn_code := NULLIF(BTRIM(COALESCE(v_line->>'hsn_code', '')), '');
    v_quantity := (v_line->>'quantity')::NUMERIC;
    v_unit := v_line->>'unit';
    v_rate := (v_line->>'rate')::NUMERIC;
    v_tax_percent := (v_line->>'tax_percent')::NUMERIC;
    v_discount_percent := (v_line->>'discount_percent')::NUMERIC;

    IF v_document_type = 'gst_tax_invoice' THEN
      v_line_amount := ROUND(v_quantity * v_rate, 2);
      v_line_discount := ROUND(v_line_amount * v_discount_percent / 100, 2);
      v_taxable_value := v_line_amount - v_line_discount;
      IF v_supply_type = 'intrastate' THEN
        v_cgst_rate := ROUND(v_tax_percent / 2, 2);
        v_sgst_rate := ROUND(v_tax_percent / 2, 2);
        v_igst_rate := 0;
        v_cgst_amount := ROUND(v_taxable_value * v_cgst_rate / 100, 2);
        v_sgst_amount := ROUND(v_taxable_value * v_sgst_rate / 100, 2);
        v_igst_amount := 0;
        v_line_tax := v_cgst_amount + v_sgst_amount;
      ELSE
        v_cgst_rate := 0;
        v_sgst_rate := 0;
        v_igst_rate := v_tax_percent;
        v_cgst_amount := 0;
        v_sgst_amount := 0;
        v_igst_amount := ROUND(v_taxable_value * v_igst_rate / 100, 2);
        v_line_tax := v_igst_amount;
      END IF;

      INSERT INTO public.invoice_items (
        tenant_id, invoice_id, item_id, item_name, hsn_code, quantity, unit, rate,
        tax_percent, tax_amount, discount_percent, discount_amount,
        taxable_value, cgst_rate, cgst_amount, sgst_rate, sgst_amount,
        igst_rate, igst_amount, amount
      ) VALUES (
        p_tenant_id, v_invoice.id, v_item_id, v_item_name, v_hsn_code, v_quantity, v_unit, v_rate,
        v_tax_percent, v_line_tax, v_discount_percent, v_line_discount,
        v_taxable_value, v_cgst_rate, v_cgst_amount, v_sgst_rate, v_sgst_amount,
        v_igst_rate, v_igst_amount, v_taxable_value + v_line_tax
      );
    ELSE
      v_line_amount := v_quantity * v_rate;
      v_line_discount := v_line_amount * v_discount_percent / 100;
      v_line_tax := (v_line_amount - v_line_discount) * v_tax_percent / 100;

      INSERT INTO public.invoice_items (
        tenant_id, invoice_id, item_id, item_name, quantity, unit, rate,
        tax_percent, tax_amount, discount_percent, discount_amount, amount
      ) VALUES (
        p_tenant_id, v_invoice.id, v_item_id, v_item_name, v_quantity, v_unit, v_rate,
        v_tax_percent, v_line_tax, v_discount_percent, v_line_discount,
        v_line_amount - v_line_discount + v_line_tax
      );
    END IF;

    IF v_item_id IS NOT NULL THEN
      SELECT id INTO v_item
      FROM public.items
      WHERE id = v_item_id
        AND tenant_id = p_tenant_id
        AND deleted_at IS NULL
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'One or more items were not found in the selected tenant.'
          USING ERRCODE = '23503';
      END IF;

      UPDATE public.items
      SET current_stock = current_stock - v_quantity
      WHERE id = v_item_id
        AND tenant_id = p_tenant_id
        AND deleted_at IS NULL;

      INSERT INTO public.stock_adjustments (
        tenant_id, item_id, type, quantity, reference_id, notes
      ) VALUES (
        p_tenant_id, v_item_id, 'sale', v_quantity, v_invoice.id,
        'Sale #' || v_invoice.invoice_number
      );
    END IF;
  END LOOP;

  IF v_payment_type = 'credit' AND v_balance > 0 AND p_party_id IS NOT NULL THEN
    UPDATE public.parties
    SET balance = balance + v_balance
    WHERE id = p_party_id
      AND tenant_id = p_tenant_id
      AND deleted_at IS NULL;
  END IF;

  INSERT INTO public.invoice_creation_operations (
    tenant_id, operation_id, request_payload, invoice_id
  ) VALUES (
    p_tenant_id, p_operation_id, v_request_payload, v_invoice.id
  );

  RETURN to_jsonb(v_invoice);
END;
$$;

REVOKE ALL ON FUNCTION public.create_invoice(
  UUID, UUID, DATE, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT, JSONB, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_invoice(
  UUID, UUID, DATE, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT, JSONB, JSONB
) TO authenticated;

-- 9. Replace edit_invoice with GST-aware atomic recalculation
DROP FUNCTION IF EXISTS public.edit_invoice(
  UUID, DATE, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT, JSONB, TEXT
);

CREATE OR REPLACE FUNCTION public.edit_invoice(
  p_invoice_id UUID,
  p_invoice_date DATE,
  p_party_id UUID,
  p_party_name TEXT,
  p_payment_type TEXT,
  p_payment_method TEXT,
  p_amount_paid NUMERIC,
  p_notes TEXT,
  p_items JSONB,
  p_reason TEXT,
  p_gst_details JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_party RECORD;
  v_line JSONB;
  v_stock RECORD;
  v_subtotal NUMERIC := 0;
  v_tax NUMERIC := 0;
  v_discount NUMERIC := 0;
  v_taxable_total NUMERIC := 0;
  v_cgst_total NUMERIC := 0;
  v_sgst_total NUMERIC := 0;
  v_igst_total NUMERIC := 0;
  v_total NUMERIC;
  v_paid NUMERIC;
  v_balance NUMERIC;
  v_line_amount NUMERIC;
  v_line_discount NUMERIC;
  v_taxable_value NUMERIC;
  v_cgst_rate NUMERIC;
  v_cgst_amount NUMERIC;
  v_sgst_rate NUMERIC;
  v_sgst_amount NUMERIC;
  v_igst_rate NUMERIC;
  v_igst_amount NUMERIC;
  v_line_tax NUMERIC;
  v_tax_percent NUMERIC;
  v_discount_percent NUMERIC;
  v_hsn_code TEXT;
  v_document_type TEXT;
  v_tax_calc_version TEXT;
  v_seller_legal_name TEXT;
  v_seller_trade_name TEXT;
  v_seller_gstin TEXT;
  v_seller_address TEXT;
  v_seller_state_code TEXT;
  v_seller_state_name TEXT;
  v_seller_profile_version INTEGER;
  v_buyer_name TEXT;
  v_buyer_gstin TEXT;
  v_buyer_reg_type TEXT;
  v_buyer_address TEXT;
  v_buyer_state_code TEXT;
  v_buyer_state_name TEXT;
  v_pos_state_code TEXT;
  v_pos_state_name TEXT;
  v_supply_type TEXT;
  v_buyer_json JSONB;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  IF NULLIF(BTRIM(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'A reason is required to edit a sale.' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one sale item is required.' USING ERRCODE = '22023';
  END IF;
  IF p_payment_type NOT IN ('cash', 'credit') THEN
    RAISE EXCEPTION 'Invalid payment type.' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method NOT IN ('cash', 'upi', 'bank') THEN
    RAISE EXCEPTION 'Invalid payment method.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_invoice
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT is_super_admin() AND NOT is_tenant_admin(v_invoice.tenant_id) THEN
    RAISE EXCEPTION 'Only tenant administrators can edit sales.' USING ERRCODE = '42501';
  END IF;
  IF v_invoice.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Voided sales cannot be edited.' USING ERRCODE = '55000';
  END IF;

  IF p_party_id IS NOT NULL THEN
    SELECT * INTO v_party
    FROM public.parties
    WHERE id = p_party_id
      AND tenant_id = v_invoice.tenant_id
      AND deleted_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Party not found or discarded.' USING ERRCODE = '23503';
    END IF;
  END IF;

  -- Preserve existing document classification & seller snapshot by default
  v_document_type := COALESCE(
    CASE WHEN p_gst_details IS NOT NULL THEN NULLIF(BTRIM(p_gst_details->>'document_type'), '') END,
    v_invoice.document_type
  );

  IF v_document_type = 'gst_tax_invoice' THEN
    IF v_invoice.document_type = 'gst_tax_invoice' THEN
      v_tax_calc_version := COALESCE(v_invoice.tax_calculation_version, 'gst_v1');
      v_seller_legal_name := v_invoice.seller_legal_name;
      v_seller_trade_name := v_invoice.seller_trade_name;
      v_seller_gstin := v_invoice.seller_gstin;
      v_seller_address := v_invoice.seller_address;
      v_seller_state_code := v_invoice.seller_state_code;
      v_seller_state_name := v_invoice.seller_state_name;
      v_seller_profile_version := v_invoice.seller_profile_version;
    ELSE
      RAISE EXCEPTION 'Legacy or non-GST invoices cannot be converted into GST tax invoices during edit.'
        USING ERRCODE = '22023';
    END IF;

    v_pos_state_code := COALESCE(
      CASE WHEN p_gst_details IS NOT NULL THEN NULLIF(BTRIM(COALESCE(p_gst_details->>'place_of_supply_state_code', '')), '') END,
      v_invoice.place_of_supply_state_code
    );
    IF v_pos_state_code IS NULL OR public.gst_state_name(v_pos_state_code) IS NULL THEN
      RAISE EXCEPTION 'Place of supply state is required for a GST tax invoice.'
        USING ERRCODE = '22023';
    END IF;
    v_pos_state_name := public.gst_state_name(v_pos_state_code);

    v_buyer_json := CASE WHEN p_gst_details IS NOT NULL THEN p_gst_details->'buyer_snapshot' ELSE NULL END;
    IF v_buyer_json IS NOT NULL AND jsonb_typeof(v_buyer_json) = 'object' THEN
      v_buyer_name := COALESCE(NULLIF(BTRIM(COALESCE(v_buyer_json->>'name', '')), ''), p_party_name);
      v_buyer_gstin := NULLIF(UPPER(BTRIM(COALESCE(v_buyer_json->>'gstin', ''))), '');
      v_buyer_reg_type := COALESCE(NULLIF(BTRIM(COALESCE(v_buyer_json->>'registration_type', '')), ''), 'unregistered');
      v_buyer_address := NULLIF(BTRIM(COALESCE(v_buyer_json->>'address', '')), '');
      v_buyer_state_code := NULLIF(BTRIM(COALESCE(v_buyer_json->>'state_code', '')), '');
    ELSE
      v_buyer_name := COALESCE(v_invoice.buyer_name, p_party_name);
      v_buyer_gstin := v_invoice.buyer_gstin;
      v_buyer_reg_type := COALESCE(v_invoice.buyer_registration_type, 'unregistered');
      v_buyer_address := v_invoice.buyer_address;
      v_buyer_state_code := v_invoice.buyer_state_code;
    END IF;

    IF v_buyer_gstin IS NOT NULL AND NOT public.is_valid_gstin(v_buyer_gstin) THEN
      RAISE EXCEPTION 'Buyer GSTIN format or checksum is invalid.' USING ERRCODE = '22023';
    END IF;
    v_buyer_state_name := CASE
      WHEN v_buyer_state_code IS NOT NULL THEN public.gst_state_name(v_buyer_state_code)
      ELSE NULL
    END;

    v_supply_type := CASE
      WHEN v_seller_state_code = v_pos_state_code THEN 'intrastate'
      ELSE 'interstate'
    END;
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_tax_percent := COALESCE((v_line->>'tax_percent')::NUMERIC, 0);
    v_discount_percent := COALESCE((v_line->>'discount_percent')::NUMERIC, 0);

    IF COALESCE((v_line->>'quantity')::NUMERIC, 0) <= 0
      OR COALESCE((v_line->>'rate')::NUMERIC, -1) < 0
      OR v_tax_percent < 0
      OR v_tax_percent > 100
      OR v_discount_percent < 0
      OR v_discount_percent > 100 THEN
      RAISE EXCEPTION 'Sale item quantity, rate, tax, or discount is invalid.'
        USING ERRCODE = '22023';
    END IF;

    IF NULLIF(v_line->>'item_id', '') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.items
      WHERE id = (v_line->>'item_id')::UUID
        AND tenant_id = v_invoice.tenant_id
        AND deleted_at IS NULL
    ) THEN
      RAISE EXCEPTION 'A sale item is unavailable or discarded.' USING ERRCODE = '23503';
    END IF;

    IF v_document_type = 'gst_tax_invoice' THEN
      v_line_amount := ROUND((v_line->>'quantity')::NUMERIC * (v_line->>'rate')::NUMERIC, 2);
      v_line_discount := ROUND(v_line_amount * v_discount_percent / 100, 2);
      v_taxable_value := v_line_amount - v_line_discount;
      IF v_supply_type = 'intrastate' THEN
        v_cgst_rate := ROUND(v_tax_percent / 2, 2);
        v_sgst_rate := ROUND(v_tax_percent / 2, 2);
        v_cgst_amount := ROUND(v_taxable_value * v_cgst_rate / 100, 2);
        v_sgst_amount := ROUND(v_taxable_value * v_sgst_rate / 100, 2);
        v_igst_amount := 0;
        v_line_tax := v_cgst_amount + v_sgst_amount;
      ELSE
        v_cgst_amount := 0;
        v_sgst_amount := 0;
        v_igst_amount := ROUND(v_taxable_value * v_tax_percent / 100, 2);
        v_line_tax := v_igst_amount;
      END IF;
      v_taxable_total := v_taxable_total + v_taxable_value;
      v_cgst_total := v_cgst_total + v_cgst_amount;
      v_sgst_total := v_sgst_total + v_sgst_amount;
      v_igst_total := v_igst_total + v_igst_amount;
      v_subtotal := v_subtotal + v_line_amount;
      v_discount := v_discount + v_line_discount;
      v_tax := v_tax + v_line_tax;
    ELSE
      v_line_amount := (v_line->>'quantity')::NUMERIC * (v_line->>'rate')::NUMERIC;
      v_line_discount := v_line_amount * v_discount_percent / 100;
      v_line_tax := (v_line_amount - v_line_discount) * v_tax_percent / 100;
      v_subtotal := v_subtotal + v_line_amount;
      v_discount := v_discount + v_line_discount;
      v_tax := v_tax + v_line_tax;
    END IF;
  END LOOP;

  IF v_document_type = 'gst_tax_invoice' THEN
    v_total := v_taxable_total + v_tax;
  ELSE
    v_total := v_subtotal - v_discount + v_tax;
  END IF;

  v_paid := CASE WHEN p_payment_type = 'cash' THEN v_total ELSE COALESCE(p_amount_paid, 0) END;
  IF v_paid < 0 OR v_paid > v_total THEN
    RAISE EXCEPTION 'Amount received must be between zero and the sale total.'
      USING ERRCODE = '22023';
  END IF;
  v_balance := v_total - v_paid;

  FOR v_stock IN
    SELECT item_id, SUM(quantity_delta) AS quantity_delta
    FROM (
      SELECT item_id, quantity AS quantity_delta
      FROM public.invoice_items
      WHERE invoice_id = p_invoice_id
        AND tenant_id = v_invoice.tenant_id
        AND deleted_at IS NULL
        AND item_id IS NOT NULL
      UNION ALL
      SELECT NULLIF(value->>'item_id', '')::UUID,
             -(value->>'quantity')::NUMERIC
      FROM jsonb_array_elements(p_items)
      WHERE NULLIF(value->>'item_id', '') IS NOT NULL
    ) movements
    GROUP BY item_id
    HAVING SUM(quantity_delta) <> 0
  LOOP
    UPDATE public.items
    SET current_stock = current_stock + v_stock.quantity_delta,
        change_reason = 'Sale #' || v_invoice.invoice_number || ' edited: ' || BTRIM(p_reason)
    WHERE id = v_stock.item_id
      AND tenant_id = v_invoice.tenant_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cannot adjust stock: an item from this sale no longer exists.'
        USING ERRCODE = '23503';
    END IF;

    INSERT INTO public.stock_adjustments (
      tenant_id, item_id, type, quantity, reference_id, notes
    ) VALUES (
      v_invoice.tenant_id,
      v_stock.item_id,
      CASE WHEN v_stock.quantity_delta > 0 THEN 'add' ELSE 'reduce' END,
      ABS(v_stock.quantity_delta),
      p_invoice_id,
      'Sale #' || v_invoice.invoice_number || ' edit: ' || BTRIM(p_reason)
    );
  END LOOP;

  IF v_invoice.payment_type = 'credit' AND v_invoice.party_id IS NOT NULL THEN
    UPDATE public.parties
    SET balance = balance - v_invoice.balance_due,
        change_reason = 'Sale #' || v_invoice.invoice_number || ' edited'
    WHERE id = v_invoice.party_id
      AND tenant_id = v_invoice.tenant_id;
  END IF;

  IF p_payment_type = 'credit' AND p_party_id IS NOT NULL AND v_balance > 0 THEN
    UPDATE public.parties
    SET balance = balance + v_balance,
        change_reason = 'Sale #' || v_invoice.invoice_number || ' edited'
    WHERE id = p_party_id
      AND tenant_id = v_invoice.tenant_id;
  END IF;

  UPDATE public.invoice_items
  SET deleted_at = NOW(),
      deleted_reason = 'Replaced during sale edit: ' || BTRIM(p_reason)
  WHERE invoice_id = p_invoice_id
    AND tenant_id = v_invoice.tenant_id
    AND deleted_at IS NULL;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_hsn_code := NULLIF(BTRIM(COALESCE(v_line->>'hsn_code', '')), '');
    v_tax_percent := COALESCE((v_line->>'tax_percent')::NUMERIC, 0);
    v_discount_percent := COALESCE((v_line->>'discount_percent')::NUMERIC, 0);

    IF v_document_type = 'gst_tax_invoice' THEN
      v_line_amount := ROUND((v_line->>'quantity')::NUMERIC * (v_line->>'rate')::NUMERIC, 2);
      v_line_discount := ROUND(v_line_amount * v_discount_percent / 100, 2);
      v_taxable_value := v_line_amount - v_line_discount;
      IF v_supply_type = 'intrastate' THEN
        v_cgst_rate := ROUND(v_tax_percent / 2, 2);
        v_sgst_rate := ROUND(v_tax_percent / 2, 2);
        v_igst_rate := 0;
        v_cgst_amount := ROUND(v_taxable_value * v_cgst_rate / 100, 2);
        v_sgst_amount := ROUND(v_taxable_value * v_sgst_rate / 100, 2);
        v_igst_amount := 0;
        v_line_tax := v_cgst_amount + v_sgst_amount;
      ELSE
        v_cgst_rate := 0;
        v_sgst_rate := 0;
        v_igst_rate := v_tax_percent;
        v_cgst_amount := 0;
        v_sgst_amount := 0;
        v_igst_amount := ROUND(v_taxable_value * v_igst_rate / 100, 2);
        v_line_tax := v_igst_amount;
      END IF;

      INSERT INTO public.invoice_items (
        tenant_id, invoice_id, item_id, item_name, hsn_code, quantity, unit, rate,
        tax_percent, tax_amount, discount_percent, discount_amount,
        taxable_value, cgst_rate, cgst_amount, sgst_rate, sgst_amount,
        igst_rate, igst_amount, amount
      ) VALUES (
        v_invoice.tenant_id, p_invoice_id, NULLIF(v_line->>'item_id', '')::UUID,
        v_line->>'item_name', v_hsn_code, (v_line->>'quantity')::NUMERIC, v_line->>'unit',
        (v_line->>'rate')::NUMERIC, v_tax_percent, v_line_tax, v_discount_percent, v_line_discount,
        v_taxable_value, v_cgst_rate, v_cgst_amount, v_sgst_rate, v_sgst_amount,
        v_igst_rate, v_igst_amount, v_taxable_value + v_line_tax
      );
    ELSE
      v_line_amount := (v_line->>'quantity')::NUMERIC * (v_line->>'rate')::NUMERIC;
      v_line_discount := v_line_amount * v_discount_percent / 100;
      v_line_tax := (v_line_amount - v_line_discount) * v_tax_percent / 100;

      INSERT INTO public.invoice_items (
        tenant_id, invoice_id, item_id, item_name, quantity, unit, rate,
        tax_percent, tax_amount, discount_percent, discount_amount, amount
      ) VALUES (
        v_invoice.tenant_id, p_invoice_id, NULLIF(v_line->>'item_id', '')::UUID,
        v_line->>'item_name', (v_line->>'quantity')::NUMERIC, v_line->>'unit',
        (v_line->>'rate')::NUMERIC, v_tax_percent, v_line_tax,
        v_discount_percent, v_line_discount, v_line_amount - v_line_discount + v_line_tax
      );
    END IF;
  END LOOP;

  UPDATE public.invoices
  SET invoice_date = p_invoice_date,
      party_id = p_party_id,
      party_name = p_party_name,
      payment_type = p_payment_type,
      payment_method = p_payment_method,
      subtotal = v_subtotal,
      tax_amount = v_tax,
      discount_amount = v_discount,
      total_amount = v_total,
      amount_paid = v_paid,
      balance_due = v_balance,
      notes = p_notes,
      change_reason = BTRIM(p_reason),
      document_type = v_document_type,
      tax_calculation_version = v_tax_calc_version,
      seller_legal_name = v_seller_legal_name,
      seller_trade_name = v_seller_trade_name,
      seller_gstin = v_seller_gstin,
      seller_address = v_seller_address,
      seller_state_code = v_seller_state_code,
      seller_state_name = v_seller_state_name,
      seller_profile_version = v_seller_profile_version,
      buyer_name = v_buyer_name,
      buyer_gstin = v_buyer_gstin,
      buyer_registration_type = v_buyer_reg_type,
      buyer_address = v_buyer_address,
      buyer_state_code = v_buyer_state_code,
      buyer_state_name = v_buyer_state_name,
      place_of_supply_state_code = v_pos_state_code,
      place_of_supply_state_name = v_pos_state_name,
      supply_type = v_supply_type,
      taxable_amount = CASE WHEN v_document_type = 'gst_tax_invoice' THEN v_taxable_total ELSE NULL END,
      cgst_amount = CASE WHEN v_document_type = 'gst_tax_invoice' THEN v_cgst_total ELSE NULL END,
      sgst_amount = CASE WHEN v_document_type = 'gst_tax_invoice' THEN v_sgst_total ELSE NULL END,
      igst_amount = CASE WHEN v_document_type = 'gst_tax_invoice' THEN v_igst_total ELSE NULL END
  WHERE id = p_invoice_id;

  RETURN jsonb_build_object('success', true, 'invoice_id', p_invoice_id);
END;
$$;

REVOKE ALL ON FUNCTION public.edit_invoice(
  UUID, DATE, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT, JSONB, TEXT, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_invoice(
  UUID, DATE, UUID, TEXT, TEXT, TEXT, NUMERIC, TEXT, JSONB, TEXT, JSONB
) TO authenticated;

-- 10. Publish tenant_gst_profiles to PowerSync logical replication publication (if present)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'powersync')
    AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'powersync'
        AND schemaname = 'public'
        AND tablename = 'tenant_gst_profiles'
    ) THEN
    ALTER PUBLICATION powersync ADD TABLE public.tenant_gst_profiles;
  END IF;
END;
$$;

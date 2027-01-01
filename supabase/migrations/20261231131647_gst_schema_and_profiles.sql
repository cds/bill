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

-- 10. Publish tenant_gst_profiles to PowerSync logical replication publication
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
$$;;

CREATE OR REPLACE FUNCTION public.import_master_data(
  p_tenant_id UUID,
  p_kind TEXT,
  p_rows JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row JSONB;
  v_name TEXT;
  v_normalized_name TEXT;
  v_party_type TEXT;
  v_source_row INTEGER;
  v_seen_names TEXT[] := ARRAY[]::TEXT[];
  v_imported INTEGER := 0;
  v_skipped JSONB := '[]'::JSONB;
  v_item_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_super_admin() AND NOT public.is_tenant_admin(p_tenant_id) THEN
    RAISE EXCEPTION 'Only tenant administrators can import business data' USING ERRCODE = '42501';
  END IF;

  IF p_kind IS NULL OR p_kind NOT IN ('items', 'parties') THEN
    RAISE EXCEPTION 'Import kind must be items or parties' USING ERRCODE = '22023';
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) = 0 OR jsonb_array_length(p_rows) > 2000 THEN
    RAISE EXCEPTION 'Import must contain between 1 and 2000 rows' USING ERRCODE = '22023';
  END IF;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows)
  LOOP
    v_name := BTRIM(COALESCE(v_row ->> 'name', ''));
    v_source_row := NULLIF(v_row ->> 'source_row', '')::INTEGER;
    v_normalized_name := LOWER(REGEXP_REPLACE(v_name, '\s+', ' ', 'g'));

    IF p_kind = 'items' THEN
      IF v_normalized_name = ANY(v_seen_names) OR EXISTS (
        SELECT 1
        FROM public.items i
        WHERE i.tenant_id = p_tenant_id
          AND i.deleted_at IS NULL
          AND LOWER(REGEXP_REPLACE(BTRIM(i.name), '\s+', ' ', 'g')) = v_normalized_name
      ) THEN
        v_seen_names := ARRAY_APPEND(v_seen_names, v_normalized_name);
        v_skipped := v_skipped || JSONB_BUILD_ARRAY(JSONB_BUILD_OBJECT(
          'row', v_source_row,
          'reason', 'An item with this name already exists'
        ));
        CONTINUE;
      END IF;

      INSERT INTO public.items (
        tenant_id, name, unit, sale_price, purchase_price, opening_stock,
        current_stock, low_stock_threshold, hsn_code
      )
      VALUES (
        p_tenant_id,
        v_name,
        COALESCE(NULLIF(BTRIM(v_row ->> 'unit'), ''), 'Pcs'),
        COALESCE((v_row ->> 'sale_price')::NUMERIC, 0),
        COALESCE((v_row ->> 'purchase_price')::NUMERIC, 0),
        COALESCE((v_row ->> 'opening_stock')::NUMERIC, 0),
        COALESCE((v_row ->> 'opening_stock')::NUMERIC, 0),
        COALESCE((v_row ->> 'low_stock_threshold')::NUMERIC, 10),
        NULLIF(BTRIM(v_row ->> 'hsn_code'), '')
      )
      RETURNING id INTO v_item_id;

      IF COALESCE((v_row ->> 'opening_stock')::NUMERIC, 0) > 0 THEN
        INSERT INTO public.stock_adjustments (item_id, tenant_id, type, quantity, notes)
        VALUES (v_item_id, p_tenant_id, 'opening', (v_row ->> 'opening_stock')::NUMERIC, 'Opening stock imported from spreadsheet');
      END IF;

      v_seen_names := ARRAY_APPEND(v_seen_names, v_normalized_name);
      v_imported := v_imported + 1;
    ELSE
      v_party_type := COALESCE(NULLIF(v_row ->> 'type', ''), 'customer');
      v_normalized_name := v_normalized_name || CHR(31) || v_party_type;

      IF v_normalized_name = ANY(v_seen_names) OR EXISTS (
        SELECT 1
        FROM public.parties p
        WHERE p.tenant_id = p_tenant_id
          AND p.deleted_at IS NULL
          AND LOWER(REGEXP_REPLACE(BTRIM(p.name), '\s+', ' ', 'g')) = LOWER(REGEXP_REPLACE(v_name, '\s+', ' ', 'g'))
          AND p.type = v_party_type
      ) THEN
        v_seen_names := ARRAY_APPEND(v_seen_names, v_normalized_name);
        v_skipped := v_skipped || JSONB_BUILD_ARRAY(JSONB_BUILD_OBJECT(
          'row', v_source_row,
          'reason', 'A party with this name and type already exists'
        ));
        CONTINUE;
      END IF;

      INSERT INTO public.parties (
        tenant_id, name, type, balance, billing_name, phone, address,
        gstin, gst_registration_type, address_line1, address_line2,
        city, state_code, state_name, pincode, country
      )
      VALUES (
        p_tenant_id,
        v_name,
        v_party_type,
        COALESCE((v_row ->> 'balance')::NUMERIC, 0),
        NULLIF(BTRIM(v_row ->> 'billing_name'), ''),
        NULLIF(BTRIM(v_row ->> 'phone'), ''),
        NULLIF(BTRIM(v_row ->> 'address'), ''),
        NULLIF(UPPER(BTRIM(v_row ->> 'gstin')), ''),
        COALESCE(NULLIF(v_row ->> 'gst_registration_type', ''), 'unregistered'),
        NULLIF(BTRIM(v_row ->> 'address_line1'), ''),
        NULLIF(BTRIM(v_row ->> 'address_line2'), ''),
        NULLIF(BTRIM(v_row ->> 'city'), ''),
        NULLIF(BTRIM(v_row ->> 'state_code'), ''),
        public.gst_state_name(NULLIF(BTRIM(v_row ->> 'state_code'), '')),
        NULLIF(BTRIM(v_row ->> 'pincode'), ''),
        COALESCE(NULLIF(BTRIM(v_row ->> 'country'), ''), 'India')
      );

      v_seen_names := ARRAY_APPEND(v_seen_names, v_normalized_name);
      v_imported := v_imported + 1;
    END IF;
  END LOOP;

  RETURN JSONB_BUILD_OBJECT(
    'imported', v_imported,
    'skipped', v_skipped,
    'skipped_count', JSONB_ARRAY_LENGTH(v_skipped)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.import_master_data(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_master_data(UUID, TEXT, JSONB) TO authenticated;

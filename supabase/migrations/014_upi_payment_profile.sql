ALTER TABLE public.tenant_gst_profiles
  ADD COLUMN IF NOT EXISTS upi_id TEXT;

ALTER TABLE public.tenant_gst_profiles
  ADD CONSTRAINT tenant_gst_profiles_upi_id_format
  CHECK (
    upi_id IS NULL
    OR upi_id ~ '^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$'
  );

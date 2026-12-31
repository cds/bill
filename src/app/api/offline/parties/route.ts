import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { validatePartyGstInput } from '@/lib/gst';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  const tenantId = request.headers.get('x-tenant-id');
  if (!tenantId) {
    return NextResponse.json({ error: 'Tenant context is missing' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const candidate = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const id = candidate.id;
  const submittedTenantId = candidate.tenant_id;
  const name = candidate.name;
  const billingName = candidate.billing_name;
  const phone = candidate.phone;
  const address = candidate.address;
  const type = candidate.type;
  const operationId = candidate.operation_id;

  if (
    typeof id !== 'string' ||
    !UUID_PATTERN.test(id) ||
    candidate.source !== 'offline' ||
    operationId !== id ||
    typeof submittedTenantId !== 'string' ||
    submittedTenantId !== tenantId ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > 200 ||
    (type !== 'customer' && type !== 'supplier')
  ) {
    return NextResponse.json({ error: 'Invalid party details' }, { status: 400 });
  }

  const gstCheck = validatePartyGstInput(candidate);
  if (!gstCheck.valid) {
    return NextResponse.json({ error: gstCheck.error }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  // Idempotency: Check if this party ID already exists
  const { data: existing, error: lookupError } = await supabase
    .from('parties')
    .select('*')
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (lookupError) {
    console.error('Failed to verify duplicate offline party:', lookupError);
    return NextResponse.json({ error: 'Unable to verify party retry' }, { status: 500 });
  }

  if (existing) {
    const snapshot = existing.offline_payload_snapshot;
    if (
      !existing.created_from_offline ||
      existing.offline_operation_id !== id ||
      !snapshot ||
      typeof snapshot !== 'object' ||
      ['name', 'billing_name', 'phone', 'address', 'type', 'gstin', 'gst_registration_type', 'state_code'].some((field) => (
        (snapshot as Record<string, unknown>)[field] !== candidate[field]
      ))
    ) {
      return NextResponse.json({ error: 'Party ID already exists but was not created by this offline operation' }, { status: 409 });
    }
    return NextResponse.json({ party: existing, duplicate: true }, { status: 200 });
  }

  const { data, error } = await supabase
    .from('parties')
    .insert([{
      id,
      tenant_id: tenantId,
      name: name.trim(),
      billing_name: typeof billingName === 'string' && billingName.trim() ? billingName.trim() : null,
      phone: typeof phone === 'string' && phone.trim() ? phone.trim() : null,
      address: typeof address === 'string' && address.trim() ? address.trim() : null,
      type: type || 'customer',
      balance: 0,
      ...gstCheck.fields,
      created_from_offline: true,
      offline_operation_id: id,
      offline_payload_snapshot: candidate,
      offline_synced_at: new Date().toISOString(),
    }])
    .select()
    .single();

  if (error) {
    console.error('Failed to insert offline party:', error);
    const status = error.code === '42501' ? 403 : (error.code === '22023' || error.code === '23514' ? 400 : 500);
    return NextResponse.json({ error: error.message }, { status });
  }

  return NextResponse.json({ party: data, duplicate: false }, { status: 201 });
}

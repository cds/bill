import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  getStateName,
  isValidStateCode,
  normalizeGstin,
  normalizeStateCode,
  validateGstin,
} from '@/lib/gst';

function getErrorStatus(error: { code?: string }) {
  if (error.code === '42501') return 403;
  if (error.code === '22023' || error.code === '23514') return 400;
  return 500;
}

export async function GET(request: Request) {
  const tenantId = request.headers.get('x-tenant-id');
  if (!tenantId) {
    return NextResponse.json({ error: 'Tenant context is missing' }, { status: 403 });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('tenant_gst_profiles')
    .select('*')
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: getErrorStatus(error) });
  }

  return NextResponse.json(data);
}

export async function PUT(request: Request) {
  const tenantId = request.headers.get('x-tenant-id');
  const tenantRole = request.headers.get('x-tenant-role');
  const systemRole = request.headers.get('x-system-role');
  if (!tenantId) {
    return NextResponse.json({ error: 'Tenant context is missing' }, { status: 403 });
  }
  if (tenantRole !== 'tenant_admin' && systemRole !== 'super_admin') {
    return NextResponse.json(
      { error: 'Only tenant administrators can update GST settings' },
      { status: 403 },
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Invalid GST profile payload' }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const legalName = typeof body.legal_name === 'string' ? body.legal_name.trim() : '';
  const tradeName = typeof body.trade_name === 'string' && body.trade_name.trim()
    ? body.trade_name.trim()
    : null;
  const gstRegistered = body.gst_registered !== false;
  const addressLine1 = typeof body.address_line1 === 'string' ? body.address_line1.trim() : '';
  const addressLine2 = typeof body.address_line2 === 'string' && body.address_line2.trim()
    ? body.address_line2.trim()
    : null;
  const city = typeof body.city === 'string' ? body.city.trim() : '';
  const stateCode = normalizeStateCode(typeof body.state_code === 'string' ? body.state_code : null);
  const pincode = typeof body.pincode === 'string' && body.pincode.trim()
    ? body.pincode.trim()
    : null;
  const country = typeof body.country === 'string' && body.country.trim()
    ? body.country.trim()
    : 'India';
  const upiId = typeof body.upi_id === 'string' && body.upi_id.trim()
    ? body.upi_id.trim()
    : null;

  if (!legalName) {
    return NextResponse.json({ error: 'Legal business name is required.' }, { status: 400 });
  }
  if (!addressLine1) {
    return NextResponse.json({ error: 'Registered address line 1 is required.' }, { status: 400 });
  }
  if (!city) {
    return NextResponse.json({ error: 'City is required.' }, { status: 400 });
  }
  if (!stateCode || !isValidStateCode(stateCode)) {
    return NextResponse.json({ error: 'Select a valid registered state.' }, { status: 400 });
  }
  if (upiId && !/^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$/.test(upiId)) {
    return NextResponse.json({ error: 'Enter a valid UPI ID (for example, name@bank).' }, { status: 400 });
  }

  const normalizedGstin = normalizeGstin(typeof body.gstin === 'string' ? body.gstin : null);
  if (gstRegistered && !normalizedGstin) {
    return NextResponse.json(
      { error: 'GSTIN is required when GST registration is enabled.' },
      { status: 400 },
    );
  }
  if (normalizedGstin) {
    const check = validateGstin(normalizedGstin, { stateCode });
    if (!check.valid) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }
  }

  const payload = {
    tenant_id: tenantId,
    legal_name: legalName,
    trade_name: tradeName,
    gst_registered: gstRegistered,
    gstin: normalizedGstin,
    upi_id: upiId,
    address_line1: addressLine1,
    address_line2: addressLine2,
    city,
    state_code: stateCode,
    state_name: getStateName(stateCode)!,
    pincode,
    country,
  };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('tenant_gst_profiles')
    .upsert(payload, { onConflict: 'tenant_id' })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: getErrorStatus(error) });
  }

  return NextResponse.json(data);
}

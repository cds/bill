import { NextResponse } from 'next/server';
import { POST as createInvoice } from '@/app/api/invoices/route';
import { createClient } from '@/lib/supabase/server';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid invoice request' }, { status: 400 });
  }
  const invoice = body as Record<string, unknown>;
  if (typeof invoice.id !== 'string' || !UUID_PATTERN.test(invoice.id)) {
    return NextResponse.json({ error: 'A valid local invoice ID is required' }, { status: 400 });
  }
  if (invoice.source !== 'offline' || invoice.operation_id !== invoice.id) {
    return NextResponse.json({ error: 'A stable offline operation ID and source are required' }, { status: 400 });
  }
  const activeTenantId = request.headers.get('x-tenant-id');
  const isSuperAdmin = request.headers.get('x-system-role') === 'super_admin';
  if (!activeTenantId && !isSuperAdmin) {
    return NextResponse.json({ error: 'Tenant context is missing' }, { status: 403 });
  }
  if (
    typeof invoice.tenant_id !== 'string' ||
    (!isSuperAdmin && invoice.tenant_id !== activeTenantId)
  ) {
    return NextResponse.json({ error: 'Invoice tenant does not match the current tenant' }, { status: 403 });
  }

  const headers = new Headers(request.headers);
  headers.set('x-tenant-id', invoice.tenant_id);
  headers.set('Idempotency-Key', invoice.id);
  const atomicRequest = new Request(request.url, {
    method: 'POST',
    headers,
    body: JSON.stringify(invoice),
  });

  const response = await createInvoice(atomicRequest);
  if (!response.ok) return response;

  const createdInvoice = await response.clone().json() as { id?: unknown };
  if (typeof createdInvoice.id !== 'string') {
    console.error('Offline invoice creation returned no invoice ID for origin audit.');
    return NextResponse.json({ error: 'Invoice was created but its offline origin could not be recorded.' }, { status: 500 });
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('mark_invoice_created_offline', {
    p_tenant_id: invoice.tenant_id,
    p_invoice_id: createdInvoice.id,
    p_operation_id: invoice.id,
    p_payload: invoice,
  });
  if (error) {
    console.error('Failed to record offline invoice origin:', error);
    return NextResponse.json({ error: 'Invoice was created but its offline origin could not be recorded. Retry sync safely.' }, { status: 500 });
  }

  return response;
}

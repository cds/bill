import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { normalizeImportRows, type ImportKind } from '@/lib/data-management';

export async function POST(request: Request) {
  const tenantId = request.headers.get('x-tenant-id');
  const tenantRole = request.headers.get('x-tenant-role');
  const systemRole = request.headers.get('x-system-role');

  if (!tenantId) {
    return NextResponse.json({ error: 'Tenant context is missing' }, { status: 403 });
  }
  if (tenantRole !== 'tenant_admin' && systemRole !== 'super_admin') {
    return NextResponse.json({ error: 'Only tenant administrators can import data' }, { status: 403 });
  }
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > 10 * 1024 * 1024) {
    return NextResponse.json({ error: 'Import request is too large.' }, { status: 413 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid import payload' }, { status: 400 });
  }

  const payload = body as Record<string, unknown>;
  if (payload.kind !== 'items' && payload.kind !== 'parties') {
    return NextResponse.json({ error: 'Import kind must be items or parties' }, { status: 400 });
  }

  const kind = payload.kind as ImportKind;
  const normalized = normalizeImportRows(kind, payload.rows);
  if (normalized.errors.length > 0) {
    return NextResponse.json(
      { error: 'Fix the highlighted spreadsheet rows before importing.', errors: normalized.errors },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('import_master_data', {
    p_tenant_id: tenantId,
    p_kind: kind,
    p_rows: normalized.rows,
  });

  if (error) {
    console.error('Failed to import tenant master data:', error);
    const status = error.code === '42501'
      ? 403
      : error.code === '22023' || error.code === '23514'
        ? 400
        : 500;
    return NextResponse.json(
      { error: status === 500 ? 'Import failed. No rows were imported; please retry.' : error.message },
      { status },
    );
  }

  return NextResponse.json(data);
}

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const PAGE_SIZE = 1000;
const BACKUP_TABLES = [
  'items',
  'parties',
  'invoices',
  'invoice_items',
  'stock_adjustments',
  'expenses',
] as const;

async function loadTenantRows(supabase: Awaited<ReturnType<typeof createClient>>, table: string, tenantId: string) {
  const rows: unknown[] = [];

  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) {
      return { rows: null, error };
    }

    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) break;
  }

  return { rows, error: null };
}

function safeFilename(value: string) {
  const normalized = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const safe = normalized.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return safe || 'business';
}

export async function GET(request: Request) {
  const tenantId = request.headers.get('x-tenant-id');
  const tenantRole = request.headers.get('x-tenant-role');
  const systemRole = request.headers.get('x-system-role');

  if (!tenantId) {
    return NextResponse.json({ error: 'Tenant context is missing' }, { status: 403 });
  }
  if (tenantRole !== 'tenant_admin' && systemRole !== 'super_admin') {
    return NextResponse.json({ error: 'Only tenant administrators can export a backup' }, { status: 403 });
  }

  const supabase = await createClient();
  const [{ data: tenant, error: tenantError }, ...tableResults] = await Promise.all([
    supabase.from('tenants').select('id, name').eq('id', tenantId).single(),
    ...BACKUP_TABLES.map((table) => loadTenantRows(supabase, table, tenantId)),
  ]);

  if (tenantError) {
    console.error('Failed to load tenant for backup export:', tenantError);
    return NextResponse.json({ error: 'Could not load business details for the backup.' }, { status: 500 });
  }

  const failedTableIndex = tableResults.findIndex((result) => result.error);
  if (failedTableIndex >= 0) {
    console.error(`Failed to load ${BACKUP_TABLES[failedTableIndex]} for backup export:`, tableResults[failedTableIndex].error);
    return NextResponse.json({ error: 'Backup export failed. No download was created; please retry.' }, { status: 500 });
  }

  const { data: gstProfile, error: gstProfileError } = await supabase
    .from('tenant_gst_profiles')
    .select('*')
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (gstProfileError) {
    console.error('Failed to load tenant GST profile for backup export:', gstProfileError);
    return NextResponse.json({ error: 'Backup export failed. No download was created; please retry.' }, { status: 500 });
  }

  const records = Object.fromEntries(
    BACKUP_TABLES.map((table, index) => [table, tableResults[index].rows]),
  );
  const backup = {
    format: 'bill-business-backup',
    version: 1,
    exported_at: new Date().toISOString(),
    tenant,
    records: { ...records, tenant_gst_profile: gstProfile },
  };
  const date = new Date().toISOString().slice(0, 10);
  const filename = `bill-backup-${safeFilename(tenant.name)}-${date}.json`;

  return new Response(JSON.stringify(backup, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

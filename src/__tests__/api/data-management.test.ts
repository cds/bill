import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as importData } from '@/app/api/data/import/route';
import { GET as exportBackup } from '@/app/api/data/backup/route';

const TENANT_ID = 'tenant-uuid-111';
let mockRpc: ReturnType<typeof vi.fn>;
let mockFrom: ReturnType<typeof vi.fn>;
let mockEqCalls: Array<{ table: string; args: unknown[] }>;

vi.mock('next/headers', () => ({
  cookies: vi.fn().mockResolvedValue({
    getAll: () => [],
    set: vi.fn(),
  }),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockFrom(...args),
  })),
}));

function request(
  url: string,
  init: RequestInit = {},
  role = 'tenant_admin',
  systemRole = 'user',
) {
  const headers = new Headers(init.headers);
  headers.set('x-tenant-id', TENANT_ID);
  headers.set('x-tenant-role', role);
  headers.set('x-system-role', systemRole);
  return new Request(url, { ...init, headers });
}

function makeChain(data: unknown, error: unknown = null, table = '') {
  const resolved = { data, error };
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'is', 'order', 'range']) {
    chain[method] = vi.fn().mockReturnThis();
  }
  chain.eq = vi.fn((...args: unknown[]) => {
    mockEqCalls.push({ table, args });
    return chain;
  });
  chain.single = vi.fn().mockResolvedValue(resolved);
  chain.maybeSingle = vi.fn().mockResolvedValue(resolved);
  chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(resolved).then(resolve);
  return chain;
}

describe('tenant data import and backup API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRpc = vi.fn();
    mockFrom = vi.fn();
    mockEqCalls = [];
  });

  it('blocks workers from importing and does not call the database', async () => {
    const response = await importData(request(
      'http://localhost/api/data/import',
      { method: 'POST', body: JSON.stringify({ kind: 'items', rows: [] }) },
      'worker',
    ));

    expect(response.status).toBe(403);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('validates import rows before invoking the atomic database function', async () => {
    const response = await importData(request('http://localhost/api/data/import', {
      method: 'POST',
      body: JSON.stringify({ kind: 'items', rows: [{ source_row: 2, name: '', opening_stock: 3 }] }),
    }));

    expect(response.status).toBe(400);
    expect((await response.json()).errors[0].row).toBe(2);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('sends only normalized tenant-scoped rows to the atomic import function', async () => {
    mockRpc = vi.fn().mockResolvedValue({
      data: { imported: 1, skipped_count: 0, skipped: [] },
      error: null,
    });

    const response = await importData(request('http://localhost/api/data/import', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'items',
        rows: [{ source_row: 3, name: '  Rice  ', sale_price: '₹85', opening_stock: '10' }],
      }),
    }));

    expect(response.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith('import_master_data', {
      p_tenant_id: TENANT_ID,
      p_kind: 'items',
      p_rows: [expect.objectContaining({ source_row: 3, name: 'Rice', sale_price: 85, opening_stock: 10 })],
    });
  });

  it('allows superadmins to import into the selected tenant', async () => {
    mockRpc = vi.fn().mockResolvedValue({
      data: { imported: 1, skipped_count: 0, skipped: [] },
      error: null,
    });

    const response = await importData(request(
      'http://localhost/api/data/import',
      {
        method: 'POST',
        body: JSON.stringify({ kind: 'parties', rows: [{ source_row: 2, name: 'Acme' }] }),
      },
      'super_admin',
      'super_admin',
    ));

    expect(response.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith('import_master_data', {
      p_tenant_id: TENANT_ID,
      p_kind: 'parties',
      p_rows: [expect.objectContaining({ source_row: 2, name: 'Acme' })],
    });
  });

  it('returns a downloadable tenant-scoped JSON backup', async () => {
    mockFrom = vi.fn((table: string) => {
      if (table === 'tenants') return makeChain({ id: TENANT_ID, name: 'Acme Foods' }, null, table);
      if (table === 'tenant_gst_profiles') return makeChain(null, null, table);
      if (table === 'items') return makeChain([{ id: 'item-1', tenant_id: TENANT_ID, name: 'Rice' }], null, table);
      return makeChain([], null, table);
    });

    const response = await exportBackup(request('http://localhost/api/data/backup'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('content-disposition')).toContain('bill-backup-Acme-Foods-');
    expect(body.format).toBe('bill-business-backup');
    expect(body.tenant.id).toBe(TENANT_ID);
    expect(body.records.items).toHaveLength(1);
    expect(body.records.invoice_items).toEqual([]);
  });

  it('allows superadmins to export a backup for the selected tenant', async () => {
    mockFrom = vi.fn((table: string) => {
      if (table === 'tenants') return makeChain({ id: TENANT_ID, name: 'Acme Foods' }, null, table);
      if (table === 'tenant_gst_profiles') return makeChain(null, null, table);
      if (table === 'items') return makeChain([{ id: 'item-1', tenant_id: TENANT_ID, name: 'Rice' }], null, table);
      return makeChain([], null, table);
    });

    const response = await exportBackup(request(
      'http://localhost/api/data/backup',
      {},
      'super_admin',
      'super_admin',
    ));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.tenant.id).toBe(TENANT_ID);
    expect(mockFrom).toHaveBeenCalledWith('tenants');
    expect(mockFrom).toHaveBeenCalledWith('items');
    expect(mockEqCalls).toContainEqual({ table: 'items', args: ['tenant_id', TENANT_ID] });
  });

  it('blocks workers from downloading business backups', async () => {
    const response = await exportBackup(request('http://localhost/api/data/backup', {}, 'worker'));

    expect(response.status).toBe(403);
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

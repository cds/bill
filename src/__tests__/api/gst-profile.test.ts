import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const TENANT_ID = 'tenant-uuid-111';
let mockFrom: ReturnType<typeof vi.fn>;

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: (...args: unknown[]) => mockFrom(...args),
  })),
}));

function makeChain(resolved: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'upsert', 'eq', 'single', 'maybeSingle']) {
    chain[method] = vi.fn().mockReturnThis();
  }
  (chain.single as ReturnType<typeof vi.fn>).mockResolvedValue(resolved);
  (chain.maybeSingle as ReturnType<typeof vi.fn>).mockResolvedValue(resolved);
  return chain;
}

const validProfile = {
  legal_name: 'Eatera Foods Pvt Ltd',
  trade_name: 'Eatera Foods',
  gst_registered: true,
  gstin: '27AAPFU0939F1ZV',
  address_line1: '12 Industrial Area',
  city: 'Pune',
  state_code: '27',
  pincode: '411001',
};

describe('/api/gst-profile', () => {
  beforeEach(() => {
    mockFrom = vi.fn().mockReturnValue(makeChain({ data: { ...validProfile, profile_version: 1 }, error: null }));
  });

  it('requires tenant context for GET', async () => {
    const { GET } = await import('@/app/api/gst-profile/route');
    const res = await GET(new NextRequest('http://localhost/api/gst-profile'));
    expect(res.status).toBe(403);
  });

  it('returns seller GST profile for tenant member', async () => {
    const { GET } = await import('@/app/api/gst-profile/route');
    const res = await GET(new NextRequest('http://localhost/api/gst-profile', {
      headers: { 'x-tenant-id': TENANT_ID },
    }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ gstin: '27AAPFU0939F1ZV' });
  });

  it('blocks workers from modifying GST settings', async () => {
    const { PUT } = await import('@/app/api/gst-profile/route');
    const res = await PUT(new NextRequest('http://localhost/api/gst-profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-tenant-id': TENANT_ID, 'x-tenant-role': 'worker' },
      body: JSON.stringify(validProfile),
    }));
    expect(res.status).toBe(403);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('rejects invalid GSTIN checksum and state mismatch', async () => {
    const { PUT } = await import('@/app/api/gst-profile/route');
    const badChecksum = await PUT(new NextRequest('http://localhost/api/gst-profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-tenant-id': TENANT_ID, 'x-tenant-role': 'tenant_admin' },
      body: JSON.stringify({ ...validProfile, gstin: '27AAPFU0939F1Z0' }),
    }));
    expect(badChecksum.status).toBe(400);

    const stateMismatch = await PUT(new NextRequest('http://localhost/api/gst-profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-tenant-id': TENANT_ID, 'x-tenant-role': 'tenant_admin' },
      body: JSON.stringify({ ...validProfile, state_code: '29' }),
    }));
    expect(stateMismatch.status).toBe(400);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('upserts a valid GST profile for tenant_admin', async () => {
    const { PUT } = await import('@/app/api/gst-profile/route');
    const res = await PUT(new NextRequest('http://localhost/api/gst-profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-tenant-id': TENANT_ID, 'x-tenant-role': 'tenant_admin' },
      body: JSON.stringify(validProfile),
    }));
    expect(res.status).toBe(200);
    expect(mockFrom).toHaveBeenCalledWith('tenant_gst_profiles');
  });
});

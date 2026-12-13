// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineSales } from '@/components/sales/offline-sales';

const mockUseQuery = vi.hoisted(() => vi.fn());

vi.mock('@powersync/react', () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
  usePowerSyncOrNull: () => null,
}));

vi.mock('@/components/powersync/dashboard-screen-preloader', () => ({
  useOfflineScreenMode: () => true,
}));

describe('offline sales history', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockUseQuery
      .mockReturnValueOnce({
        data: [{
          id: 'local-invoice',
          tenant_id: 'tenant-a',
          invoice_date: '2026-11-10',
          invoice_time: '09:00',
          party_id: null,
          party_name: 'Local customer',
          payment_type: 'cash',
          payment_method: 'cash',
          amount_paid: 25,
          notes: null,
          items: '[]',
          estimated_total: 25,
          created_at: '2026-11-10T09:00:00.000Z',
          sync_status: 'pending',
          sync_error: null,
          server_invoice_id: null,
          server_invoice_number: null,
        }],
        isLoading: false,
        error: null,
      })
      .mockReturnValueOnce({
        data: [{
          id: 'synced-invoice',
          invoice_number: 14,
          invoice_date: '2026-11-09',
          created_at: '2026-11-09T10:00:00.000Z',
          party_name: 'Synced customer',
          total_amount: 80,
          amount_paid: 80,
          balance_due: 0,
          created_from_offline: 0,
          sync_status: 'synced',
          sync_error: null,
          is_local: 0,
        }, {
          id: 'synced-offline-invoice',
          invoice_number: 15,
          invoice_date: '2026-11-08',
          created_at: '2026-11-08T11:00:00.000Z',
          party_name: 'Offline-synced customer',
          total_amount: 80,
          amount_paid: 80,
          balance_due: 0,
          created_from_offline: 1,
          sync_status: 'synced',
          sync_error: null,
          is_local: 0,
        }],
        isLoading: false,
        error: null,
      });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  it('shows pending local invoices in sales history alongside synced invoices', async () => {
    await act(async () => root.render(<OfflineSales tenantId="tenant-a" />));

    expect(container.textContent).toContain('Pending Sync');
    expect(container.textContent).toContain('Offline invoice');
    expect(container.textContent).toContain('Local customer');
    expect(container.textContent).toContain('Synced customer');
    expect(container.textContent).toContain('Offline-synced customer');
    expect(container.textContent).toContain('Synced from offline');
    expect(container.textContent).toContain('9:00 AM');
    expect(container.textContent).toContain('3:30 PM');

    const [offlineSql, offlineParameters] = mockUseQuery.mock.calls[0];
    expect(offlineSql).toContain('FROM offline_invoice_receipts');
    expect(offlineSql).toContain('FROM offline_invoices i');
    expect(offlineSql).toContain('FROM local_offline_invoices i');
    expect(offlineSql).toContain('LEFT JOIN invoice_sync_status');
    expect(offlineSql).toContain("COALESCE(NULLIF(s.status, ''), 'pending')");
    expect(offlineSql).toContain('WHERE i.tenant_id = ?');
    expect(offlineParameters).toEqual(['tenant-a', 'tenant-a']);
  });
});

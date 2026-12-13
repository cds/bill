// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineSyncHub } from '@/components/powersync/offline-sync-hub';

const { mockUseQuery, mockDatabase } = vi.hoisted(() => ({
  mockUseQuery: vi.fn(),
  mockDatabase: {
    execute: vi.fn(),
    getOptional: vi.fn(),
  },
}));

vi.mock('@powersync/react', () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
  usePowerSync: () => mockDatabase,
}));

describe('offline sync hub sales queue', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockUseQuery.mockImplementation((sql: string) => {
      if (sql.includes("SELECT 'invoice' AS record_type")) {
        return {
          data: [{
            record_type: 'invoice',
            record_id: 'local-invoice',
            title: 'Local customer',
            status: 'pending',
            error: null,
            created_at: '2026-11-10T09:00:00.000Z',
            amount: 25,
            official_number: null,
            operation_id: 'local-invoice',
            local_queue: 1,
            detail_id: 'local-invoice',
            invoice_date: '2026-11-10',
            invoice_time: '09:00',
          }],
          isLoading: false,
          error: null,
        };
      }

      return { data: [], isLoading: false, error: null };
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

  it('includes local offline invoices in the pending sync group', async () => {
    await act(async () => root.render(<OfflineSyncHub tenantId="tenant-a" />));

    expect(container.textContent).toContain('Pending · 1');
    expect(container.textContent).toContain('Local customer');
    expect(container.textContent).toContain('Offline invoice');
    expect(container.textContent).toContain('9:00 AM');

    const [sql, parameters] = mockUseQuery.mock.calls[0];
    expect(sql).toContain('FROM offline_invoice_receipts');
    expect(sql).toContain('FROM offline_invoices i');
    expect(sql).toContain('FROM local_offline_invoices i');
    expect(sql).toContain('LEFT JOIN invoice_sync_status');
    expect(sql).toContain("COALESCE(NULLIF(s.status, ''), 'pending')");
    expect(sql).toContain('i.invoice_time');
    expect(parameters).toEqual(Array(9).fill('tenant-a'));
  });

  it('does not hide pending invoices if a stale archive marker exists', async () => {
    mockUseQuery.mockImplementation((sql: string) => {
      if (sql.includes("SELECT 'invoice' AS record_type")) {
        return {
          data: [{
            record_type: 'invoice',
            record_id: 'local-invoice',
            title: 'Local customer',
            status: 'pending',
            error: null,
            created_at: '2026-11-10T09:00:00.000Z',
            amount: 25,
            official_number: null,
            operation_id: 'local-invoice',
            local_queue: 1,
            detail_id: 'local-invoice',
            invoice_date: '2026-11-10',
            invoice_time: '09:00',
          }],
          isLoading: false,
          error: null,
        };
      }
      if (sql.includes('offline_record_archive')) {
        return {
          data: [{ record_type: 'invoice', record_id: 'local-invoice' }],
          isLoading: false,
          error: null,
        };
      }
      return { data: [], isLoading: false, error: null };
    });

    await act(async () => root.render(<OfflineSyncHub tenantId="tenant-a" />));

    expect(container.textContent).toContain('Pending · 1');
    expect(container.textContent).toContain('Local customer');
    expect(container.textContent).toContain('Pending sync');
  });
});

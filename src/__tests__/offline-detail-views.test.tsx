// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineInvoiceDetail } from '@/components/sales/offline-invoice-detail';
import { OfflinePartyDetail } from '@/components/parties/offline-party-detail';
import { OfflineItemDetail } from '@/components/items/offline-item-detail';

const mockUseQuery = vi.hoisted(() => vi.fn());

vi.mock('@powersync/react', () => ({
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
}));

describe('offline detail views', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
  });

  describe('OfflineInvoiceDetail', () => {
    it('renders synced invoice with line items, total, and balance status', async () => {
      mockUseQuery.mockImplementation((sql: string) => {
        if (sql.includes('FROM invoices')) {
          return {
            data: [{
              id: 'inv-1',
              invoice_number: 1042,
              invoice_date: '2026-11-10',
              party_name: 'Metro Retailers',
              payment_type: 'cash',
              payment_method: 'upi',
              subtotal: 1000,
              tax_amount: 180,
              discount_amount: 50,
              total_amount: 1130,
              amount_paid: 1130,
              balance_due: 0,
              notes: 'Hand delivered',
              created_at: '2026-11-10T10:00:00Z',
              deleted_at: null,
            }],
            isLoading: false,
            error: null,
          };
        }
        if (sql.includes('FROM invoice_items')) {
          return {
            data: [{
              id: 'item-row-1',
              item_name: 'Premium Basmati Rice',
              quantity: 2,
              unit: 'kg',
              rate: 500,
              tax_percent: 18,
              discount_percent: 5,
              amount: 1130,
              deleted_at: null,
            }],
            isLoading: false,
            error: null,
          };
        }
        return { data: [], isLoading: false, error: null };
      });

      await act(async () => {
        root.render(<OfflineInvoiceDetail tenantId="tenant-1" invoiceId="inv-1" />);
      });

      const merchantProfileQuery = mockUseQuery.mock.calls
        .map(([sql]) => sql)
        .find((sql): sql is string =>
          typeof sql === 'string' && sql.includes('FROM tenant_gst_profiles'));
      expect(merchantProfileQuery).toContain('pincode');
      expect(merchantProfileQuery).not.toContain('postal_code');
      expect(container.textContent).toContain('#1042');
      expect(container.textContent).toContain('Metro Retailers');
      expect(container.textContent).toContain('Premium Basmati Rice');
      expect(container.textContent).toContain('Paid');
      expect(container.textContent).toContain('Legacy / Non-GST');
      expect(container.textContent).toContain('Print');
      expect(container.textContent).toContain('PDF');
      expect(container.textContent).toContain('Share PDF');
      const receipt = container.querySelector('.invoice-receipt-page');
      const layoutSelect = container.querySelector<HTMLSelectElement>('select[aria-label="Receipt layout"]');
      expect(receipt?.getAttribute('data-receipt-layout')).toBe('a4');
      expect(layoutSelect).not.toBeNull();

      await act(async () => {
        layoutSelect!.value = '80mm';
        layoutSelect!.dispatchEvent(new Event('change', { bubbles: true }));
      });

      expect(receipt?.getAttribute('data-receipt-layout')).toBe('80mm');
    });

    it('renders GST tax invoice breakup with seller/buyer GSTIN, HSN summary, and CGST/SGST', async () => {
      mockUseQuery.mockImplementation((sql: string) => {
        if (sql.includes('FROM invoices')) {
          return {
            data: [{
              id: 'inv-gst-1',
              invoice_number: 2001,
              invoice_date: '2026-12-31',
              party_name: 'Shanti Traders',
              payment_type: 'cash',
              payment_method: 'upi',
              subtotal: 100,
              discount_amount: 10,
              taxable_amount: 90,
              cgst_amount: 8.1,
              sgst_amount: 8.1,
              igst_amount: 0,
              tax_amount: 16.2,
              total_amount: 106.2,
              amount_paid: 106.2,
              balance_due: 0,
              document_type: 'gst_tax_invoice',
              tax_calculation_version: 'gst_v1',
              seller_legal_name: 'Eatera Foods Pvt Ltd',
              seller_trade_name: 'Eatera Foods',
              seller_gstin: '27AAPFU0939F1ZV',
              seller_address: 'Pune - 411001, Maharashtra (27)',
              seller_state_code: '27',
              seller_state_name: 'Maharashtra',
              buyer_name: 'Shanti Traders',
              buyer_gstin: '27AAPFU0939F1ZV',
              buyer_registration_type: 'registered',
              buyer_state_code: '27',
              buyer_state_name: 'Maharashtra',
              place_of_supply_state_code: '27',
              place_of_supply_state_name: 'Maharashtra',
              supply_type: 'intrastate',
              notes: null,
              created_at: '2026-12-31T10:00:00Z',
              deleted_at: null,
            }],
            isLoading: false,
            error: null,
          };
        }
        if (sql.includes('FROM invoice_items')) {
          return {
            data: [{
              id: 'line-gst-1',
              item_name: 'Snack Pack',
              hsn_code: '2106',
              quantity: 1,
              unit: 'Pcs',
              rate: 100,
              discount_percent: 10,
              discount_amount: 10,
              taxable_value: 90,
              tax_percent: 18,
              cgst_rate: 9,
              cgst_amount: 8.1,
              sgst_rate: 9,
              sgst_amount: 8.1,
              igst_rate: 0,
              igst_amount: 0,
              tax_amount: 16.2,
              amount: 106.2,
              deleted_at: null,
            }],
            isLoading: false,
            error: null,
          };
        }
        return { data: [], isLoading: false, error: null };
      });

      await act(async () => {
        root.render(<OfflineInvoiceDetail tenantId="tenant-1" invoiceId="inv-gst-1" />);
      });

      expect(container.textContent).toContain('TAX INVOICE');
      expect(container.textContent).toContain('27AAPFU0939F1ZV');
      expect(container.textContent).toContain('HSN/SAC Tax Summary');
      expect(container.textContent).toContain('2106');
      expect(container.textContent).toContain('CGST');
      expect(container.textContent).toContain('SGST');
      expect(container.textContent).toContain('₹106.20');
    });

    it('renders a pending offline sale with its entered date and time', async () => {
      mockUseQuery.mockImplementation((sql: string) => {
        if (sql.includes('FROM invoices')) {
          return { data: [], isLoading: false, error: null };
        }
        if (sql.includes('FROM invoice_items')) {
          return { data: [], isLoading: false, error: null };
        }
        return {
          data: [{
            id: 'local-invoice',
            invoice_date: '2026-11-10',
            invoice_time: '14:35',
            party_name: 'Offline customer',
            payment_type: 'cash',
            payment_method: 'cash',
            amount_paid: 150,
            notes: null,
            items: JSON.stringify([{
              item_id: 'item-1',
              item_name: 'Offline item',
              quantity: 1,
              unit: 'Pcs',
              rate: 150,
              tax_percent: 0,
              discount_percent: 0,
            }]),
            estimated_total: 150,
            created_at: '2026-11-10T09:05:00.000Z',
            sync_status: 'pending',
            sync_error: null,
            server_invoice_number: null,
            server_invoice_id: null,
          }],
          isLoading: false,
          error: null,
        };
      });

      await act(async () => {
        root.render(<OfflineInvoiceDetail tenantId="tenant-1" invoiceId="local-invoice" />);
      });

      expect(container.textContent).toContain('Offline customer');
      expect(container.textContent).toContain('2:35 PM');
      expect(container.textContent).toContain('Offline invoice');
      expect(container.textContent).toContain('Pending Sync');
      expect(container.querySelector('.invoice-receipt-page')?.getAttribute('data-receipt-layout')).toBe('a4');
      const localQuery = mockUseQuery.mock.calls.find(([sql]) =>
        String(sql).includes('FROM local_offline_invoices i'),
      );
      expect(localQuery?.[0]).toContain('FROM offline_invoice_receipts');
      expect(localQuery?.[0]).toContain('FROM offline_invoices i');
      expect(localQuery?.[1]).toEqual(['tenant-1', 'tenant-1', 'local-invoice', 'local-invoice']);
    });

    it('shows local query errors instead of reporting an invoice as missing', async () => {
      mockUseQuery.mockImplementation((sql: string) => ({
        data: [],
        isLoading: false,
        error: sql.includes('FROM offline_invoices')
          ? new Error('Local invoice storage unavailable')
          : null,
      }));

      await act(async () => {
        root.render(<OfflineInvoiceDetail tenantId="tenant-1" invoiceId="local-invoice" />);
      });

      expect(container.textContent).toContain('Could not load invoice');
      expect(container.textContent).toContain('Local invoice storage unavailable');
      expect(container.textContent).not.toContain('Invoice not found');
    });
  });

  describe('OfflinePartyDetail', () => {
    it('renders party contact info, balance, and sales ledger', async () => {
      mockUseQuery.mockImplementation((sql: string) => {
        if (sql.includes('FROM parties')) {
          return {
            data: [{
              id: 'party-1',
              name: 'John Doe',
              billing_name: 'JD Enterprises',
              phone: '9876543210',
              address: '123 Market St, Pune',
              type: 'customer',
              balance: 4500,
            }],
            isLoading: false,
            error: null,
          };
        }
        if (sql.includes('FROM invoices')) {
          return {
            data: [{
              id: 'inv-1',
              invoice_number: 101,
              invoice_date: '2026-11-09',
              payment_type: 'credit',
              total_amount: 4500,
              amount_paid: 0,
              balance_due: 4500,
            }],
            isLoading: false,
            error: null,
          };
        }
        return { data: [], isLoading: false, error: null };
      });

      await act(async () => {
        root.render(<OfflinePartyDetail tenantId="tenant-1" partyId="party-1" />);
      });

      expect(container.textContent).toContain('JD Enterprises');
      expect(container.textContent).toContain('9876543210');
      expect(container.textContent).toContain('123 Market St, Pune');
      expect(container.textContent).toContain('Invoice #101');
    });
  });

  describe('OfflineItemDetail', () => {
    it('renders product pricing, gross margin %, and current stock', async () => {
      mockUseQuery.mockImplementation((sql: string) => {
        if (sql.includes('FROM items')) {
          return {
            data: [{
              id: 'item-1',
              name: 'Organic Milk',
              unit: 'Ltr',
              sale_price: 70,
              purchase_price: 50,
              opening_stock: 20,
              current_stock: 4,
              low_stock_threshold: 5,
              hsn_code: '0401',
              created_at: '2026-11-01T00:00:00Z',
            }],
            isLoading: false,
            error: null,
          };
        }
        return { data: [], isLoading: false, error: null };
      });

      await act(async () => {
        root.render(<OfflineItemDetail tenantId="tenant-1" itemId="item-1" />);
      });

      expect(container.textContent).toContain('Organic Milk');
      expect(container.textContent).toContain('HSN: 0401');
      expect(container.textContent).toContain('Low Stock');
      expect(container.textContent).toContain('40.0% margin');
    });
  });
});

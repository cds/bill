import 'client-only';

import type { CommonPowerSyncDatabase } from '@powersync/web';
import type { GstDetailsInput, GstDocumentType } from '@/lib/gst';

export type NewOfflineInvoiceItem = {
  item_id: string | null;
  item_name: string;
  hsn_code?: string | null;
  quantity: number;
  unit: string;
  rate: number;
  tax_percent: number;
  discount_percent: number;
};

export type OfflineInvoiceTaxSummary = {
  subtotal: number;
  discount_amount: number;
  taxable_amount: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  tax_amount: number;
  total_amount: number;
  supply_type: 'intrastate' | 'interstate' | null;
};

export type NewOfflineInvoice = {
  invoice_date: string;
  invoice_time?: string | null;
  party_id: string | null;
  party_name: string;
  payment_type: 'cash' | 'credit';
  payment_method: 'cash' | 'upi' | 'bank';
  amount_paid: number;
  notes: string | null;
  items: NewOfflineInvoiceItem[];
  estimated_total: number;
  document_type?: GstDocumentType | null;
  gst_details?: GstDetailsInput | null;
  tax_summary?: OfflineInvoiceTaxSummary | null;
};

export type OfflineInvoiceStatus = 'pending' | 'synced' | 'rejected';

export type OfflineInvoiceRow = Omit<NewOfflineInvoice, 'items' | 'gst_details' | 'tax_summary'> & {
  id: string;
  tenant_id: string;
  items: NewOfflineInvoiceItem[] | string;
  gst_details?: GstDetailsInput | string | null;
  tax_summary?: OfflineInvoiceTaxSummary | string | null;
  created_at: string;
};

export type OfflineInvoiceStatusRow = {
  id: string;
  tenant_id: string;
  status: OfflineInvoiceStatus;
  error: string | null;
  server_invoice_id: string | null;
  server_invoice_number: number | null;
  updated_at: string;
};

export const OFFLINE_INVOICE_SOURCE_CTE = `
  WITH local_offline_invoices AS (
    SELECT * FROM offline_invoice_receipts WHERE tenant_id = ?
    UNION ALL
    SELECT i.* FROM offline_invoices i
    WHERE i.tenant_id = ?
      AND NOT EXISTS (
        SELECT 1 FROM offline_invoice_receipts r
        WHERE r.id = i.id AND r.tenant_id = i.tenant_id
      )
  )
`;

export async function saveInvoiceLocally(
  database: CommonPowerSyncDatabase,
  tenantId: string,
  invoice: NewOfflineInvoice,
) {
  if (!tenantId.trim()) {
    throw new Error('A tenant ID is required to save an offline invoice.');
  }
  if (!globalThis.crypto?.randomUUID) {
    throw new Error('This browser does not support secure UUID generation for offline invoices.');
  }

  const id = globalThis.crypto.randomUUID();
  const now = new Date().toISOString();
  const documentType = invoice.document_type ?? invoice.gst_details?.document_type ?? 'legacy';
  const serializedGstDetails = invoice.gst_details ? JSON.stringify(invoice.gst_details) : null;
  const serializedTaxSummary = invoice.tax_summary ? JSON.stringify(invoice.tax_summary) : null;
  await database.writeTransaction(async (transaction) => {
    await transaction.execute(
      `INSERT INTO offline_invoices
        (id, tenant_id, invoice_date, invoice_time, party_id, party_name, payment_type, payment_method,
         amount_paid, notes, items, estimated_total, document_type, gst_details, tax_summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        tenantId,
        invoice.invoice_date,
        invoice.invoice_time ?? now.slice(11, 16),
        invoice.party_id,
        invoice.party_name,
        invoice.payment_type,
        invoice.payment_method,
        invoice.amount_paid,
        invoice.notes,
        JSON.stringify(invoice.items),
        invoice.estimated_total,
        documentType,
        serializedGstDetails,
        serializedTaxSummary,
        now,
      ],
    );
    await transaction.execute(
      `INSERT INTO offline_invoice_receipts
        (id, tenant_id, invoice_date, invoice_time, party_id, party_name, payment_type, payment_method,
         amount_paid, notes, items, estimated_total, document_type, gst_details, tax_summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        tenantId,
        invoice.invoice_date,
        invoice.invoice_time ?? now.slice(11, 16),
        invoice.party_id,
        invoice.party_name,
        invoice.payment_type,
        invoice.payment_method,
        invoice.amount_paid,
        invoice.notes,
        JSON.stringify(invoice.items),
        invoice.estimated_total,
        documentType,
        serializedGstDetails,
        serializedTaxSummary,
        now,
      ],
    );
    await transaction.execute(
      `INSERT INTO invoice_sync_status
        (id, tenant_id, status, error, server_invoice_id, server_invoice_number, updated_at)
       VALUES (?, ?, 'pending', NULL, NULL, NULL, ?)`,
      [id, tenantId, now],
    );
  });

  return id;
}

export async function setInvoiceSyncStatus(
  database: CommonPowerSyncDatabase,
  invoiceId: string,
  tenantId: string | null,
  status: OfflineInvoiceStatus,
  error: string | null,
  serverInvoiceId: string | null = null,
  serverInvoiceNumber: number | null = null,
) {
  const query = `UPDATE invoice_sync_status
                 SET status = ?, error = ?, server_invoice_id = ?, server_invoice_number = ?, updated_at = ?
                 WHERE id = ?`;
  const args = [
    status,
    error,
    serverInvoiceId,
    serverInvoiceNumber,
    new Date().toISOString(),
    invoiceId,
  ];
  if (tenantId) {
    await database.execute(`${query} AND tenant_id = ?`, [...args, tenantId]);
    return;
  }
  await database.execute(query, args);
}

export async function retryOfflineInvoice(
  database: CommonPowerSyncDatabase,
  invoice: OfflineInvoiceRow,
) {
  let items: NewOfflineInvoiceItem[];
  try {
    items = typeof invoice.items === 'string'
      ? JSON.parse(invoice.items) as NewOfflineInvoiceItem[]
      : invoice.items;
  } catch {
    await setInvoiceSyncStatus(
      database,
      invoice.id,
      invoice.tenant_id,
      'rejected',
      'The saved invoice lines could not be read. Create a corrected new invoice.',
    );
    return 'rejected' as const;
  }

  let gstDetails: GstDetailsInput | null = null;
  if (invoice.gst_details) {
    try {
      gstDetails = typeof invoice.gst_details === 'string'
        ? JSON.parse(invoice.gst_details) as GstDetailsInput
        : invoice.gst_details;
    } catch {
      await setInvoiceSyncStatus(
        database,
        invoice.id,
        invoice.tenant_id,
        'rejected',
        'The saved GST snapshot could not be read. Create a corrected new invoice.',
      );
      return 'rejected' as const;
    }
  }

  const response = await fetch('/api/offline/invoices', {
    method: 'POST',
    credentials: 'same-origin',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: invoice.id,
      operation_id: invoice.id,
      source: 'offline',
      tenant_id: invoice.tenant_id,
      invoice_date: invoice.invoice_date,
      party_id: invoice.party_id,
      party_name: invoice.party_name,
      payment_type: invoice.payment_type,
      payment_method: invoice.payment_method,
      amount_paid: invoice.amount_paid,
      notes: invoice.notes,
      items,
      ...(gstDetails ? { gst_details: gstDetails } : {}),
    }),
  });

  if (
    response.status === 0 ||
    (response.status >= 300 && response.status < 400) ||
    response.status >= 500 ||
    response.status === 408 ||
    response.status === 429
  ) {
    throw new Error(`Temporary invoice sync failure (${response.status}); try again when online.`);
  }

  const responseBody = await response.json().catch(() => null) as {
    error?: unknown;
    id?: unknown;
    invoice_number?: unknown;
  } | null;
  if (!response.ok) {
    const message = typeof responseBody?.error === 'string'
      ? responseBody.error
      : `Invoice rejected by server (${response.status}).`;
    await setInvoiceSyncStatus(database, invoice.id, invoice.tenant_id, 'rejected', message);
    return 'rejected' as const;
  }

  if (
    typeof responseBody?.id !== 'string' ||
    typeof responseBody.invoice_number !== 'number' ||
    !Number.isInteger(responseBody.invoice_number)
  ) {
    throw new Error('The server response did not contain an official invoice number; the upload can be retried safely.');
  }

  await setInvoiceSyncStatus(
    database,
    invoice.id,
    invoice.tenant_id,
    'synced',
    null,
    responseBody.id,
    responseBody.invoice_number,
  );
  return 'synced' as const;
}

'use client';

import { useQuery, usePowerSync } from '@powersync/react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SyncBadge } from '@/components/powersync/sync-badge';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import {
  OFFLINE_INVOICE_SOURCE_CTE,
  retryOfflineInvoice,
  type OfflineInvoiceRow,
} from '@/lib/powersync/invoice-writes';
import { setExpenseSyncStatus } from '@/lib/powersync/expense-writes';
import { setItemSyncStatus } from '@/lib/powersync/item-writes';
import { setPartySyncStatus } from '@/lib/powersync/party-writes';

type OfflineSyncEntry = {
  record_type: 'invoice' | 'expense' | 'item' | 'party';
  record_id: string;
  title: string;
  status: 'pending' | 'synced' | 'rejected';
  error: string | null;
  created_at: string;
  amount: number | null;
  official_number: number | null;
  operation_id: string;
  local_queue: number;
  detail_id: string | null;
  invoice_date: string | null;
  invoice_time: string | null;
};

type InvoiceMismatchRow = {
  record_id: string;
  local_total: number;
  invoice_date: string;
  party_name: string;
  total_amount: number;
  document_type?: string | null;
  place_of_supply_state_code?: string | null;
  offline_payload_snapshot: string | Record<string, unknown> | null;
  item_name: string | null;
  hsn_code?: string | null;
  unit: string | null;
  quantity: number | null;
  rate: number | null;
  tax_percent: number | null;
  discount_percent: number | null;
};

const ENTRY_QUERY = `
  ${OFFLINE_INVOICE_SOURCE_CTE}
  SELECT 'invoice' AS record_type, i.id AS record_id, i.party_name AS title,
         COALESCE(NULLIF(s.status, ''), 'pending') AS status, s.error AS error, i.created_at AS created_at,
         i.estimated_total AS amount, s.server_invoice_number AS official_number,
         i.id AS operation_id, 1 AS local_queue, COALESCE(s.server_invoice_id, i.id) AS detail_id,
         i.invoice_date, i.invoice_time
  FROM local_offline_invoices i
  LEFT JOIN invoice_sync_status s ON s.id = i.id AND s.tenant_id = i.tenant_id
  WHERE i.tenant_id = ?
  UNION ALL
  SELECT 'invoice', COALESCE(i.offline_operation_id, i.id), i.party_name, 'synced', NULL, i.created_at,
         i.total_amount, i.invoice_number, COALESCE(i.offline_operation_id, i.id), 0, i.id,
         i.invoice_date, NULL
  FROM invoices i
  WHERE i.tenant_id = ? AND i.created_from_offline = 1
  UNION ALL
  SELECT 'expense', s.id, COALESCE(s.category, e.category), s.status, s.error,
         COALESCE(s.created_at, e.created_at), COALESCE(s.amount, e.amount),
         NULL, s.id, 1, NULL, NULL, NULL
  FROM expense_sync_status s LEFT JOIN expenses e ON e.id = s.id
  WHERE s.tenant_id = ? AND COALESCE(s.category, e.category) IS NOT NULL
  UNION ALL
  SELECT 'expense', e.id, e.category, 'synced', NULL, e.created_at, e.amount,
         NULL, COALESCE(e.offline_operation_id, e.id), 0, NULL, NULL, NULL
  FROM expenses e
  WHERE e.tenant_id = ? AND e.created_from_offline = 1
  UNION ALL
  SELECT 'item', i.id, i.name, s.status, s.error, i.created_at, i.sale_price,
         NULL, i.id, 1, NULL, NULL, NULL
  FROM offline_items i JOIN item_sync_status s ON s.id = i.id
  WHERE i.tenant_id = ?
  UNION ALL
  SELECT 'item', i.id, i.name, 'synced', NULL, i.created_at, i.sale_price,
         NULL, COALESCE(i.offline_operation_id, i.id), 0, NULL, NULL, NULL
  FROM items i
  WHERE i.tenant_id = ? AND i.created_from_offline = 1
  UNION ALL
  SELECT 'party', p.id, COALESCE(p.billing_name, p.name), s.status, s.error,
         p.created_at, NULL, NULL, p.id, 1, NULL, NULL, NULL
  FROM offline_parties p JOIN party_sync_status s ON s.id = p.id
  WHERE p.tenant_id = ?
  UNION ALL
  SELECT 'party', p.id, COALESCE(p.billing_name, p.name), 'synced', NULL,
         p.created_at, NULL, NULL, COALESCE(p.offline_operation_id, p.id), 0, NULL, NULL, NULL
  FROM parties p
  WHERE p.tenant_id = ? AND p.created_from_offline = 1
`;

const INVOICE_MISMATCH_QUERY = `
  SELECT o.id AS record_id, o.estimated_total AS local_total,
         i.invoice_date, i.party_name, i.total_amount,
         i.document_type, i.place_of_supply_state_code,
         i.offline_payload_snapshot, ii.item_name, ii.hsn_code, ii.unit, ii.quantity, ii.rate,
         ii.tax_percent, ii.discount_percent
  FROM offline_invoices o
  JOIN invoice_sync_status s ON s.id = o.id
  JOIN invoices i ON i.id = s.server_invoice_id AND i.tenant_id = o.tenant_id
  LEFT JOIN invoice_items ii
    ON ii.invoice_id = i.id AND ii.tenant_id = i.tenant_id AND ii.deleted_at IS NULL
  WHERE o.tenant_id = ?
  ORDER BY o.id, ii.created_at
`;

const LABEL: Record<OfflineSyncEntry['record_type'], string> = {
  invoice: 'Offline invoice',
  expense: 'Expense',
  item: 'Item',
  party: 'Party',
};

export function OfflineSyncHub({ tenantId }: { tenantId: string }) {
  const database = usePowerSync();
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const query = useQuery<OfflineSyncEntry>(
    ENTRY_QUERY,
    [tenantId, tenantId, ...Array(7).fill(tenantId)],
  );
  const archived = useQuery<{ record_type: string; record_id: string }>(
    'SELECT record_type, record_id FROM offline_record_archive WHERE tenant_id = ?',
    [tenantId],
  );
  const invoiceRows = useQuery<InvoiceMismatchRow>(INVOICE_MISMATCH_QUERY, [tenantId]);
  const invoiceMismatches = useMemo(() => {
    const grouped = new Map<string, InvoiceMismatchRow[]>();
    for (const row of invoiceRows.data) {
      const rows = grouped.get(row.record_id) ?? [];
      rows.push(row);
      grouped.set(row.record_id, rows);
    }

    const mismatches = new Map<string, string[]>();
    for (const [recordId, rows] of grouped) {
      const first = rows[0];
      let payload: Record<string, unknown> = {};
      try {
        payload = typeof first.offline_payload_snapshot === 'string'
          ? JSON.parse(first.offline_payload_snapshot) as Record<string, unknown>
          : first.offline_payload_snapshot ?? {};
      } catch {
        mismatches.set(recordId, ['Offline snapshot could not be read']);
        continue;
      }

      const fields: string[] = [];
      if (payload.party_name !== first.party_name) fields.push('Customer name differs');
      if (payload.invoice_date !== first.invoice_date) fields.push('Invoice date differs');
      if (Math.abs(first.local_total - first.total_amount) > 0.01) fields.push('Invoice total differs');
      const payloadGst = payload.gst_details && typeof payload.gst_details === 'object'
        ? payload.gst_details as Record<string, unknown>
        : null;
      if (payloadGst?.document_type && first.document_type && payloadGst.document_type !== first.document_type) {
        fields.push('Document type differs');
      }
      if (
        payloadGst?.document_type === 'gst_tax_invoice' &&
        payloadGst.place_of_supply_state_code &&
        first.place_of_supply_state_code &&
        payloadGst.place_of_supply_state_code !== first.place_of_supply_state_code
      ) {
        fields.push('Place of supply differs');
      }
      const expected = payload.items;
      const actual = rows.filter((row) => row.item_name !== null);
      if (!Array.isArray(expected)) {
        fields.push('Offline invoice lines are missing');
      } else {
        if (expected.length !== actual.length) {
          fields.push(`Line count differs (${expected.length} offline / ${actual.length} synced)`);
        }
        for (let index = 0; index < Math.min(expected.length, actual.length); index += 1) {
          const line = expected[index];
          const synced = actual[index];
          if (!line || typeof line !== 'object') {
            fields.push(`Offline line ${index + 1} could not be read`);
            continue;
          }
          const offline = line as Record<string, unknown>;
          if (
            offline.item_name !== synced.item_name ||
            offline.unit !== synced.unit ||
            Number(offline.quantity) !== synced.quantity ||
            Number(offline.rate) !== synced.rate ||
            Number(offline.tax_percent ?? 0) !== synced.tax_percent ||
            Number(offline.discount_percent ?? 0) !== synced.discount_percent
          ) {
            fields.push(`Invoice line ${index + 1} differs`);
          }
        }
      }
      if (fields.length > 0) mismatches.set(recordId, fields);
    }
    return mismatches;
  }, [invoiceRows.data]);
  const invoiceReviewKeys = useMemo(
    () => new Set(invoiceRows.data.map((row) => row.record_id)),
    [invoiceRows.data],
  );
  const archiveKeys = useMemo(
    () => new Set(archived.data.map((entry) => `${entry.record_type}:${entry.record_id}`)),
    [archived.data],
  );
  const entries = useMemo(() => {
    const byId = new Map<string, OfflineSyncEntry>();
    for (const entry of query.data) {
      const key = `${entry.record_type}:${entry.record_id}`;
      if (archiveKeys.has(key) && entry.status !== 'pending') continue;
      const existing = byId.get(key);
      if (!existing || entry.local_queue === 1) byId.set(key, entry);
    }
    return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [archiveKeys, query.data]);

  const counts = {
    pending: entries.filter((entry) => entry.status === 'pending').length,
    synced: entries.filter((entry) => entry.status === 'synced').length,
    rejected: entries.filter((entry) => entry.status === 'rejected').length,
  };

  async function archive(entry: OfflineSyncEntry) {
    if (
      entry.local_queue !== 1 ||
      entry.status === 'pending' ||
      (entry.record_type === 'invoice' && (
        invoiceRows.isLoading ||
        Boolean(invoiceRows.error) ||
        !invoiceReviewKeys.has(entry.record_id) ||
        invoiceMismatches.has(entry.record_id)
      ))
    ) return;
    setArchiveError(null);
    try {
      await database.execute(
        `INSERT OR REPLACE INTO offline_record_archive
         (id, tenant_id, record_type, record_id, archived_at)
         VALUES (?, ?, ?, ?, ?)`,
        [`${entry.record_type}:${entry.record_id}`, tenantId, entry.record_type, entry.record_id, new Date().toISOString()],
      );
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : 'Could not clear this entry from the device.');
    }
  }

  async function retry(entry: OfflineSyncEntry) {
    if (entry.local_queue !== 1 || entry.status !== 'rejected' || retryingId) return;
    setRetryError(null);
    setRetryingId(entry.record_id);
    try {
      if (entry.record_type === 'invoice') {
        const invoice = await database.getOptional<OfflineInvoiceRow>(
          'SELECT * FROM offline_invoices WHERE id = ? AND tenant_id = ?',
          [entry.record_id, tenantId],
        );
        if (!invoice) throw new Error('The saved offline invoice is no longer available on this device.');
        await retryOfflineInvoice(database, invoice);
        return;
      }

      const table = entry.record_type === 'expense'
        ? 'expenses'
        : entry.record_type === 'item'
          ? 'items'
          : 'parties';
      const row = await database.getOptional<Record<string, unknown> & {
        id: string;
        tenant_id: string;
        offline_payload_snapshot: string | Record<string, unknown> | null;
      }>(
        `SELECT * FROM ${table} WHERE id = ? AND tenant_id = ?`,
        [entry.record_id, tenantId],
      );
      if (!row) throw new Error(`The saved offline ${entry.record_type} is no longer available on this device.`);
      const snapshot = typeof row.offline_payload_snapshot === 'string'
        ? JSON.parse(row.offline_payload_snapshot) as Record<string, unknown>
        : row.offline_payload_snapshot;
      if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
        throw new Error('The saved offline payload could not be read.');
      }
      const recordDetails = entry.record_type === 'item'
        ? {
          name: row.name,
          unit: row.unit,
          sale_price: row.sale_price,
          purchase_price: row.purchase_price,
          opening_stock: row.opening_stock,
          low_stock_threshold: row.low_stock_threshold,
          hsn_code: row.hsn_code,
        }
        : entry.record_type === 'party'
          ? {
            name: row.name,
            billing_name: row.billing_name,
            phone: row.phone,
            address: row.address,
            type: row.type,
          }
          : {};
      const response = await fetch(`/api/offline/${entry.record_type === 'party' ? 'parties' : `${entry.record_type}s`}`, {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...snapshot,
          ...recordDetails,
          id: row.id,
          operation_id: row.id,
          source: 'offline',
          tenant_id: row.tenant_id,
        }),
      });
      const result = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) {
        throw new Error(typeof result?.error === 'string' ? result.error : `Retry failed (${response.status}).`);
      }
      if (entry.record_type === 'expense') {
        await setExpenseSyncStatus(database, row.id, tenantId, 'synced', null);
      } else if (entry.record_type === 'item') {
        await setItemSyncStatus(database, row.id, tenantId, 'synced', null, row.id);
      } else {
        await setPartySyncStatus(database, row.id, tenantId, 'synced', null, row.id);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not retry this offline record.';
      if (entry.record_type !== 'invoice') {
        try {
          if (entry.record_type === 'expense') {
            await setExpenseSyncStatus(database, entry.record_id, tenantId, 'rejected', message);
          } else if (entry.record_type === 'item') {
            await setItemSyncStatus(database, entry.record_id, tenantId, 'rejected', message);
          } else {
            await setPartySyncStatus(database, entry.record_id, tenantId, 'rejected', message);
          }
        } catch (statusError) {
          setRetryError(`${message} Could not save the retry status: ${
            statusError instanceof Error ? statusError.message : String(statusError)
          }`);
          return;
        }
      }
      setRetryError(message);
    } finally {
      setRetryingId(null);
    }
  }

  return (
    <section className="mx-auto w-full max-w-6xl space-y-5 px-4 py-4 sm:px-6 sm:py-6">
      <header>
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Offline sync verification</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Pending entries are private to this signed-in account on this device. Synced offline-origin records are shared through tenant history.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <span className="rounded-md border px-3 py-1">Pending: {counts.pending}</span>
          <span className="rounded-md border px-3 py-1">Synced from offline: {counts.synced}</span>
          <span className="rounded-md border px-3 py-1">Rejected: {counts.rejected}</span>
        </div>
      </header>

      {query.error || archived.error || invoiceRows.error ? (
        <p role="alert" className="text-sm text-destructive">
          Could not load offline sync records: {query.error?.message ?? archived.error?.message ?? invoiceRows.error?.message}
        </p>
      ) : null}
      {archiveError ? <p role="alert" className="text-sm text-destructive">{archiveError}</p> : null}
      {retryError ? <p role="alert" className="text-sm text-destructive">{retryError}</p> : null}
      {query.isLoading || archived.isLoading || invoiceRows.isLoading ? <p role="status">Loading sync records…</p> : null}

      {(['pending', 'rejected', 'synced'] as const).map((status) => {
        const group = entries.filter((entry) => entry.status === status);
        const heading = status === 'synced' ? 'Synced from offline' : status[0].toUpperCase() + status.slice(1);
        return (
          <Card key={status}>
            <CardHeader>
              <CardTitle>{heading} · {group.length}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {group.length === 0 ? (
                <p className="text-sm text-muted-foreground">No {heading.toLowerCase()} entries.</p>
              ) : group.map((entry) => (
                <article key={`${entry.record_type}:${entry.record_id}`} className="flex flex-wrap items-start justify-between gap-3 rounded-md border p-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {entry.record_type === 'invoice' && entry.detail_id ? (
                        <Link href={`/sales/${entry.detail_id}`} className="font-medium underline">
                          {LABEL[entry.record_type]} · {entry.title}
                        </Link>
                      ) : (
                        <span className="font-medium">{LABEL[entry.record_type]} · {entry.title}</span>
                      )}
                      <SyncBadge
                        status={entry.status}
                        label={entry.status === 'synced' ? 'Synced from offline' : entry.status === 'pending' ? 'Pending sync' : 'Rejected'}
                      />
                      {entry.official_number !== null ? <span className="text-xs">Invoice #{entry.official_number}</span> : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(
                        entry.invoice_time ? entry.invoice_date ?? entry.created_at : entry.created_at,
                        entry.invoice_time,
                      )} · Local ref {entry.operation_id.slice(0, 8)}
                      {entry.amount !== null ? ` · ${formatCurrency(entry.amount)}` : ''}
                    </p>
                    {entry.error ? <p role="alert" className="text-sm text-destructive">{entry.error}</p> : null}
                    {entry.record_type === 'invoice' && invoiceMismatches.has(entry.record_id) ? (
                      <div className="text-sm text-amber-800 dark:text-amber-300" role="alert">
                        <p className="font-medium">Mismatch review required</p>
                        <ul className="list-disc pl-5">
                          {invoiceMismatches.get(entry.record_id)?.map((field) => <li key={field}>{field}</li>)}
                        </ul>
                      </div>
                    ) : null}
                    {entry.record_type === 'invoice' &&
                      entry.status === 'synced' &&
                      !invoiceReviewKeys.has(entry.record_id) ? (
                        <p className="text-sm text-muted-foreground" role="status">
                        Invoice review is not available on this device yet; clearing is blocked until review is possible.
                        </p>
                      ) : null}
                  </div>
                  {entry.local_queue === 1 ? (
                    <div className="flex items-center gap-3">
                      {entry.status === 'rejected' ? (
                        <button
                          type="button"
                          className="text-xs font-medium text-primary underline disabled:opacity-50"
                          onClick={() => void retry(entry)}
                          disabled={retryingId !== null}
                        >
                          {retryingId === entry.record_id ? 'Retrying…' : 'Retry sync'}
                        </button>
                      ) : null}
                      {entry.status !== 'pending' ? (
                        <button
                          type="button"
                          className="text-xs text-muted-foreground underline disabled:cursor-not-allowed disabled:opacity-50"
                          onClick={() => void archive(entry)}
                          disabled={entry.record_type === 'invoice' && (
                            invoiceRows.isLoading ||
                            Boolean(invoiceRows.error) ||
                            !invoiceReviewKeys.has(entry.record_id) ||
                            invoiceMismatches.has(entry.record_id)
                          )}
                          title={entry.record_type === 'invoice' && (
                            invoiceRows.isLoading ||
                            Boolean(invoiceRows.error) ||
                            !invoiceReviewKeys.has(entry.record_id) ||
                            invoiceMismatches.has(entry.record_id)
                          )
                            ? 'Complete invoice mismatch review before clearing this entry.'
                            : undefined}
                        >
                          {entry.record_type === 'invoice' && (
                            invoiceRows.isLoading ||
                            Boolean(invoiceRows.error) ||
                            !invoiceReviewKeys.has(entry.record_id) ||
                            invoiceMismatches.has(entry.record_id)
                          )
                            ? 'Review required'
                            : 'Clear from this device'}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              ))}
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}

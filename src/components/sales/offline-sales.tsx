'use client';

import Link from 'next/link';
import { useState } from 'react';
import { usePowerSyncOrNull, useQuery } from '@powersync/react';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { FileText, Plus } from 'lucide-react';
import { SyncBadge } from '@/components/powersync/sync-badge';
import { useOfflineScreenMode } from '@/components/powersync/dashboard-screen-preloader';
import {
  retryOfflineInvoice,
  OFFLINE_INVOICE_SOURCE_CTE,
  type OfflineInvoiceRow,
  type OfflineInvoiceStatus,
} from '@/lib/powersync/invoice-writes';

type SalesHistoryInvoice = {
  id: string;
  invoice_date: string;
  invoice_time?: string | null;
  created_at: string;
  party_name: string;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  invoice_number: number | null;
  document_type?: string | null;
  created_from_offline: boolean | number | null;
  sync_status: OfflineInvoiceStatus | 'synced';
  sync_error: string | null;
  is_local: boolean;
  server_invoice_id: string | null;
};

type OfflineSalesQueueRow = OfflineInvoiceRow & {
  sync_status: OfflineInvoiceStatus;
  sync_error: string | null;
  server_invoice_id: string | null;
  server_invoice_number: number | null;
};

export function OfflineSales({
  tenantId,
  onSelectInvoice,
  onNewSale,
}: {
  tenantId: string;
  onSelectInvoice?: (invoiceId: string) => void;
  onNewSale?: () => void;
}) {
  const isOfflineMode = useOfflineScreenMode();
  const database = usePowerSyncOrNull();
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const offlineInvoices = useQuery<OfflineSalesQueueRow>(
    `${OFFLINE_INVOICE_SOURCE_CTE}
     SELECT i.id, i.tenant_id, i.invoice_date, i.invoice_time, i.party_id, i.party_name,
            i.payment_type, i.payment_method, i.amount_paid, i.notes, i.items,
            i.estimated_total, i.document_type, i.gst_details, i.tax_summary, i.created_at,
            COALESCE(NULLIF(s.status, ''), 'pending') AS sync_status, s.error AS sync_error,
            s.server_invoice_id, s.server_invoice_number
     FROM local_offline_invoices i
     LEFT JOIN invoice_sync_status s ON s.id = i.id AND s.tenant_id = i.tenant_id
     WHERE i.tenant_id = ?
     ORDER BY i.invoice_date DESC, i.created_at DESC`,
    [tenantId, tenantId],
  );
  const invoices = useQuery<SalesHistoryInvoice>(
    `SELECT id, invoice_number, invoice_date, created_at, party_name, payment_type,
            total_amount, amount_paid, balance_due, document_type, created_from_offline,
            'synced' AS sync_status, NULL AS sync_error, 0 AS is_local,
            NULL AS server_invoice_id
     FROM invoices
     WHERE tenant_id = ? AND deleted_at IS NULL
     ORDER BY invoice_date DESC, invoice_number DESC
     LIMIT 100`,
    [tenantId],
    {
      streams: [{
        name: 'tenant_data',
        parameters: { tenant_id: tenantId },
      }],
    },
  );
  const localRows: SalesHistoryInvoice[] = offlineInvoices.data.map((invoice) => ({
    id: invoice.id,
    invoice_number: invoice.server_invoice_number,
    invoice_date: invoice.invoice_date,
    invoice_time: invoice.invoice_time,
    created_at: invoice.created_at,
    party_name: invoice.party_name,
    total_amount: invoice.estimated_total,
    amount_paid: invoice.amount_paid,
    balance_due: Math.max(0, invoice.estimated_total - invoice.amount_paid),
    document_type: invoice.document_type ?? null,
    created_from_offline: true,
    sync_status: invoice.sync_status,
    sync_error: invoice.sync_error,
    is_local: true,
    server_invoice_id: invoice.server_invoice_id,
  }));
  const syncedLocalInvoiceIds = new Set(
    localRows.flatMap((invoice) => invoice.server_invoice_id ? [invoice.server_invoice_id] : []),
  );
  const historyRows = [
    ...localRows,
    ...invoices.data.filter((invoice) => !syncedLocalInvoiceIds.has(invoice.id)),
  ].sort((a, b) =>
    b.invoice_date.localeCompare(a.invoice_date),
  );

  const handleRetry = async (invoiceId: string) => {
    if (!database) {
      setRetryError('The local invoice database is unavailable. Reopen this page to retry.');
      return;
    }

    const invoice = offlineInvoices.data.find((entry) => entry.id === invoiceId);
    if (!invoice) {
      setRetryError('The saved offline invoice is no longer available on this device.');
      return;
    }

    setRetryingId(invoice.id);
    setRetryError(null);
    try {
      await retryOfflineInvoice(database, invoice);
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : 'Invoice retry failed.');
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3 sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Sales</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isOfflineMode
              ? 'Offline invoices and locally synced sales history'
              : 'Synced sales history · New sales save and sync automatically'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isOfflineMode ? (
            <Link
              href="/settings/gst"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <FileText className="mr-1.5 h-4 w-4" /> GST Settings
            </Link>
          ) : null}
          {onNewSale ? (
            <Button onClick={onNewSale} size="sm" className="gap-1.5">
              <Plus className="h-4 w-4" /> Add Sale
            </Button>
          ) : (
            <Link
              href="/sales/new"
              className="inline-flex items-center justify-center rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Plus className="h-4 w-4 mr-1.5" /> Add Sale
            </Link>
          )}
        </div>
      </div>

      <div className="space-y-4">
        <header>
          <h2 className="text-xl font-semibold">Sales history</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {isOfflineMode
              ? 'Locally synced sales · read-only while offline'
              : 'Synced sales history'}
          </p>
        </header>

        {offlineInvoices.error || invoices.error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not read local sales: {offlineInvoices.error?.message ?? invoices.error?.message}
          </p>
        ) : null}
        {retryError ? <p role="alert" className="text-sm text-destructive">{retryError}</p> : null}
        {offlineInvoices.isLoading || invoices.isLoading ? (
          <p role="status">Loading local sales…</p>
        ) : null}
        {!offlineInvoices.isLoading && !invoices.isLoading && !offlineInvoices.error && !invoices.error && historyRows.length === 0 ? (
          <p role="status" className="rounded-lg border p-4 text-sm text-muted-foreground">
            No synced sales are stored on this device yet. Open Sales while online and wait for sync first.
          </p>
        ) : null}

        {historyRows.length > 0 ? (
          <ul className="divide-y rounded-lg border">
            {historyRows.map((invoice) => {
              const isPaid = invoice.balance_due === 0;
              const isPartial = invoice.amount_paid > 0 && invoice.balance_due > 0;
              return (
                <li
                  key={invoice.id}
                  className="p-4 hover:bg-muted/50 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium">
                          {invoice.invoice_number === null ? `Local ref · ${invoice.id.slice(0, 8)}` : `#${invoice.invoice_number}`}
                        </p>
                        {invoice.document_type === 'gst_tax_invoice' ? (
                          <Badge variant="outline" className="border-emerald-400 text-emerald-700 dark:text-emerald-400">
                            GST
                          </Badge>
                        ) : invoice.document_type === 'non_gst' ? (
                          <Badge variant="secondary">Non-GST</Badge>
                        ) : invoice.document_type === 'legacy' ? (
                          <Badge variant="outline">Legacy</Badge>
                        ) : null}
                        {invoice.is_local || invoice.created_from_offline ? (
                          <Badge variant="outline">Offline invoice</Badge>
                        ) : null}
                        <SyncBadge
                          status={invoice.sync_status}
                          label={
                            invoice.sync_status === 'pending'
                              ? 'Pending Sync'
                              : (invoice.is_local || invoice.created_from_offline) && invoice.sync_status === 'synced'
                                ? 'Synced from offline'
                                : undefined
                          }
                        />
                        {isPaid ? (
                          <Badge variant="outline" className="border-green-300 text-green-700 dark:border-green-700 dark:text-green-400">
                            Paid
                          </Badge>
                        ) : isPartial ? (
                          <Badge variant="secondary">Partial</Badge>
                        ) : (
                          <Badge variant="destructive">Unpaid</Badge>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {formatDateTime(invoice.invoice_time ? invoice.invoice_date : invoice.created_at, invoice.invoice_time)} · {invoice.party_name}
                      </p>
                      {invoice.sync_status === 'rejected' && invoice.sync_error ? (
                        <p role="alert" className="text-sm text-destructive">{invoice.sync_error}</p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <p className="font-medium">{formatCurrency(invoice.total_amount)}</p>
                      {invoice.is_local ? (
                        invoice.sync_status === 'rejected' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={retryingId === invoice.id}
                            onClick={() => void handleRetry(invoice.id)}
                          >
                            {retryingId === invoice.id ? 'Retrying…' : 'Retry sync'}
                          </Button>
                        ) : (
                          <a
                            href={`/sales/${invoice.server_invoice_id ?? invoice.id}`}
                            className="text-sm font-medium underline"
                            onClick={(e) => {
                              if (onSelectInvoice) {
                                e.preventDefault();
                                onSelectInvoice(invoice.server_invoice_id ?? invoice.id);
                              }
                            }}
                          >
                            {invoice.sync_status === 'synced'
                              ? invoice.invoice_number === null
                                ? 'View sale'
                                : `View invoice #${invoice.invoice_number}`
                              : 'View receipt'}
                          </a>
                        )
                      ) : (
                        <a
                          href={`/sales/${invoice.server_invoice_id ?? invoice.id}`}
                          className="text-sm font-medium underline"
                          onClick={(e) => {
                            if (onSelectInvoice) {
                              e.preventDefault();
                              onSelectInvoice(invoice.server_invoice_id ?? invoice.id);
                            }
                          }}
                        >
                          View sale
                        </a>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

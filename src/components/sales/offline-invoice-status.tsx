'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, usePowerSyncOrNull } from '@powersync/react';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SyncBadge } from '@/components/powersync/sync-badge';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import {
  retryOfflineInvoice,
  OFFLINE_INVOICE_SOURCE_CTE,
  type OfflineInvoiceRow,
  type OfflineInvoiceStatus,
} from '@/lib/powersync/invoice-writes';

type OfflineInvoiceQueueRow = OfflineInvoiceRow & {
  sync_status: OfflineInvoiceStatus;
  sync_error: string | null;
  server_invoice_id: string | null;
  server_invoice_number: number | null;
};

export function OfflineInvoiceStatusList({ tenantId }: { tenantId: string }) {
  const database = usePowerSyncOrNull();
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<string | null>(null);
  const query = useQuery<OfflineInvoiceQueueRow>(
    `${OFFLINE_INVOICE_SOURCE_CTE}
     SELECT i.id, i.tenant_id, i.invoice_date, i.invoice_time, i.party_id, i.party_name,
            i.payment_type, i.payment_method, i.amount_paid, i.notes, i.items,
            i.estimated_total, i.created_at,
            COALESCE(NULLIF(s.status, ''), 'pending') AS sync_status,
            s.error AS sync_error, s.server_invoice_id, s.server_invoice_number
     FROM local_offline_invoices i
     LEFT JOIN invoice_sync_status s ON s.id = i.id AND s.tenant_id = i.tenant_id
     WHERE i.tenant_id = ?
     ORDER BY COALESCE(s.updated_at, i.created_at) DESC`,
    [tenantId, tenantId],
  );
  const invoices = query.data;
  if (invoices.length === 0 && !query.isLoading && !query.error) return null;

  const handleRetry = async (invoice: OfflineInvoiceQueueRow) => {
    if (!database) {
      setRetryError('The local invoice database is unavailable. Reopen this page to retry.');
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
    <Card>
      <CardHeader>
        <CardTitle>Offline invoices</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Pending invoices stored locally · Synchronizes automatically when online
        </p>
        {query.error ? (
          <p role="alert" className="text-sm text-destructive">
            Could not load local invoice sync statuses: {query.error.message}
          </p>
        ) : null}
        {retryError ? (
          <p role="alert" className="text-sm text-destructive">{retryError}</p>
        ) : null}
        {query.isLoading ? <p role="status">Loading local invoice statuses...</p> : null}
        {invoices.map((invoice) => (
          <div
            key={invoice.id}
            className={`flex flex-col gap-2 rounded-md border p-3.5 sm:flex-row sm:items-center sm:justify-between transition-colors ${
              invoice.sync_status === 'pending'
                ? 'border-l-4 border-l-amber-500 bg-amber-50/30 dark:bg-amber-950/20'
                : invoice.sync_status === 'rejected'
                  ? 'border-l-4 border-l-destructive bg-destructive/5'
                  : ''
            }`}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-sm">{invoice.party_name}</span>
                <SyncBadge
                  status={invoice.sync_status}
                  label={invoice.sync_status === 'synced' ? 'Synced from offline' : undefined}
                />
                {invoice.sync_status === 'synced' && invoice.server_invoice_number !== null ? (
                  <Badge variant="outline">Invoice #{invoice.server_invoice_number}</Badge>
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground">
                {formatDateTime(
                  invoice.invoice_time ? invoice.invoice_date : invoice.created_at,
                  invoice.invoice_time,
                )} · Estimated total {formatCurrency(invoice.estimated_total)}
                {` · Local ref ${invoice.id.slice(0, 8)}`}
              </p>
              {invoice.sync_status === 'rejected' ? (
                <p className="text-sm text-destructive">
                  {invoice.sync_error || 'The server rejected this invoice.'}
                  {' '}Retry after resolving the issue, or create a corrected new sale.
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 gap-2">
              {invoice.sync_status === 'rejected' ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={retryingId === invoice.id}
                    onClick={() => void handleRetry(invoice)}
                  >
                    {retryingId === invoice.id ? 'Retrying...' : 'Retry sync'}
                  </Button>
                  <Link href="/sales/new" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                    New corrected sale
                  </Link>
                </>
              ) : null}
              {invoice.sync_status === 'pending' ? (
                <Link
                  href={`/sales/${invoice.id}`}
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                  View receipt
                </Link>
              ) : null}
              {invoice.sync_status === 'synced' && invoice.server_invoice_id ? (
                <Link
                  href={`/sales/${invoice.server_invoice_id}`}
                  className={buttonVariants({ variant: 'outline', size: 'sm' })}
                >
                  View invoice #{invoice.server_invoice_number}
                </Link>
              ) : null}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import Image from 'next/image';
import Link from 'next/link';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Separator } from '@/components/ui/separator';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { ArrowLeft, Download, Printer, Share2 } from 'lucide-react';
import { SyncBadge } from '@/components/powersync/sync-badge';
import type { NewOfflineInvoiceItem, OfflineInvoiceTaxSummary } from '@/lib/powersync/invoice-writes';
import { OFFLINE_INVOICE_SOURCE_CTE } from '@/lib/powersync/invoice-writes';
import {
  calculateGstInvoice,
  summarizeByHsn,
  type GstDetailsInput,
} from '@/lib/gst';
import QRCode from 'qrcode';
import {
  createUpiPaymentUri,
  generateInvoiceReceiptPdf,
  isValidUpiId,
  type InvoiceReceiptPdfData,
  type ReceiptLayout,
} from '@/lib/invoice-receipt-pdf';

type SyncedInvoice = {
  id: string;
  invoice_number: number;
  invoice_date: string;
  party_name: string;
  payment_type: string;
  payment_method: string | null;
  subtotal: number | null;
  tax_amount: number | null;
  discount_amount: number | null;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  notes: string | null;
  document_type?: string | null;
  tax_calculation_version?: string | null;
  seller_legal_name?: string | null;
  seller_trade_name?: string | null;
  seller_gstin?: string | null;
  seller_address?: string | null;
  seller_state_code?: string | null;
  seller_state_name?: string | null;
  seller_profile_version?: number | null;
  buyer_name?: string | null;
  buyer_gstin?: string | null;
  buyer_registration_type?: string | null;
  buyer_address?: string | null;
  buyer_state_code?: string | null;
  buyer_state_name?: string | null;
  place_of_supply_state_code?: string | null;
  place_of_supply_state_name?: string | null;
  supply_type?: 'intrastate' | 'interstate' | null;
  taxable_amount?: number | null;
  cgst_amount?: number | null;
  sgst_amount?: number | null;
  igst_amount?: number | null;
  created_at: string;
  deleted_at: string | null;
  deleted_reason: string | null;
  created_from_offline: boolean | number | null;
  offline_operation_id: string | null;
  offline_payload_snapshot: string | Record<string, unknown> | null;
};

type SyncedInvoiceItem = {
  id: string;
  item_name: string;
  hsn_code?: string | null;
  quantity: number;
  unit: string;
  rate: number;
  tax_percent: number;
  tax_amount?: number | null;
  discount_percent: number;
  discount_amount?: number | null;
  taxable_value?: number | null;
  cgst_rate?: number | null;
  cgst_amount?: number | null;
  sgst_rate?: number | null;
  sgst_amount?: number | null;
  igst_rate?: number | null;
  igst_amount?: number | null;
  amount: number;
  deleted_at: string | null;
};

type LocalOfflineInvoice = {
  id: string;
  invoice_date: string;
  invoice_time: string | null;
  party_name: string;
  payment_type: string;
  payment_method: string;
  amount_paid: number;
  notes: string | null;
  items: string;
  estimated_total: number;
  document_type?: string | null;
  gst_details?: string | GstDetailsInput | null;
  tax_summary?: string | OfflineInvoiceTaxSummary | null;
  created_at: string;
  sync_status: string;
  sync_error: string | null;
  server_invoice_number: number | null;
  server_invoice_id: string | null;
};

type MerchantProfile = {
  upi_id: string | null;
  legal_name: string | null;
  trade_name: string | null;
  gstin?: string | null;
  address_line1?: string | null;
  address_line2?: string | null;
  city?: string | null;
  state_name?: string | null;
  postal_code?: string | null;
};

function UpiPaymentQr({
  upiId,
  merchantName,
  balanceDue,
  invoiceNumber,
}: {
  upiId: string | null | undefined;
  merchantName: string;
  balanceDue: number;
  invoiceNumber: string;
}) {
  const [qrCode, setQrCode] = useState<{ key: string; dataUrl: string } | null>(null);
  const qrCodeKey = JSON.stringify([upiId, merchantName, balanceDue, invoiceNumber]);

  useEffect(() => {
    if (!isValidUpiId(upiId) || balanceDue <= 0) return;
    let active = true;
    QRCode.toDataURL(
      createUpiPaymentUri(upiId, merchantName, balanceDue, invoiceNumber),
      { width: 220, margin: 1 },
    ).then((value) => {
      if (active) setQrCode({ key: qrCodeKey, dataUrl: value });
    }).catch((error: unknown) => {
      if (active) {
        toast.error(error instanceof Error ? error.message : 'Could not generate the UPI payment QR code.');
      }
    });
    return () => {
      active = false;
    };
  }, [upiId, merchantName, balanceDue, invoiceNumber, qrCodeKey]);

  if (!qrCode || qrCode.key !== qrCodeKey) return null;
  return (
    <div className="flex items-center gap-3 border-t pt-4 print:break-inside-avoid">
      <Image src={qrCode.dataUrl} alt="UPI payment QR code" width={96} height={96} unoptimized />
      <div className="text-xs">
        <p className="font-semibold">Scan to pay</p>
        <p>{upiId}</p>
        <p>Balance due: {formatCurrency(balanceDue)}</p>
      </div>
    </div>
  );
}

function ReceiptControls({
  layout,
  onLayoutChange,
  receipt,
  upiId,
  merchantName,
  balanceDue,
}: {
  layout: ReceiptLayout;
  onLayoutChange: (layout: ReceiptLayout) => void;
  receipt: InvoiceReceiptPdfData;
  upiId: string | null | undefined;
  merchantName: string;
  balanceDue: number;
}) {
  const [isGenerating, setIsGenerating] = useState(false);

  const createPdf = () => generateInvoiceReceiptPdf(
    receipt,
    layout,
    isValidUpiId(upiId) && balanceDue > 0
      ? createUpiPaymentUri(upiId, merchantName, balanceDue, receipt.invoiceNumber)
      : undefined,
  );

  const downloadPdf = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleShare = async () => {
    setIsGenerating(true);
    try {
      const blob = await createPdf();
      const fileName = `invoice-${receipt.invoiceNumber}.pdf`;
      const file = new File([blob], fileName, { type: 'application/pdf' });
      if (
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          files: [file],
          title: `Invoice #${receipt.invoiceNumber}`,
          text: `Invoice from ${receipt.sellerName}`,
        });
      } else {
        downloadPdf(blob, fileName);
        toast.info('Invoice PDF downloaded. Attach it to your WhatsApp message.');
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      toast.error(error instanceof Error ? error.message : 'Could not create or share the invoice PDF.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = async () => {
    setIsGenerating(true);
    try {
      const blob = await createPdf();
      downloadPdf(blob, `invoice-${receipt.invoiceNumber}.pdf`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create the invoice PDF.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
      <label className="flex items-center gap-2 text-xs">
        Receipt layout
        <select
          aria-label="Receipt layout"
          className="h-9 rounded-md border bg-background px-2 text-sm"
          value={layout}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'a4' || value === '58mm' || value === '80mm') {
              onLayoutChange(value);
            }
          }}
        >
          <option value="a4">A4</option>
          <option value="58mm">58 mm thermal</option>
          <option value="80mm">80 mm thermal</option>
        </select>
      </label>
      <Button variant="outline" size="sm" onClick={() => window.print()}>
        <Printer className="mr-2 h-4 w-4" /> Print
      </Button>
      <Button variant="outline" size="sm" disabled={isGenerating} onClick={handleDownload}>
        <Download className="mr-2 h-4 w-4" /> PDF
      </Button>
      <Button size="sm" disabled={isGenerating} onClick={handleShare}>
        <Share2 className="mr-2 h-4 w-4" /> Share PDF
      </Button>
    </div>
  );
}

function parseJsonObject<T>(raw: string | T | null | undefined): T | null {
  if (!raw) return null;
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function getOfflineInvoiceMismatches(
  localInvoice: LocalOfflineInvoice,
  syncedInvoice: SyncedInvoice,
  syncedItems: SyncedInvoiceItem[],
) {
  let payload: Record<string, unknown>;
  try {
    payload = typeof syncedInvoice.offline_payload_snapshot === 'string'
      ? JSON.parse(syncedInvoice.offline_payload_snapshot) as Record<string, unknown>
      : syncedInvoice.offline_payload_snapshot ?? {};
  } catch {
    return ['Offline snapshot could not be read'];
  }

  const mismatches: string[] = [];
  if (payload.party_name !== syncedInvoice.party_name) mismatches.push('Customer name differs');
  if (payload.invoice_date !== syncedInvoice.invoice_date) mismatches.push('Invoice date differs');
  if (Math.abs(localInvoice.estimated_total - syncedInvoice.total_amount) > 0.01) {
    mismatches.push('Invoice total differs');
  }
  const payloadGst = parseJsonObject<GstDetailsInput>(payload.gst_details as string | GstDetailsInput | null | undefined);
  if (payloadGst?.document_type && syncedInvoice.document_type && payloadGst.document_type !== syncedInvoice.document_type) {
    mismatches.push('Document type differs');
  }
  if (
    payloadGst?.document_type === 'gst_tax_invoice' &&
    payloadGst.place_of_supply_state_code &&
    syncedInvoice.place_of_supply_state_code &&
    payloadGst.place_of_supply_state_code !== syncedInvoice.place_of_supply_state_code
  ) {
    mismatches.push('Place of supply differs');
  }

  const expectedItems = payload.items;
  if (!Array.isArray(expectedItems)) {
    mismatches.push('Offline invoice lines are missing');
  } else {
    if (expectedItems.length !== syncedItems.length) {
      mismatches.push(`Line count differs (${expectedItems.length} offline / ${syncedItems.length} synced)`);
    }
    for (let index = 0; index < Math.min(expectedItems.length, syncedItems.length); index += 1) {
      const expected = expectedItems[index];
      const actual = syncedItems[index];
      if (!expected || typeof expected !== 'object') {
        mismatches.push(`Offline line ${index + 1} could not be read`);
        continue;
      }
      const line = expected as Record<string, unknown>;
      if (
        line.item_name !== actual.item_name ||
        line.unit !== actual.unit ||
        Number(line.quantity) !== actual.quantity ||
        Number(line.rate) !== actual.rate ||
        Number(line.tax_percent ?? 0) !== actual.tax_percent ||
        Number(line.discount_percent ?? 0) !== actual.discount_percent ||
        ((line.hsn_code ?? null) !== (actual.hsn_code ?? null) && Boolean(line.hsn_code || actual.hsn_code))
      ) {
        mismatches.push(`Invoice line ${index + 1} differs`);
      }
    }
  }
  return mismatches;
}

export function OfflineInvoiceDetail({
  tenantId,
  invoiceId,
  onBack,
}: {
  tenantId: string;
  invoiceId: string;
  onBack?: () => void;
}) {
  const [layout, setLayout] = useState<ReceiptLayout>('a4');
  const syncedInvoiceQuery = useQuery<SyncedInvoice>(
    `SELECT * FROM invoices WHERE id = ? AND tenant_id = ?`,
    [invoiceId, tenantId],
    {
      streams: [{
        name: 'tenant_data',
        parameters: { tenant_id: tenantId },
      }],
    },
  );

  const syncedItemsQuery = useQuery<SyncedInvoiceItem>(
    `SELECT * FROM invoice_items
     WHERE invoice_id = ? AND tenant_id = ? AND deleted_at IS NULL
     ORDER BY created_at ASC`,
    [invoiceId, tenantId],
    {
      streams: [{
        name: 'tenant_data',
        parameters: { tenant_id: tenantId },
      }],
    },
  );

  const localInvoiceQuery = useQuery<LocalOfflineInvoice>(
    `${OFFLINE_INVOICE_SOURCE_CTE}
     SELECT i.*, s.status AS sync_status, s.error AS sync_error,
            s.server_invoice_number, s.server_invoice_id
     FROM local_offline_invoices i
     LEFT JOIN invoice_sync_status s ON s.id = i.id AND s.tenant_id = i.tenant_id
     WHERE i.id = ? OR s.server_invoice_id = ?`,
    [tenantId, tenantId, invoiceId, invoiceId],
  );

  const merchantProfileQuery = useQuery<MerchantProfile>(
    `SELECT upi_id, legal_name, trade_name, gstin, address_line1, address_line2, city, state_name, postal_code
     FROM tenant_gst_profiles
     WHERE tenant_id = ?
     LIMIT 1`,
    [tenantId],
  );
  const merchantProfile = merchantProfileQuery.data[0];
  useEffect(() => {
    if (merchantProfileQuery.error) {
      toast.error(`Could not load merchant payment details: ${merchantProfileQuery.error.message}`);
    }
  }, [merchantProfileQuery.error]);

  const syncedInvoice = syncedInvoiceQuery.data[0];
  const localInvoice = localInvoiceQuery.data[0];
  const isLoading = syncedInvoice
    ? syncedItemsQuery.isLoading
    : localInvoice
      ? false
      : syncedInvoiceQuery.isLoading || localInvoiceQuery.isLoading;

  if (isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4" aria-busy="true">
        <p role="status">Loading invoice details…</p>
      </div>
    );
  }

  const queryError = syncedInvoice
    ? syncedItemsQuery.error
    : localInvoice
      ? null
      : syncedInvoiceQuery.error ?? localInvoiceQuery.error ?? syncedItemsQuery.error;
  if (queryError) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4" role="alert">
        <h1 className="text-xl font-semibold">Could not load invoice</h1>
        <p className="text-sm text-destructive">{queryError.message}</p>
        <Link
          href="/sales"
          className="inline-flex items-center text-sm font-medium underline"
          onClick={(e) => {
            if (onBack) {
              e.preventDefault();
              onBack();
            }
          }}
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Sales
        </Link>
      </div>
    );
  }

  if (!syncedInvoice && !localInvoice) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-4" role="alert">
        <h1 className="text-xl font-semibold">Invoice not found</h1>
        <p className="text-sm text-muted-foreground">
          This invoice was not found in local offline storage on this device.
        </p>
        <Link
          href="/sales"
          className="inline-flex items-center text-sm font-medium underline"
          onClick={(e) => {
            if (onBack) {
              e.preventDefault();
              onBack();
            }
          }}
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Sales
        </Link>
      </div>
    );
  }

  // Handle a locally stored invoice when its server copy is not available on this device.
  if (!syncedInvoice && localInvoice) {
    const localSyncStatus = localInvoice.sync_status === 'synced'
      ? 'synced'
      : localInvoice.sync_status === 'rejected'
        ? 'rejected'
        : 'pending';
    const localSyncLabel = localSyncStatus === 'synced'
      ? 'Synced from offline'
      : localSyncStatus === 'rejected'
        ? 'Rejected'
        : 'Pending Sync';
    let parsedItems: NewOfflineInvoiceItem[] = [];
    try {
      parsedItems = typeof localInvoice.items === 'string'
        ? (JSON.parse(localInvoice.items) as NewOfflineInvoiceItem[])
        : [];
    } catch {
      parsedItems = [];
    }
    const localGst = parseJsonObject<GstDetailsInput>(localInvoice.gst_details);
    const localIsGst = (localInvoice.document_type ?? localGst?.document_type) === 'gst_tax_invoice' && Boolean(localGst);
    const localCalc = localIsGst
      ? calculateGstInvoice(
          parsedItems.map((item) => ({
            quantity: item.quantity,
            rate: item.rate,
            discount_percent: item.discount_percent ?? 0,
            tax_percent: item.tax_percent ?? 0,
            hsn_code: item.hsn_code ?? null,
          })),
          {
            document_type: 'gst_tax_invoice',
            seller_state_code: localGst?.seller_snapshot?.state_code ?? null,
            place_of_supply_state_code: localGst?.place_of_supply_state_code ?? null,
          },
        )
      : null;
    const localInvoiceNumber = localInvoice.server_invoice_number?.toString() ?? localInvoice.id.slice(0, 8);
    const localBalanceDue = Math.max(0, localInvoice.estimated_total - localInvoice.amount_paid);
    const localSellerName = localGst?.seller_snapshot?.trade_name
      || localGst?.seller_snapshot?.legal_name
      || merchantProfile?.trade_name
      || merchantProfile?.legal_name
      || 'EATERA FOODS';
    const localReceipt: InvoiceReceiptPdfData = {
      invoiceNumber: localInvoiceNumber,
      sellerName: localSellerName,
      sellerDetails: [
        localGst?.seller_snapshot?.gstin ? `GSTIN: ${localGst.seller_snapshot.gstin}` : null,
        localGst?.seller_snapshot?.address
          || [
            merchantProfile?.address_line1,
            merchantProfile?.address_line2,
            merchantProfile?.city,
            merchantProfile?.state_name,
            merchantProfile?.postal_code,
          ].filter(Boolean).join(', ') || null,
      ].filter((detail): detail is string => Boolean(detail)),
      date: new Date(`${localInvoice.invoice_date}T${localInvoice.invoice_time || '00:00'}`).toLocaleDateString('en-IN'),
      customerName: localInvoice.party_name,
      items: parsedItems.map((item, index) => ({
        name: item.item_name,
        quantity: item.quantity,
        unit: item.unit,
        rate: item.rate,
        amount: localCalc?.lines[index]?.line_total ?? item.quantity * item.rate,
      })),
      summary: [
        ...(localCalc ? [{ label: 'Taxable Value', amount: localCalc.taxable_amount }] : []),
        ...(localCalc?.tax_amount ? [{ label: 'Tax', amount: localCalc.tax_amount }] : []),
        { label: 'Total', amount: localInvoice.estimated_total },
        { label: 'Amount Paid', amount: localInvoice.amount_paid },
        { label: 'Balance Due', amount: localBalanceDue },
      ],
      notes: localInvoice.notes,
    };

    return (
      <div className="invoice-receipt-page mx-auto max-w-3xl space-y-6 pb-12" data-receipt-layout={layout}>
        <div className="flex items-center justify-between print:hidden">
          <Link
            href="/sales"
            className="inline-flex items-center text-sm font-medium hover:underline"
            onClick={(e) => {
              if (onBack) {
                e.preventDefault();
                onBack();
              }
            }}
          >
            <ArrowLeft className="mr-2 h-4 w-4" /> Back to Sales
          </Link>
          <ReceiptControls
            layout={layout}
            onLayoutChange={setLayout}
            receipt={localReceipt}
            upiId={merchantProfile?.upi_id}
            merchantName={localSellerName}
            balanceDue={localBalanceDue}
          />
        </div>

        <div className="flex items-center justify-between rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300 print:hidden">
          <span className="font-medium">
            Offline invoice · Saved locally on this device · Local ref {localInvoice.id.slice(0, 8)}
            {localIsGst ? ' · Provisional GST estimate' : ''}
          </span>
          <SyncBadge
            status={localSyncStatus}
            label={localSyncLabel}
          />
        </div>

        <Card className="p-6 print:border-none print:p-0 print:shadow-none">
          <CardContent className="space-y-6 p-0">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight">
                  {localIsGst ? (localGst?.seller_snapshot?.trade_name || localGst?.seller_snapshot?.legal_name || 'Seller') : 'EATERA FOODS'}
                </h1>
                <p className="mt-1 text-xs text-muted-foreground">
                  {localIsGst ? 'Tax Invoice (Provisional · Pending Sync)' : 'Sale Receipt'}
                </p>
                {localIsGst && localGst?.seller_snapshot ? (
                  <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                    <p>{localGst.seller_snapshot.legal_name}</p>
                    {localGst.seller_snapshot.address ? <p>{localGst.seller_snapshot.address}</p> : null}
                    <p className="font-mono text-foreground">GSTIN: {localGst.seller_snapshot.gstin}</p>
                  </div>
                ) : null}
              </div>
              <div className="text-right">
                <span className="text-xs font-medium">Offline invoice · {localInvoice.id.slice(0, 8)}</span>
                <SyncBadge
                  status={localSyncStatus}
                  label={localSyncLabel}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDateTime(
                    localInvoice.invoice_time ? localInvoice.invoice_date : localInvoice.created_at,
                    localInvoice.invoice_time,
                  )}
                </p>
              </div>
            </div>

            <Separator />

            <div className="flex flex-wrap items-start justify-between gap-4 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Billed To:</p>
                <p className="font-semibold">{localInvoice.party_name}</p>
                {localIsGst && localGst?.buyer_snapshot ? (
                  <div className="mt-0.5 space-y-0.5 text-xs text-muted-foreground">
                    {localGst.buyer_snapshot.gstin ? (
                      <p className="font-mono">GSTIN: {localGst.buyer_snapshot.gstin}</p>
                    ) : (
                      <p>Unregistered</p>
                    )}
                    {localGst.buyer_snapshot.address ? <p>{localGst.buyer_snapshot.address}</p> : null}
                  </div>
                ) : null}
              </div>
              <div className="text-right space-y-1">
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium capitalize">
                  {localInvoice.payment_type} ({localInvoice.payment_method})
                </span>
                {localIsGst && localGst?.place_of_supply_state_name ? (
                  <p className="text-xs text-muted-foreground">
                    Place of Supply: {localGst.place_of_supply_state_name} ({localGst.place_of_supply_state_code})
                  </p>
                ) : null}
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead className="w-10">#</TableHead>
                    <TableHead>Item</TableHead>
                    {localIsGst ? <TableHead>HSN/SAC</TableHead> : null}
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Rate</TableHead>
                    {localIsGst ? <TableHead className="text-right">Taxable</TableHead> : null}
                    {localIsGst ? <TableHead className="text-right">GST</TableHead> : null}
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parsedItems.map((item, index) => {
                    const line = localCalc?.lines[index];
                    const lineTotal = line ? line.line_total : item.quantity * item.rate;
                    return (
                      <TableRow key={index}>
                        <TableCell className="text-muted-foreground">{index + 1}</TableCell>
                        <TableCell className="font-medium">{item.item_name}</TableCell>
                        {localIsGst ? (
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {item.hsn_code || '—'}
                          </TableCell>
                        ) : null}
                        <TableCell className="text-right">{item.quantity} {item.unit}</TableCell>
                        <TableCell className="text-right">{formatCurrency(item.rate)}</TableCell>
                        {localIsGst && line ? (
                          <TableCell className="text-right">{formatCurrency(line.taxable_value)}</TableCell>
                        ) : null}
                        {localIsGst && line ? (
                          <TableCell className="text-right text-xs">
                            {formatCurrency(line.tax_amount)} ({line.tax_percent}%)
                          </TableCell>
                        ) : null}
                        <TableCell className="text-right font-medium">{formatCurrency(lineTotal)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <div className="flex justify-end">
              <div className="w-72 space-y-2 text-sm">
                {localCalc ? (
                  <>
                    <div className="flex justify-between text-muted-foreground">
                      <span>Taxable Value:</span>
                      <span>{formatCurrency(localCalc.taxable_amount)}</span>
                    </div>
                    {localCalc.supply_type === 'intrastate' ? (
                      <>
                        <div className="flex justify-between text-muted-foreground">
                          <span>CGST:</span>
                          <span>{formatCurrency(localCalc.cgst_amount)}</span>
                        </div>
                        <div className="flex justify-between text-muted-foreground">
                          <span>SGST:</span>
                          <span>{formatCurrency(localCalc.sgst_amount)}</span>
                        </div>
                      </>
                    ) : localCalc.supply_type === 'interstate' ? (
                      <div className="flex justify-between text-muted-foreground">
                        <span>IGST:</span>
                        <span>{formatCurrency(localCalc.igst_amount)}</span>
                      </div>
                    ) : null}
                    <Separator />
                  </>
                ) : null}
                <div className="flex justify-between font-semibold">
                  <span>Estimated Total:</span>
                  <span>{formatCurrency(localInvoice.estimated_total)}</span>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Amount Paid:</span>
                  <span>{formatCurrency(localInvoice.amount_paid)}</span>
                </div>
              </div>
            </div>

            {localInvoice.notes ? (
              <p className="text-xs text-muted-foreground">
                <strong>Notes:</strong> {localInvoice.notes}
              </p>
            ) : null}
            <UpiPaymentQr
              upiId={merchantProfile?.upi_id}
              merchantName={localSellerName}
              balanceDue={localBalanceDue}
              invoiceNumber={localInvoiceNumber}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  // Handle synced server invoice
  const items = syncedItemsQuery.data;
  const isPaid = syncedInvoice.balance_due === 0;
  const isGstInvoice = syncedInvoice.document_type === 'gst_tax_invoice' && Boolean(syncedInvoice.seller_gstin);
  const isNonGst = syncedInvoice.document_type === 'non_gst';
  const isLegacy = !isGstInvoice && !isNonGst;
  const hsnSummary = isGstInvoice ? summarizeByHsn(items) : [];
  const mismatchFields = localInvoice && syncedInvoice.created_from_offline
    ? getOfflineInvoiceMismatches(localInvoice, syncedInvoice, items)
    : [];
  const syncedInvoiceNumber = syncedInvoice.invoice_number.toString();
  const syncedSellerName = syncedInvoice.seller_trade_name
    || syncedInvoice.seller_legal_name
    || merchantProfile?.trade_name
    || merchantProfile?.legal_name
    || 'EATERA FOODS';
  const syncedReceipt: InvoiceReceiptPdfData = {
    invoiceNumber: syncedInvoiceNumber,
    sellerName: syncedSellerName,
    sellerDetails: [
      syncedInvoice.seller_gstin || merchantProfile?.gstin
        ? `GSTIN: ${syncedInvoice.seller_gstin || merchantProfile?.gstin}`
        : null,
      syncedInvoice.seller_address
        || [
          merchantProfile?.address_line1,
          merchantProfile?.address_line2,
          merchantProfile?.city,
          merchantProfile?.state_name,
          merchantProfile?.postal_code,
        ].filter(Boolean).join(', ') || null,
    ].filter((detail): detail is string => Boolean(detail)),
    date: new Date(syncedInvoice.invoice_date).toLocaleDateString('en-IN'),
    customerName: syncedInvoice.buyer_name || syncedInvoice.party_name,
    items: items.map((item) => ({
      name: item.item_name,
      quantity: item.quantity,
      unit: item.unit,
      rate: item.rate,
      amount: item.amount,
    })),
    summary: [
      { label: 'Subtotal', amount: syncedInvoice.subtotal ?? 0 },
      ...(syncedInvoice.discount_amount ? [{ label: 'Discount', amount: syncedInvoice.discount_amount }] : []),
      ...(syncedInvoice.tax_amount ? [{ label: 'Tax', amount: syncedInvoice.tax_amount }] : []),
      { label: 'Total', amount: syncedInvoice.total_amount },
      { label: 'Amount Paid', amount: syncedInvoice.amount_paid },
      { label: 'Balance Due', amount: syncedInvoice.balance_due },
    ],
    notes: syncedInvoice.notes,
  };

  return (
    <div className="invoice-receipt-page mx-auto max-w-4xl space-y-6 pb-12" data-receipt-layout={layout}>
      <div className="flex items-center justify-between print:hidden">
        <Link
          href="/sales"
          className="inline-flex items-center text-sm font-medium hover:underline"
          onClick={(e) => {
            if (onBack) {
              e.preventDefault();
              onBack();
            }
          }}
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Sales
        </Link>
        <ReceiptControls
          layout={layout}
          onLayoutChange={setLayout}
          receipt={syncedReceipt}
          upiId={merchantProfile?.upi_id}
          merchantName={syncedSellerName}
          balanceDue={syncedInvoice.balance_due}
        />
      </div>

      <Card className="p-6 print:border-none print:p-0 print:shadow-none">
        <CardContent className="space-y-6 p-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight">
                  {isGstInvoice
                    ? (syncedInvoice.seller_trade_name || syncedInvoice.seller_legal_name || 'Seller')
                    : 'EATERA FOODS'}
                </h1>
                {isGstInvoice ? (
                  <Badge variant="outline" className="border-emerald-400 text-emerald-700 dark:text-emerald-400">
                    TAX INVOICE
                  </Badge>
                ) : isNonGst ? (
                  <Badge variant="secondary">Non-GST</Badge>
                ) : (
                  <Badge variant="outline">Legacy / Non-GST</Badge>
                )}
              </div>
              {isGstInvoice ? (
                <div className="space-y-0.5 text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">{syncedInvoice.seller_legal_name}</p>
                  {syncedInvoice.seller_address ? <p>{syncedInvoice.seller_address}</p> : null}
                  <p>
                    <span className="font-semibold text-foreground">GSTIN:</span>{' '}
                    <span className="font-mono text-foreground">{syncedInvoice.seller_gstin}</span>
                    {syncedInvoice.seller_state_name ? ` · State: ${syncedInvoice.seller_state_name} (${syncedInvoice.seller_state_code})` : ''}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {isLegacy ? 'Legacy invoice — no GST breakdown recorded' : 'Non-GST Invoice / Receipt'}
                </p>
              )}
              {syncedInvoice.created_from_offline ? (
                <p className="pt-1 text-xs font-medium">
                  Offline invoice · Synced from offline · Local ref {(syncedInvoice.offline_operation_id ?? localInvoice?.id ?? syncedInvoice.id).slice(0, 8)}
                </p>
              ) : null}
            </div>
            <div className="text-right">
              <p className="text-lg font-bold">#{syncedInvoice.invoice_number}</p>
              <p className="text-xs text-muted-foreground">
                {formatDateTime(
                  localInvoice?.invoice_time ? syncedInvoice.invoice_date : syncedInvoice.created_at,
                  localInvoice?.invoice_time,
                )}
              </p>
              {isGstInvoice && syncedInvoice.place_of_supply_state_name ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Place of Supply: <span className="font-medium text-foreground">{syncedInvoice.place_of_supply_state_name} ({syncedInvoice.place_of_supply_state_code})</span>
                </p>
              ) : null}
              {isGstInvoice && syncedInvoice.supply_type ? (
                <p className="text-xs capitalize text-muted-foreground">
                  Supply: {syncedInvoice.supply_type}
                </p>
              ) : null}
            </div>
          </div>

          <Separator />

          <div className="flex flex-wrap items-start justify-between gap-4 text-sm">
            <div className="space-y-0.5">
              <p className="text-xs text-muted-foreground">Billed To:</p>
              <p className="font-semibold">{syncedInvoice.buyer_name || syncedInvoice.party_name}</p>
              {isGstInvoice ? (
                <div className="space-y-0.5 text-xs text-muted-foreground">
                  <p>
                    {syncedInvoice.buyer_gstin ? (
                      <>
                        GSTIN: <span className="font-mono text-foreground">{syncedInvoice.buyer_gstin}</span>
                      </>
                    ) : (
                      'Unregistered Consumer'
                    )}
                  </p>
                  {syncedInvoice.buyer_address ? <p>{syncedInvoice.buyer_address}</p> : null}
                  {syncedInvoice.buyer_state_name ? (
                    <p>
                      State: {syncedInvoice.buyer_state_name} ({syncedInvoice.buyer_state_code})
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="text-right">
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                  isPaid ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'
                }`}
              >
                {isPaid ? 'Paid' : `Due ${formatCurrency(syncedInvoice.balance_due)}`}
              </span>
              <p className="mt-1 text-xs capitalize text-muted-foreground">
                {syncedInvoice.payment_type} {syncedInvoice.payment_method ? `· ${syncedInvoice.payment_method}` : ''}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead className="w-10">#</TableHead>
                  <TableHead>Item</TableHead>
                  {isGstInvoice ? <TableHead>HSN/SAC</TableHead> : null}
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                  {isGstInvoice ? <TableHead className="text-right">Taxable</TableHead> : null}
                  {isGstInvoice && syncedInvoice.supply_type === 'intrastate' ? (
                    <>
                      <TableHead className="text-right">CGST</TableHead>
                      <TableHead className="text-right">SGST</TableHead>
                    </>
                  ) : isGstInvoice && syncedInvoice.supply_type === 'interstate' ? (
                    <TableHead className="text-right">IGST</TableHead>
                  ) : null}
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item, index) => {
                  const baseAmount = item.quantity * item.rate;
                  const discountAmount = item.discount_amount ?? baseAmount * ((item.discount_percent || 0) / 100);
                  const taxable = item.taxable_value ?? (baseAmount - discountAmount);
                  const taxAmount = item.tax_amount ?? taxable * ((item.tax_percent || 0) / 100);
                  const lineTotal = item.amount || (taxable + taxAmount);

                  return (
                    <TableRow key={item.id}>
                      <TableCell className="text-muted-foreground">{index + 1}</TableCell>
                      <TableCell>
                        <p className="font-medium">{item.item_name}</p>
                        {(item.discount_percent > 0 || (!isGstInvoice && item.tax_percent > 0)) && (
                          <p className="text-xs text-muted-foreground">
                            {item.discount_percent > 0 ? `-${item.discount_percent}% disc ` : ''}
                            {!isGstInvoice && item.tax_percent > 0 ? `+${item.tax_percent}% tax` : ''}
                          </p>
                        )}
                      </TableCell>
                      {isGstInvoice ? (
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {item.hsn_code || '—'}
                        </TableCell>
                      ) : null}
                      <TableCell className="text-right">{item.quantity} {item.unit}</TableCell>
                      <TableCell className="text-right">{formatCurrency(item.rate)}</TableCell>
                      {isGstInvoice ? (
                        <TableCell className="text-right tabular-nums">{formatCurrency(taxable)}</TableCell>
                      ) : null}
                      {isGstInvoice && syncedInvoice.supply_type === 'intrastate' ? (
                        <>
                          <TableCell className="text-right text-xs tabular-nums">
                            <div>{formatCurrency(item.cgst_amount ?? 0)}</div>
                            <div className="text-muted-foreground">@{item.cgst_rate ?? 0}%</div>
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            <div>{formatCurrency(item.sgst_amount ?? 0)}</div>
                            <div className="text-muted-foreground">@{item.sgst_rate ?? 0}%</div>
                          </TableCell>
                        </>
                      ) : isGstInvoice && syncedInvoice.supply_type === 'interstate' ? (
                        <TableCell className="text-right text-xs tabular-nums">
                          <div>{formatCurrency(item.igst_amount ?? 0)}</div>
                          <div className="text-muted-foreground">@{item.igst_rate ?? 0}%</div>
                        </TableCell>
                      ) : null}
                      <TableCell className="text-right font-medium tabular-nums">{formatCurrency(lineTotal)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="flex justify-end">
            <div className="w-72 space-y-2 text-sm">
              {syncedInvoice.subtotal !== null && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal:</span>
                  <span>{formatCurrency(syncedInvoice.subtotal)}</span>
                </div>
              )}
              {Boolean(syncedInvoice.discount_amount) && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Discount:</span>
                  <span>-{formatCurrency(syncedInvoice.discount_amount ?? 0)}</span>
                </div>
              )}
              {isGstInvoice ? (
                <>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Taxable Value:</span>
                    <span>{formatCurrency(syncedInvoice.taxable_amount ?? 0)}</span>
                  </div>
                  {syncedInvoice.supply_type === 'intrastate' ? (
                    <>
                      <div className="flex justify-between text-muted-foreground">
                        <span>CGST:</span>
                        <span>{formatCurrency(syncedInvoice.cgst_amount ?? 0)}</span>
                      </div>
                      <div className="flex justify-between text-muted-foreground">
                        <span>SGST:</span>
                        <span>{formatCurrency(syncedInvoice.sgst_amount ?? 0)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between text-muted-foreground">
                      <span>IGST:</span>
                      <span>{formatCurrency(syncedInvoice.igst_amount ?? 0)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-muted-foreground">
                    <span>Total GST:</span>
                    <span>{formatCurrency(syncedInvoice.tax_amount ?? 0)}</span>
                  </div>
                </>
              ) : Boolean(syncedInvoice.tax_amount) ? (
                <div className="flex justify-between text-muted-foreground">
                  <span>Tax:</span>
                  <span>{formatCurrency(syncedInvoice.tax_amount ?? 0)}</span>
                </div>
              ) : null}
              <Separator />
              <div className="flex justify-between font-bold">
                <span>Total Amount:</span>
                <span>{formatCurrency(syncedInvoice.total_amount)}</span>
              </div>
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Amount Paid:</span>
                <span>{formatCurrency(syncedInvoice.amount_paid)}</span>
              </div>
              {syncedInvoice.balance_due > 0 && (
                <div className="flex justify-between text-xs font-semibold text-amber-700">
                  <span>Balance Due:</span>
                  <span>{formatCurrency(syncedInvoice.balance_due)}</span>
                </div>
              )}
            </div>
          </div>

          {isGstInvoice && hsnSummary.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                HSN/SAC Tax Summary
              </p>
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>HSN/SAC</TableHead>
                      <TableHead className="text-right">Taxable Value</TableHead>
                      {syncedInvoice.supply_type === 'intrastate' ? (
                        <>
                          <TableHead className="text-right">CGST</TableHead>
                          <TableHead className="text-right">SGST</TableHead>
                        </>
                      ) : (
                        <TableHead className="text-right">IGST</TableHead>
                      )}
                      <TableHead className="text-right">Total Tax</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {hsnSummary.map((row) => (
                      <TableRow key={`${row.hsn_code}-${row.tax_percent}`}>
                        <TableCell className="font-mono text-xs">{row.hsn_code}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">{formatCurrency(row.taxable_value)}</TableCell>
                        {syncedInvoice.supply_type === 'intrastate' ? (
                          <>
                            <TableCell className="text-right text-xs tabular-nums">
                              {formatCurrency(row.cgst_amount)} ({row.cgst_rate}%)
                            </TableCell>
                            <TableCell className="text-right text-xs tabular-nums">
                              {formatCurrency(row.sgst_amount)} ({row.sgst_rate}%)
                            </TableCell>
                          </>
                        ) : (
                          <TableCell className="text-right text-xs tabular-nums">
                            {formatCurrency(row.igst_amount)} ({row.igst_rate}%)
                          </TableCell>
                        )}
                        <TableCell className="text-right text-xs font-medium tabular-nums">
                          {formatCurrency(row.total_tax)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="text-[11px] text-muted-foreground">
                GST tax breakup only (calculation {syncedInvoice.tax_calculation_version ?? 'gst_v1'}). Does not include IRN, e-invoice QR code, or e-way bill details.
              </p>
            </div>
          ) : null}

          {syncedInvoice.notes ? (
            <p className="text-xs text-muted-foreground">
              <strong>Notes:</strong> {syncedInvoice.notes}
            </p>
          ) : null}
          <UpiPaymentQr
            upiId={merchantProfile?.upi_id}
            merchantName={syncedSellerName}
            balanceDue={syncedInvoice.balance_due}
            invoiceNumber={syncedInvoiceNumber}
          />
        </CardContent>
      </Card>
      {mismatchFields.length > 0 ? (
        <section
          className="rounded-md border border-amber-500 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100"
          role="alert"
        >
          <h2 className="font-semibold">Mismatch review required</h2>
          <p className="mt-1">Compare this official invoice with its saved offline receipt before confirming.</p>
          <ul className="mt-2 list-disc pl-5">
            {mismatchFields.map((field) => <li key={field}>{field}</li>)}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

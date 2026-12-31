'use client';

import { useQuery } from '@powersync/react';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import Link from 'next/link';
import {
  AlertTriangle,
  BarChart3,
  Box,
  Cloud,
  FileText,
  Plus,
  Receipt,
} from 'lucide-react';
import { OfflineSyncStatus } from './offline-sync-status';

type ItemRow = {
  id: string;
  name: string;
  unit: string | null;
  current_stock: number | null;
  purchase_price: number | null;
  sale_price: number | null;
  low_stock_threshold: number | null;
};

type PartyRow = {
  id: string;
  type: string;
  balance: number | null;
};

type InvoiceRow = {
  id: string;
  invoice_number: number;
  invoice_date: string;
  party_name: string;
  total_amount: number | null;
  amount_paid: number | null;
  balance_due: number | null;
  created_at: string | null;
};

type ExpenseRow = {
  id: string;
  amount: number | null;
  payment_status: string | null;
  payment_mode: string | null;
};

function localDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase() || '•';
}

export function UnifiedDashboard({ tenantId }: { tenantId: string }) {
  const items = useQuery<ItemRow>(
    `SELECT id, name, unit, current_stock, purchase_price, sale_price, low_stock_threshold
     FROM items
     WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId],
  );

  const parties = useQuery<PartyRow>(
    `SELECT id, type, balance
     FROM parties
     WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId],
  );

  const invoices = useQuery<InvoiceRow>(
    `SELECT id, invoice_number, invoice_date, party_name, total_amount, amount_paid, balance_due, created_at
     FROM invoices
     WHERE tenant_id = ? AND deleted_at IS NULL
     ORDER BY invoice_date DESC, created_at DESC, invoice_number DESC`,
    [tenantId],
  );

  const expenses = useQuery<ExpenseRow>(
    `SELECT id, amount, payment_status, payment_mode
     FROM expenses
     WHERE tenant_id = ? AND deleted_at IS NULL`,
    [tenantId],
  );

  const gstProfile = useQuery<{ gst_registered: number | boolean | null; gstin: string | null }>(
    `SELECT gst_registered, gstin
     FROM tenant_gst_profiles
     WHERE tenant_id = ?
     LIMIT 1`,
    [tenantId],
  );
  const hasGstConfigured = Boolean(
    gstProfile.data[0]?.gst_registered && gstProfile.data[0]?.gstin,
  );

  const isLoading = items.isLoading || parties.isLoading || invoices.isLoading || expenses.isLoading;
  const error = items.error || parties.error || invoices.error || expenses.error;
  const now = new Date();
  const monthStartDate = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEndDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const previousMonthStartDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousMonthEndDate = new Date(now.getFullYear(), now.getMonth(), 0);
  const monthStart = localDateString(monthStartDate);
  const monthEnd = localDateString(monthEndDate);
  const previousMonthStart = localDateString(previousMonthStartDate);
  const previousMonthEnd = localDateString(previousMonthEndDate);
  const monthlyInvoices = invoices.data.filter((inv) => inv.invoice_date >= monthStart && inv.invoice_date <= monthEnd);
  const previousMonthInvoices = invoices.data.filter(
    (inv) => inv.invoice_date >= previousMonthStart && inv.invoice_date <= previousMonthEnd,
  );
  const monthlySales = monthlyInvoices.reduce((sum, inv) => sum + Number(inv.total_amount ?? 0), 0);
  const previousMonthSales = previousMonthInvoices.reduce((sum, inv) => sum + Number(inv.total_amount ?? 0), 0);
  const monthlyChange = previousMonthSales > 0
    ? ((monthlySales - previousMonthSales) / previousMonthSales) * 100
    : null;

  const receivables = parties.data
    .filter((party) => Number(party.balance ?? 0) > 0)
    .reduce((sum, party) => sum + Number(party.balance ?? 0), 0);
  const payables = parties.data
    .filter((party) => Number(party.balance ?? 0) < 0)
    .reduce((sum, party) => sum + Math.abs(Number(party.balance ?? 0)), 0);
  const totalInflow = invoices.data.reduce((sum, invoice) => sum + Number(invoice.amount_paid ?? 0), 0);
  const totalOutflow = expenses.data
    .filter((expense) => expense.payment_status === 'paid' && ['cash', 'bank', 'upi'].includes(expense.payment_mode ?? ''))
    .reduce((sum, expense) => sum + Number(expense.amount ?? 0), 0);
  const cashInHand = totalInflow - totalOutflow;
  const stockValue = items.data.reduce(
    (sum, item) => sum + Number(item.current_stock ?? 0) * Number(item.purchase_price ?? 0),
    0,
  );
  const lowStockItems = items.data.filter((item) => {
    if (item.low_stock_threshold === null || item.low_stock_threshold === undefined) return false;
    return Number(item.current_stock ?? 0) <= Number(item.low_stock_threshold);
  });

  const dailySales = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + index);
    const dateKey = localDateString(date);
    return monthlyInvoices
      .filter((invoice) => invoice.invoice_date === dateKey)
      .reduce((sum, invoice) => sum + Number(invoice.total_amount ?? 0), 0);
  });
  const maxDailySales = Math.max(...dailySales, 0);
  const sparklinePoints = dailySales
    .map((value, index) => `${index * 12},${maxDailySales === 0 ? 23 : 23 - (value / maxDailySales) * 18}`)
    .join(' ');
  const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' })
    .format(now)
    .toUpperCase();

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-4 sm:px-6 sm:py-6">
      {error ? (
        <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          Could not read local dashboard data: {error.message}
        </div>
      ) : null}
      {isLoading ? (
        <p role="status" className="text-sm text-muted-foreground">Loading local dashboard data…</p>
      ) : null}

      <section className="rounded-2xl bg-gradient-to-br from-[#064E3B] via-[#065F46] to-[#047857] p-5 text-white shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold tracking-[0.16em] text-emerald-100/80">MONTHLY SALES ({monthLabel})</p>
            <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{formatCurrency(monthlySales)}</p>
            <span className="mt-2 inline-flex rounded-full bg-emerald-300/15 px-2 py-1 text-[10px] font-semibold text-emerald-100">
              {monthlyChange === null
                ? '— vs last month'
                : `${monthlyChange >= 0 ? '+' : ''}${monthlyChange.toFixed(1)}% ${monthlyChange >= 0 ? '↑' : '↓'}`}
            </span>
          </div>
          <svg
            aria-label="Sales over the last seven days"
            role="img"
            viewBox="0 0 72 28"
            className="mt-2 h-8 w-[72px] shrink-0 overflow-visible text-emerald-200"
          >
            <polyline
              points={sparklinePoints}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-white/15 pt-4 text-xs">
          <div>
            <p className="text-emerald-100/70">Cash-in-Hand</p>
            <p className="mt-1 font-semibold tabular-nums">{formatCurrency(cashInHand)}</p>
          </div>
          <div>
            <p className="text-emerald-100/70">Stock Value</p>
            <p className="mt-1 font-semibold tabular-nums">{formatCurrency(stockValue)}</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/15 pt-3 text-xs">
          <div>
            <p className="text-emerald-100/70">You&apos;ll Get</p>
            <p className="mt-1 font-semibold tabular-nums">{formatCurrency(receivables)}</p>
          </div>
          <div>
            <p className="text-emerald-100/70">You&apos;ll Give</p>
            <p className="mt-1 font-semibold tabular-nums">{formatCurrency(payables)}</p>
          </div>
        </div>
      </section>

      {!gstProfile.isLoading && !gstProfile.error && !hasGstConfigured ? (
        <Link
          href="/settings/gst"
          prefetch={false}
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm transition-colors hover:bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/50"
        >
          <span className="flex min-w-0 items-center gap-2.5 text-emerald-900 dark:text-emerald-200">
            <FileText className="h-4 w-4 shrink-0" />
            <span className="truncate font-medium">Set up GSTIN &amp; address to issue GST Tax Invoices</span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-emerald-700 underline dark:text-emerald-300">
            GST Settings
          </span>
        </Link>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <Link
          href="/sales/new"
          prefetch={false}
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 touch-manipulation"
        >
          <Plus className="h-5 w-5" />
          New Sale
        </Link>
        <Link
          href="/expenses"
          prefetch={false}
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 touch-manipulation"
        >
          <Receipt className="h-5 w-5 text-slate-500" />
          Expense
        </Link>
        <Link
          href="/items"
          prefetch={false}
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 touch-manipulation"
        >
          <Box className="h-5 w-5 text-slate-500" />
          Stock Adjust
        </Link>
        <Link
          href="/reports"
          prefetch={false}
          className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 touch-manipulation"
        >
          <BarChart3 className="h-5 w-5 text-slate-500" />
          Reports
        </Link>
      </div>

      {!gstProfile.isLoading && !gstProfile.error && !hasGstConfigured ? (
        <Link
          href="/settings/gst"
          prefetch={false}
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm transition-colors hover:bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30 dark:hover:bg-emerald-950/50"
        >
          <span className="flex min-w-0 items-center gap-2.5 text-emerald-900 dark:text-emerald-200">
            <FileText className="h-4 w-4 shrink-0" />
            <span className="truncate font-medium">Set up GSTIN &amp; address to issue GST Tax Invoices</span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-emerald-700 underline dark:text-emerald-300">
            GST Settings
          </span>
        </Link>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <Card className="rounded-2xl border-slate-200 shadow-none">
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <h2 className="text-xs font-semibold text-slate-800">Low Stock Alert</h2>
            </div>
            <Badge variant="secondary" className="mt-3 max-w-full whitespace-normal bg-amber-100 px-2 py-1 text-[10px] leading-tight text-amber-800">
              {lowStockItems.length === 0
                ? 'No items need restocking'
                : lowStockItems.length === 1
                  ? '1 item needs restocking'
                  : `${lowStockItems.length} items need restocking`}
            </Badge>
            <p className="mt-2 truncate text-[11px] text-slate-500">
              {lowStockItems[0]
                ? `${lowStockItems[0].name} · ${lowStockItems[0].current_stock ?? 0} ${lowStockItems[0].unit ?? ''}`
                : 'No items currently need restocking'}
            </p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-slate-200 shadow-none">
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 shrink-0 text-emerald-700" />
              <h2 className="text-xs font-semibold text-slate-800">Offline Sync Status</h2>
            </div>
            <OfflineSyncStatus compact salesCount={invoices.data.length} />
          </CardContent>
        </Card>
      </div>

      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Recent Transactions</h2>
          <Link href="/sales" prefetch={false} className="shrink-0 text-xs font-semibold text-emerald-700 touch-manipulation">
            View All ({invoices.data.length}) →
          </Link>
        </div>
        <Card className="overflow-hidden rounded-2xl border-slate-200 shadow-none">
          <CardContent className="p-0">
            {invoices.data.length === 0 ? (
              <p className="px-4 py-5 text-sm text-muted-foreground">No recent transactions.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {invoices.data.slice(0, 5).map((invoice) => {
                  const total = Number(invoice.total_amount ?? 0);
                  const paid = Number(invoice.amount_paid ?? 0);
                  const due = Number(invoice.balance_due ?? 0);
                  const isPaid = (due <= 0 && total > 0) || total === 0;
                  const statusText = isPaid ? 'Paid' : paid > 0 && due > 0 ? 'Partial' : 'Unpaid';

                  return (
                    <Link
                      key={invoice.id}
                      href={`/sales/${invoice.id}`}
                      prefetch={false}
                      className="flex min-h-[72px] items-center gap-3 px-4 py-3 hover:bg-slate-50 touch-manipulation"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">
                        {initials(invoice.party_name)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-800">
                          #{invoice.invoice_number} · {invoice.party_name}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {invoice.created_at ? formatDateTime(invoice.created_at) : formatDate(invoice.invoice_date)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <p className="text-sm font-bold text-slate-900 tabular-nums">{formatCurrency(total)}</p>
                        <Badge
                          variant={isPaid ? 'default' : statusText === 'Partial' ? 'secondary' : 'destructive'}
                          className={`h-5 px-2 text-[10px] ${isPaid ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100' : ''}`}
                        >
                          {statusText}
                        </Badge>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

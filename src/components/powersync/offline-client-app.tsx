'use client';

import { useEffect, useState } from 'react';
import {
  ChartNoAxesCombined,
  FileBarChart,
  Home,
  Package,
  Receipt,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useStatus, useSyncStream } from '@powersync/react';
import { Button } from '@/components/ui/button';
import { OfflineExpenses } from '@/components/expenses/offline-expenses';
import { OfflineItemDetail } from '@/components/items/offline-item-detail';
import { OfflineItems } from '@/components/items/offline-items';
import { OfflinePartyDetail } from '@/components/parties/offline-party-detail';
import { OfflineParties } from '@/components/parties/offline-parties';
import { OfflineReports } from '@/components/reports/offline-reports';
import { OfflineInvoiceDetail } from '@/components/sales/offline-invoice-detail';
import { OfflineSales } from '@/components/sales/offline-sales';
import { InvoiceForm } from '@/components/sales/invoice-form';
import { OfflineWorkspace } from './offline-workspace';
import { OfflineSyncHub } from './offline-sync-hub';
import { DashboardTenantShell } from './dashboard-tenant-shell';
import { useOfflineScreenMode } from './dashboard-screen-preloader';
import { SyncModeToggle } from './sync-mode-toggle';

const navigation = [
  { path: '/', label: 'Home', icon: Home },
  { path: '/items', label: 'Items', icon: Package },
  { path: '/parties', label: 'Parties', icon: Users },
  { path: '/sales', label: 'Sales', icon: Receipt },
  { path: '/expenses', label: 'Expenses', icon: ChartNoAxesCombined },
  { path: '/reports', label: 'Reports', icon: FileBarChart },
  { path: '/sync', label: 'Sync', icon: RefreshCw },
] as const;

function readRequestedRoute() {
  const route = new URLSearchParams(window.location.search).get('route');
  return route?.startsWith('/') ? route : '/';
}

function OfflineCoreScreens({ tenantId }: { tenantId: string }) {
  const [route, setRoute] = useState('/');
  const isOfflineMode = useOfflineScreenMode();
  const streamStatus = useSyncStream({
    name: 'tenant_data',
    parameters: { tenant_id: tenantId },
  });
  const syncStatus = useStatus();
  const pathname = route.split('?')[0];
  const itemMatch = /^\/items\/([^/]+)$/.exec(pathname);
  const partyMatch = /^\/parties\/([^/]+)$/.exec(pathname);
  const invoiceMatch = /^\/sales\/([^/]+)$/.exec(pathname);
  const reportType = pathname.startsWith('/reports/')
    ? pathname.slice('/reports/'.length)
    : 'hub';

  useEffect(() => {
    const syncRoute = () => setRoute(readRequestedRoute());
    syncRoute();
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, []);

  const navigate = (nextRoute: string) => {
    const url = new URL('/offline', window.location.origin);
    url.searchParams.set('route', nextRoute);
    window.history.pushState(null, '', `${url.pathname}${url.search}`);
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const activePath = pathname.startsWith('/reports')
    ? '/reports'
    : pathname.startsWith('/sync')
      ? '/sync'
      : pathname.startsWith('/items')
        ? '/items'
        : pathname.startsWith('/parties')
          ? '/parties'
          : pathname.startsWith('/sales')
            ? '/sales'
            : pathname.startsWith('/expenses')
              ? '/expenses'
              : '/';
  const hasSynced = streamStatus?.subscription.hasSynced === true;
  const downloadFraction = streamStatus?.progress?.downloadedFraction;
  const downloadPercentage = typeof downloadFraction === 'number'
    ? Math.round(Math.max(0, Math.min(1, downloadFraction)) * 100)
    : null;
  const showDataProgress = !hasSynced || syncStatus.downloading;
  const dataProgressMessage = syncStatus.downloadError?.message
    ? `Sync issue: ${syncStatus.downloadError.message}`
    : hasSynced
      ? 'Refreshing tenant data on this device…'
      : !isOfflineMode
        ? `Preparing tenant data… ${downloadPercentage ?? 0}%`
        : 'Tenant data is not fully synced on this device.';

  let screen;
  if (itemMatch) {
    screen = <OfflineItemDetail tenantId={tenantId} itemId={decodeURIComponent(itemMatch[1])} onBack={() => navigate('/items')} />;
  } else if (partyMatch) {
    screen = (
      <OfflinePartyDetail
        tenantId={tenantId}
        partyId={decodeURIComponent(partyMatch[1])}
        onBack={() => navigate('/parties')}
        onSelectInvoice={(id) => navigate(`/sales/${id}`)}
      />
    );
  } else if (invoiceMatch && pathname !== '/sales/new') {
    screen = <OfflineInvoiceDetail tenantId={tenantId} invoiceId={decodeURIComponent(invoiceMatch[1])} onBack={() => navigate('/sales')} />;
  } else if (pathname === '/items') {
    screen = <OfflineItems tenantId={tenantId} onSelectItem={(id) => navigate(`/items/${id}`)} />;
  } else if (pathname === '/parties') {
    screen = <OfflineParties tenantId={tenantId} onSelectParty={(id) => navigate(`/parties/${id}`)} />;
  } else if (pathname === '/sales') {
    screen = <OfflineSales tenantId={tenantId} onSelectInvoice={(id) => navigate(`/sales/${id}`)} onNewSale={() => navigate('/sales/new')} />;
  } else if (pathname === '/sales/new') {
    screen = <InvoiceForm itemLookupTenantId={tenantId} onSuccess={(id) => navigate(`/sales/${id}`)} />;
  } else if (pathname === '/expenses') {
    screen = <OfflineExpenses tenantId={tenantId} />;
  } else if (pathname === '/sync') {
    screen = <OfflineSyncHub tenantId={tenantId} />;
  } else if (pathname === '/reports' || pathname.startsWith('/reports/')) {
    const validReportType = ['sales', 'stock', 'parties', 'expenses'].includes(reportType)
      ? reportType as 'sales' | 'stock' | 'parties' | 'expenses'
      : 'hub';
    screen = <OfflineReports tenantId={tenantId} reportType={validReportType} onNavigate={navigate} />;
  } else if (pathname === '/') {
    screen = <OfflineWorkspace tenantId={tenantId} onNavigate={navigate} />;
  } else {
    screen = (
      <section className="space-y-3 rounded-md border p-5" role="status">
        <h1 className="text-lg font-semibold">This screen is not available offline</h1>
        <p className="text-sm text-muted-foreground">Team, Logs, Admin, and unsupported routes require an internet connection.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => navigate('/')}>Open workspace</Button>
          <Button type="button" onClick={() => window.location.assign(route)}>Retry online</Button>
        </div>
      </section>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-3 py-3 sm:px-6">
          <div>
            <p className="text-sm font-semibold">Bill · Eatera Foods</p>
            <p className="text-xs text-muted-foreground">
              {isOfflineMode ? 'Local workspace' : 'Local-first workspace'} · available data stays on this device
            </p>
          </div>
          <div className="flex items-center gap-2">
            <SyncModeToggle />
            <span className="rounded-sm border px-2 py-1 text-xs" role="status">
              {isOfflineMode ? 'Offline' : 'Online'}
            </span>
          </div>
        </div>
        <nav aria-label="Offline workspace" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-2 pb-2 sm:px-5">
          {navigation.map(({ path, label, icon: Icon }) => (
            <Button
              key={path}
              type="button"
              size="sm"
              variant={activePath === path ? 'secondary' : 'ghost'}
              className="shrink-0 gap-1.5"
              aria-current={activePath === path ? 'page' : undefined}
              onClick={() => navigate(path)}
            >
              <Icon className="h-4 w-4" />
              {label}
            </Button>
          ))}
        </nav>
      </header>
      {showDataProgress ? (
        <div className="border-b px-3 py-1.5 sm:px-6" aria-live="polite">
          <div
            role="progressbar"
            aria-label="Preparing tenant data for offline use"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={dataProgressMessage}
            {...(downloadPercentage === null ? {} : { 'aria-valuenow': downloadPercentage })}
            className="h-1 overflow-hidden rounded-sm bg-muted"
          >
            <div
              className={`h-full bg-primary transition-[width] duration-300 ${
                downloadPercentage === null && syncStatus.downloading ? 'w-2/5 animate-pulse' : ''
              }`}
              style={{ width: downloadPercentage === null ? (syncStatus.downloading ? undefined : '0%') : `${downloadPercentage}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{dataProgressMessage}</p>
        </div>
      ) : null}
      <main className="mx-auto max-w-6xl px-3 py-5 pb-24 sm:px-6">
        {screen}
      </main>
    </div>
  );
}

export function OfflineClientApp() {
  return (
    <DashboardTenantShell>
      {(tenantId) => <OfflineCoreScreens tenantId={tenantId} />}
    </DashboardTenantShell>
  );
}
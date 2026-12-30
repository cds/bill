'use client';

import { useSyncStream, useStatus } from '@powersync/react';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardTenantShell } from './dashboard-tenant-shell';
import { getSyncMode, subscribeSyncMode } from '@/lib/powersync/sync-mode';

const OFFLINE_CACHE_NAME = 'bill-app-shell-v8';

const OFFLINE_PRIORITY_ROUTES = [
  '/',
  '/items',
  '/sales',
  '/sales/new',
  '/parties',
  '/expenses',
  '/sync',
  '/reports',
  '/reports/sales',
  '/reports/stock',
  '/reports/parties',
  '/reports/expenses',
] as const;

function subscribeToNetwork(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function getNetworkStatus() {
  return navigator.onLine;
}

export function useOfflineScreenMode() {
  const syncMode = useSyncExternalStore(subscribeSyncMode, getSyncMode, () => 'online');
  const isOnline = useSyncExternalStore(subscribeToNetwork, getNetworkStatus, () => true);
  return syncMode === 'local' || !isOnline;
}

export function DashboardScreenPreloader({ tenantId }: { tenantId: string }) {
  const streamStatus = useSyncStream({
    name: 'tenant_data',
    parameters: { tenant_id: tenantId },
  });
  const status = useStatus();
  const syncMode = useSyncExternalStore(subscribeSyncMode, getSyncMode, () => 'online');
  const isOnline = useSyncExternalStore(subscribeToNetwork, getNetworkStatus, () => false);
  const router = useRouter();
  const [offlineShellReady, setOfflineShellReady] = useState(false);
  const [offlineShellError, setOfflineShellError] = useState<string | null>(null);
  const [prefetchProgress, setPrefetchProgress] = useState(0);

  useEffect(() => {
    if (!isOnline || syncMode !== 'online') return;

    let active = true;
    for (const route of OFFLINE_PRIORITY_ROUTES) {
      router.prefetch(route);
    }
    window.queueMicrotask(() => {
      if (active) setPrefetchProgress(OFFLINE_PRIORITY_ROUTES.length);
    });

    return () => {
      active = false;
    };
  }, [isOnline, router, syncMode]);

  useEffect(() => {
    let active = true;
    if (!('serviceWorker' in navigator) || !('caches' in window)) {
      window.queueMicrotask(() => {
        if (active) setOfflineShellError('Offline app storage is not supported in this browser.');
      });
      return () => {
        active = false;
      };
    }

    void navigator.serviceWorker.ready
      .then(async () => {
        const cache = await window.caches.open(OFFLINE_CACHE_NAME);
        const cachedEntry = await cache.match('/offline');
        if (!cachedEntry) throw new Error('Offline app entry has not been cached on this device.');
        if (active) {
          setOfflineShellReady(true);
          setOfflineShellError(null);
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setOfflineShellError(cause instanceof Error ? cause.message : String(cause));
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const dataReady = streamStatus?.subscription.hasSynced === true;
  const priorityRoutesReady = prefetchProgress === OFFLINE_PRIORITY_ROUTES.length;
  if (offlineShellReady && dataReady && priorityRoutesReady) {
    return (
      <p className="border-b px-4 py-1.5 text-[11px] leading-4 text-muted-foreground" role="status">
        Offline core screens and tenant data are ready
      </p>
    );
  }

  const fraction = streamStatus?.progress?.downloadedFraction;
  const dataPercentage = typeof fraction === 'number'
    ? Math.round(Math.max(0, Math.min(1, fraction)) * 100)
    : dataReady ? 100 : null;
  const canDownload = isOnline && syncMode === 'online';
  const message = status.downloadError
      ? 'Could not prepare offline screens. Check your connection and sync status.'
      : !offlineShellReady && !isOnline
        ? 'The offline app shell is not cached on this device. Reconnect to prepare it.'
      : offlineShellError
        ? offlineShellError
        : !offlineShellReady
          ? isOnline
            ? 'Preparing the offline app shell and screen assets…'
            : 'The offline app shell is not cached on this device. Reconnect to prepare it.'
      : !isOnline
        ? 'The offline app shell is ready, but tenant data is not fully synced yet.'
        : syncMode === 'local'
          ? 'Sync is paused. Enable online sync to prepare tenant data.'
          : !priorityRoutesReady
            ? `Preparing tenant data… ${dataPercentage ?? 0}% · Prefetching priority routes… ${prefetchProgress}/${OFFLINE_PRIORITY_ROUTES.length}`
            : `Preparing tenant data… ${dataPercentage ?? 0}%`;

  return (
    <div className="border-b px-4 py-1.5" aria-live="polite">
      <div
        role="progressbar"
        aria-label="Preparing offline app shell"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={offlineShellReady ? 'Offline app shell cached' : 'Caching offline app shell'}
        aria-valuenow={offlineShellReady ? 100 : 0}
        className="h-1 overflow-hidden rounded-sm bg-muted"
      >
        <div
          className="h-full bg-primary transition-[width] duration-300"
          style={{ width: offlineShellReady ? '100%' : '0%' }}
        />
      </div>
      <div
        role="progressbar"
        aria-label="Prefetching priority offline routes"
        aria-valuemin={0}
        aria-valuemax={OFFLINE_PRIORITY_ROUTES.length}
        aria-valuetext={`${prefetchProgress} of ${OFFLINE_PRIORITY_ROUTES.length} priority routes queued`}
        aria-valuenow={prefetchProgress}
        className="mt-1 h-1 overflow-hidden rounded-sm bg-muted"
      >
        <div
          className="h-full bg-primary transition-[width] duration-300"
          style={{ width: `${(prefetchProgress / OFFLINE_PRIORITY_ROUTES.length) * 100}%` }}
        />
      </div>
      <div
        role="progressbar"
        aria-label="Preparing tenant data for offline use"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={dataPercentage === null ? 'Waiting for tenant data sync' : `${dataPercentage}% synced`}
        {...(dataPercentage === null ? {} : { 'aria-valuenow': dataPercentage })}
        className="mt-1 h-1 overflow-hidden rounded-sm bg-muted"
      >
        <div
          className={`h-full bg-primary transition-[width] duration-300 ${
            dataPercentage === null && canDownload ? 'w-2/5 animate-pulse' : ''
          }`}
          style={{ width: dataPercentage === null ? (canDownload ? undefined : '0%') : `${dataPercentage}%` }}
        />
      </div>
      <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{message}</p>
    </div>
  );
}

export function DashboardScreenFrame({ tenantId, children }: { tenantId: string; children: ReactNode }) {
  const isOfflineMode = useOfflineScreenMode();
  const status = useStatus();

  useEffect(() => {
    document.body.dataset.offlineMode = isOfflineMode ? 'true' : 'false';
    return () => {
      delete document.body.dataset.offlineMode;
    };
  }, [isOfflineMode]);

  return (
    <div
      data-offline-mode={isOfflineMode ? 'true' : 'false'}
      className={isOfflineMode ? 'min-h-full bg-slate-100 text-slate-900 transition-colors dark:bg-slate-900/60 dark:text-slate-100' : 'min-h-full'}
    >
      <div className="flex min-h-9 items-center justify-between gap-2 border-b border-slate-200 bg-white/80 px-4 py-2 text-[11px] text-slate-600 sm:px-6">
        <p className="min-w-0 truncate">
          <span className={status.hasSynced ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
            {status.hasSynced ? '✓ Synced to local device' : 'Preparing local device data'}
          </span>
          <span className="hidden sm:inline">
            {status.hasSynced ? ' · Offline core screens ready' : ' · Waiting for initial sync'}
          </span>
        </p>
        <p className="shrink-0 text-[10px] text-slate-500">
          Last sync: {status.lastSyncedAt ? status.lastSyncedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'}
        </p>
      </div>
      <DashboardScreenPreloader tenantId={tenantId} />
      {children}
    </div>
  );
}

export function DashboardPowerSyncShell({
  initialTenantId,
  children,
}: {
  initialTenantId?: string | null;
  children: ReactNode;
}) {
  return (
    <DashboardTenantShell initialTenantId={initialTenantId}>
      {(tenantId) => (
        <DashboardScreenFrame tenantId={tenantId}>{children}</DashboardScreenFrame>
      )}
    </DashboardTenantShell>
  );
}
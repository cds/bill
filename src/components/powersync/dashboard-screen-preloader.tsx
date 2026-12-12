'use client';

import { useSyncStream, useStatus } from '@powersync/react';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardTenantShell } from './dashboard-tenant-shell';
import { getSyncMode, subscribeSyncMode } from '@/lib/powersync/sync-mode';

export const OFFLINE_PRELOAD_ROUTES = [
  '/',
  '/items',
  '/sales',
  '/sales/new',
  '/parties',
  '/expenses',
  '/reports',
  '/reports/sales',
  '/reports/stock',
  '/reports/parties',
  '/reports/expenses',
  '/team',
  '/logs',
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
  const router = useRouter();
  const streamStatus = useSyncStream({
    name: 'tenant_data',
    parameters: { tenant_id: tenantId },
  });
  const status = useStatus();
  const syncMode = useSyncExternalStore(subscribeSyncMode, getSyncMode, () => 'online');
  const isOnline = useSyncExternalStore(subscribeToNetwork, getNetworkStatus, () => false);
  const [preloadedRoutes, setPreloadedRoutes] = useState(0);
  const [showReady, setShowReady] = useState(false);

  useEffect(() => {
    for (const route of OFFLINE_PRELOAD_ROUTES) {
      try {
        router.prefetch(route);
      } catch {
        // Continue preloading the remaining routes.
      }
      window.queueMicrotask(() => {
        setPreloadedRoutes((current) => Math.min(current + 1, OFFLINE_PRELOAD_ROUTES.length));
      });
    }
  }, [router]);

  useEffect(() => {
    if (!streamStatus?.subscription.hasSynced || preloadedRoutes !== OFFLINE_PRELOAD_ROUTES.length) return;
    window.queueMicrotask(() => setShowReady(true));
    const timeout = window.setTimeout(() => setShowReady(false), 2200);
    return () => window.clearTimeout(timeout);
  }, [preloadedRoutes, streamStatus?.subscription.hasSynced]);

  if (streamStatus?.subscription.hasSynced && preloadedRoutes === OFFLINE_PRELOAD_ROUTES.length && !showReady) return null;

  const fraction = streamStatus?.progress?.downloadedFraction;
  const dataPercentage = typeof fraction === 'number' ? fraction * 100 : null;
  const routePercentage = (preloadedRoutes / OFFLINE_PRELOAD_ROUTES.length) * 100;
  const percentage = streamStatus?.subscription.hasSynced && preloadedRoutes === OFFLINE_PRELOAD_ROUTES.length
    ? 100
    : dataPercentage === null
      ? Math.round(routePercentage * 0.35)
      : Math.round(Math.min(100, dataPercentage * 0.7 + routePercentage * 0.3));
  const canDownload = isOnline && syncMode === 'online';
  const message = streamStatus?.subscription.hasSynced && preloadedRoutes === OFFLINE_PRELOAD_ROUTES.length
    ? 'Offline screens ready'
    : status.downloadError
      ? 'Could not prepare offline screens. Check your connection and sync status.'
      : !isOnline
        ? 'Offline screens are not fully prepared on this device yet.'
        : syncMode === 'local'
          ? 'Sync is paused. Enable online sync to prepare offline screens.'
          : `Preparing offline screens… ${percentage}%`;

  return (
    <div className="border-b px-4 py-1.5" aria-live="polite">
      <div
        role="progressbar"
        aria-label="Preparing dashboard data for offline use"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={message}
        aria-valuenow={percentage}
        className="h-1 overflow-hidden rounded-sm bg-muted"
      >
        <div
          className={`h-full bg-primary transition-[width] duration-300 ${
            percentage === null && canDownload ? 'w-2/5 animate-pulse' : ''
          }`}
          style={{ width: percentage === null ? (canDownload ? undefined : '0%') : `${percentage}%` }}
        />
      </div>
      <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{message}</p>
    </div>
  );
}

export function DashboardScreenFrame({ tenantId, children }: { tenantId: string; children: ReactNode }) {
  const isOfflineMode = useOfflineScreenMode();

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
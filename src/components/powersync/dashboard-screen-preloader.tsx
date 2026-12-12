'use client';

import { useSyncStream, useStatus } from '@powersync/react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { DashboardTenantShell } from './dashboard-tenant-shell';
import { getSyncMode, subscribeSyncMode } from '@/lib/powersync/sync-mode';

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

export function DashboardScreenPreloader({ tenantId }: { tenantId: string }) {
  const streamStatus = useSyncStream({
    name: 'tenant_data',
    parameters: { tenant_id: tenantId },
  });
  const status = useStatus();
  const syncMode = useSyncExternalStore(subscribeSyncMode, getSyncMode, () => 'local');
  const isOnline = useSyncExternalStore(subscribeToNetwork, getNetworkStatus, () => false);

  if (streamStatus?.subscription.hasSynced) return null;

  const fraction = streamStatus?.progress?.downloadedFraction;
  const percentage = typeof fraction === 'number' ? Math.round(fraction * 100) : null;
  const canDownload = isOnline && syncMode === 'online';
  const message = status.downloadError
    ? 'Could not prepare offline screens. Check your connection and sync status.'
    : !isOnline
      ? 'Offline screens are not fully prepared on this device yet.'
      : syncMode === 'local'
        ? 'Sync is paused. Enable online sync to prepare offline screens.'
        : percentage === null
          ? 'Preparing offline screens…'
          : `Preparing offline screens… ${percentage}%`;

  return (
    <div className="border-b px-4 py-1.5" aria-live="polite">
      <div
        role="progressbar"
        aria-label="Preparing dashboard data for offline use"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={message}
        {...(percentage === null ? {} : { 'aria-valuenow': percentage })}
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
        <>
          <DashboardScreenPreloader tenantId={tenantId} />
          {children}
        </>
      )}
    </DashboardTenantShell>
  );
}
'use client';

import { useSyncExternalStore } from 'react';
import { buttonVariants } from '@/components/ui/button';
import { setSyncMode } from '@/lib/powersync/sync-mode';
import { SyncModeToggle } from './sync-mode-toggle';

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

export function OfflineAppActions() {
  const isNetworkOnline = useSyncExternalStore(subscribeToNetwork, getNetworkStatus, () => false);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {isNetworkOnline ? (
        // Full navigation loads the current dashboard instead of retaining the cached offline shell.
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a
          href="/"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          onClick={() => setSyncMode('online')}
        >
          Go to online app
        </a>
      ) : null}
      <SyncModeToggle />
      <span className="rounded-sm border px-2 py-1 text-xs" role="status" aria-label="Network status">
        {isNetworkOnline ? 'Online' : 'Offline'}
      </span>
    </div>
  );
}

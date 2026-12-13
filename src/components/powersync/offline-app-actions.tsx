'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';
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
    <div className="flex items-center gap-2">
      <SyncModeToggle />
      {isNetworkOnline ? (
        <Link
          href="/"
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
        >
          Go to online app
        </Link>
      ) : null}
      <span className="rounded-sm border px-2 py-1 text-xs" role="status" aria-label="Network status">
        {isNetworkOnline ? 'Online' : 'Offline'}
      </span>
    </div>
  );
}

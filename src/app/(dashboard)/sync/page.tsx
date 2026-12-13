import { headers } from 'next/headers';
import { OfflineSyncHub } from '@/components/powersync/offline-sync-hub';

export default async function OfflineSyncPage() {
  const headerStore = await headers();
  const tenantId = headerStore.get('x-tenant-id');

  if (!tenantId) {
    return (
      <section className="p-6" role="alert">
        Sync verification requires an active tenant workspace.
      </section>
    );
  }

  return <OfflineSyncHub tenantId={tenantId} />;
}

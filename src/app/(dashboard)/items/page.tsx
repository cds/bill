import { headers } from 'next/headers';
import { ItemsDashboardPage } from './items-dashboard-page';

export default async function ItemsPage() {
  const headerStore = await headers();
  const tenantId = headerStore.get('x-tenant-id');

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
      <ItemsDashboardPage initialTenantId={tenantId} />
    </div>
  );
}

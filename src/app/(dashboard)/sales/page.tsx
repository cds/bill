import { headers } from 'next/headers';
import { SalesPageClient } from './sales-page-client';

export default async function SalesPage() {
  const headerStore = await headers();
  const tenantId = headerStore.get('x-tenant-id');

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
      <SalesPageClient initialTenantId={tenantId} />
    </div>
  );
}

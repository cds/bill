import { headers } from 'next/headers';
import { NewSalePageClient } from './new-sale-page-client';

export default async function NewSalePage() {
  const headerStore = await headers();
  const tenantId = headerStore.get('x-tenant-id');

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
      <NewSalePageClient initialTenantId={tenantId} />
    </div>
  );
}

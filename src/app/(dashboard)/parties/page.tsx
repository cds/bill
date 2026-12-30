import { headers } from 'next/headers';
import { PartiesPageClient } from './parties-page-client';

export const metadata = {
  title: 'Parties',
};

export default async function PartiesPage() {
  const headerStore = await headers();
  const tenantId = headerStore.get('x-tenant-id');

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
      <PartiesPageClient initialTenantId={tenantId} />
    </div>
  );
}

import { headers } from 'next/headers';
import { ItemDetailPageClient } from './item-detail-page-client';

export default async function ItemDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const headerStore = await headers();
  const tenantId = headerStore.get('x-tenant-id');

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
      <ItemDetailPageClient initialTenantId={tenantId} itemId={id} />
    </div>
  );
}

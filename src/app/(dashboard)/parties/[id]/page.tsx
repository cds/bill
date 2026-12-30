import { headers } from 'next/headers';
import { PartyDetailPageClient } from './party-detail-page-client';

export default async function PartyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const headerStore = await headers();
  const tenantId = headerStore.get('x-tenant-id');

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
      <PartyDetailPageClient initialTenantId={tenantId} partyId={id} />
    </div>
  );
}

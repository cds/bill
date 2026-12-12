import { headers } from 'next/headers';
import { OfflineReportsScreen } from '@/components/reports/offline-reports-screen';

export default async function StockReportPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string; end?: string }>;
}) {
  await searchParams;
  const requestHeaders = await headers();
  const tenantId = requestHeaders.get("x-tenant-id");

  return <OfflineReportsScreen initialTenantId={tenantId} reportType="stock" />;
}

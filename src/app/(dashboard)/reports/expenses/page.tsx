import { headers } from 'next/headers';
import { OfflineReportsScreen } from '@/components/reports/offline-reports-screen';

export default async function ExpensesReportPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  await searchParams;
  const requestHeaders = await headers();
  const tenantId = requestHeaders.get('x-tenant-id');

  return <OfflineReportsScreen initialTenantId={tenantId} reportType="expenses" />;
}

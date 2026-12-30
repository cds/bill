'use client';

import { useRouter } from 'next/navigation';
import { DashboardTenantShell } from '@/components/powersync/dashboard-tenant-shell';
import { OfflineReports } from './offline-reports';

export function OfflineReportsScreen({
  initialTenantId,
  reportType,
}: {
  initialTenantId?: string | null;
  reportType: 'hub' | 'sales' | 'stock' | 'parties' | 'expenses';
}) {
  const router = useRouter();

  return (
    <DashboardTenantShell initialTenantId={initialTenantId}>
      {(tenantId) => (
        <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
          <OfflineReports
            tenantId={tenantId}
            reportType={reportType}
            onNavigate={(path) => router.push(path)}
          />
        </div>
      )}
    </DashboardTenantShell>
  );
}

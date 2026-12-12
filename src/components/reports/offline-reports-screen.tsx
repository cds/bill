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
        <div className="px-4 sm:px-6 py-4">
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

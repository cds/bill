import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/shared/page-header';
import { DataManagementClient } from '@/components/settings/data-management-client';

export default async function DataSettingsPage() {
  const requestHeaders = await headers();
  const tenantId = requestHeaders.get('x-tenant-id');
  const tenantRole = requestHeaders.get('x-tenant-role');
  const systemRole = requestHeaders.get('x-system-role');

  if (!tenantId || (tenantRole !== 'tenant_admin' && systemRole !== 'super_admin')) {
    redirect('/');
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-4 sm:px-6 sm:py-6">
      <PageHeader
        title="Data import & backup"
        description="Move your item and party lists into Bill, or download a tenant-scoped backup of your business records."
      />
      <DataManagementClient />
    </div>
  );
}

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { PageHeader } from '@/components/shared/page-header';
import { GstProfileForm } from '@/components/settings/gst-profile-form';
import type { TenantGstProfile } from '@/lib/supabase/types';

export const dynamic = 'force-dynamic';

export default async function GstSettingsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const headerStore = await headers();
  const tenantId = headerStore.get('x-tenant-id');
  const tenantRole = headerStore.get('x-tenant-role');
  const systemRole = headerStore.get('x-system-role');
  const canEdit = tenantRole === 'tenant_admin' || systemRole === 'super_admin';

  if (!tenantId) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Select a business tenant to view GST settings.
      </div>
    );
  }

  const { data: profile, error } = await supabase
    .from('tenant_gst_profiles')
    .select('*')
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (error) {
    console.error('Failed to load tenant GST profile:', error);
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-4 sm:px-6 sm:py-6">
      <PageHeader
        title="GST Settings"
        description="Configure your business GSTIN and registered address for tax invoices."
      />
      <GstProfileForm
        initialProfile={(profile as TenantGstProfile | null) ?? null}
        canEdit={canEdit}
      />
    </div>
  );
}

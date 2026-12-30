'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Package, Users, ShoppingCart, LayoutDashboard, Receipt, LogOut, Shield, Settings, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { TenantSwitcher } from '@/components/layout/tenant-switcher';
import { ConnectionStatus } from '@/components/layout/connection-status';
import { MobileMoreMenu } from '@/components/layout/mobile-more-menu';

type TenantOption = { id: string; name: string };

export function AppHeader({
  userRole,
  systemRole,
  tenants = [],
  selectedTenantId,
}: {
  userRole?: string;
  systemRole?: string;
  tenants?: TenantOption[];
  selectedTenantId?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const handleSignOut = async () => {
    const { error } = await createClient().auth.signOut();
    if (error) {
      toast.error('Failed to sign out');
    } else {
      toast.success('Signed out successfully');
      router.push('/login');
      router.refresh();
    }
  };

  const desktopNavItems = [
    { href: '/', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/items', label: 'Items', icon: Package },
    { href: '/sales', label: 'Sales', icon: ShoppingCart },
    { href: '/parties', label: 'Parties', icon: Users },
    { href: '/expenses', label: 'Expenses', icon: Receipt },
    { href: '/reports', label: 'Reports', icon: Receipt },
    { href: '/sync', label: 'Offline Sync', icon: RefreshCw },
  ];

  if (userRole === 'tenant_admin') {
    desktopNavItems.push({ href: '/team', label: 'Team', icon: Shield });
    desktopNavItems.push({ href: '/logs', label: 'Logs', icon: Shield });
  }

  if (systemRole === 'super_admin') {
    desktopNavItems.push({ href: '/admin', label: 'Admin Panel', icon: Settings });
  }

  return (
    <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 print:hidden">
      <div className="flex h-14 items-center justify-between px-3 sm:h-14 sm:px-6">
        <div className="flex min-w-0 items-center">
          <Link href="/" className="flex shrink-0 items-center gap-2 sm:mr-4">
            <div className="rounded-lg bg-primary p-1.5">
              <Package className="h-5 w-5 text-primary-foreground" />
            </div>
            <span className="hidden font-bold text-lg sm:inline-block">Eatera Foods</span>
          </Link>

          <div className="min-w-0 sm:hidden">
            {systemRole === 'super_admin' && tenants.length > 0 && selectedTenantId ? (
              <TenantSwitcher tenants={tenants} selectedTenantId={selectedTenantId} compact />
            ) : (
              <span className="block truncate text-sm font-bold">Eatera Foods</span>
            )}
            <span className="block max-w-[190px] truncate text-[10px] leading-3 text-slate-500">
              {systemRole === 'super_admin'
                ? `Super Admin · Tenant: ${selectedTenantId ?? '—'}`
                : userRole?.replace('_', ' ') ?? 'Business'}
            </span>
          </div>

          <div className="mr-6 hidden items-center gap-2 sm:flex">
            {systemRole === 'super_admin' && (
              <span className="rounded bg-destructive/10 px-2 py-0.5 text-[10px] font-bold capitalize leading-none text-destructive">
                Super Admin
              </span>
            )}
            {userRole && (
              <span className="rounded bg-muted px-2 py-0.5 text-[10px] capitalize leading-none text-muted-foreground">
                {userRole.replace('_', ' ')}
              </span>
            )}
          </div>

          <nav className="hidden items-center gap-1 md:flex">
            {desktopNavItems.map((item) => {
              const isActive = item.href === '/'
                ? pathname === '/'
                : pathname.startsWith(item.href);
              const Icon = item.icon;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Link href="/sync" aria-label="Open sync status" className="flex min-h-11 items-center touch-manipulation">
            <ConnectionStatus />
          </Link>
          {systemRole === 'super_admin' && tenants.length > 0 && selectedTenantId && (
            <div className="hidden sm:block">
              <TenantSwitcher tenants={tenants} selectedTenantId={selectedTenantId} />
            </div>
          )}
          <div className="sm:hidden">
            <MobileMoreMenu systemRole={systemRole} userRole={userRole} variant="avatar" />
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void handleSignOut()}
            title="Sign Out"
            className="hidden sm:inline-flex"
          >
            <LogOut className="h-5 w-5 text-muted-foreground hover:text-destructive" />
          </Button>
        </div>
      </div>
    </header>
  );
}

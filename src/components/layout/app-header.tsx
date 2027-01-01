'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Package, Users, ShoppingCart, LayoutDashboard, Receipt, LogOut, Shield, Settings, RefreshCw, FileText, Database, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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

  const canManageTenant = userRole === 'tenant_admin' || systemRole === 'super_admin';
  const isSettingsActive =
    pathname.startsWith('/settings') ||
    pathname.startsWith('/team') ||
    pathname.startsWith('/logs');

  if (systemRole === 'super_admin') {
    desktopNavItems.push({ href: '/admin', label: 'Admin', icon: Settings });
  }

  const selectedTenantName = tenants.find((tenant) => tenant.id === selectedTenantId)?.name;

  return (
    <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 print:hidden">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2 lg:gap-4">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <div className="rounded-lg bg-primary p-1.5">
              <Package className="h-5 w-5 text-primary-foreground" />
            </div>
            <span className="hidden whitespace-nowrap text-base font-bold lg:inline-block">Eatera Foods</span>
          </Link>

          <div className="min-w-0 md:hidden">
            {systemRole === 'super_admin' && tenants.length > 0 && selectedTenantId ? (
              <div className="flex flex-col gap-0.5">
                <TenantSwitcher tenants={tenants} selectedTenantId={selectedTenantId} compact />
                <span className="block max-w-[190px] truncate text-[10px] leading-3 text-muted-foreground">
                  Super Admin · {selectedTenantName ?? 'Select tenant'}
                </span>
              </div>
            ) : (
              <>
                <span className="block truncate text-sm font-bold leading-tight">Eatera Foods</span>
                <span className="block max-w-[190px] truncate text-[10px] leading-3 text-muted-foreground capitalize">
                  {userRole?.replace('_', ' ') ?? 'Business'}
                </span>
              </>
            )}
          </div>

          <div className="hidden shrink-0 items-center gap-1.5 xl:flex">
            {systemRole === 'super_admin' && (
              <span className="rounded bg-destructive/10 px-2 py-0.5 text-[10px] font-bold capitalize leading-none text-destructive whitespace-nowrap">
                Super Admin
              </span>
            )}
            {userRole && (
              <span className="rounded bg-muted px-2 py-0.5 text-[10px] capitalize leading-none text-muted-foreground whitespace-nowrap">
                {userRole.replace('_', ' ')}
              </span>
            )}
          </div>

          <nav className="hidden min-w-0 flex-1 items-center gap-0.5 overflow-x-auto md:flex">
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
                    'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors lg:px-2.5 lg:text-sm',
                    isActive
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </Link>
              );
            })}
            {canManageTenant ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  className={cn(
                    'flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors lg:px-2.5 lg:text-sm',
                    isSettingsActive
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <Settings className="h-4 w-4 shrink-0" />
                  <span>Settings</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-44">
                  <DropdownMenuItem render={<Link href="/settings/gst" />}>
                    <FileText className="h-4 w-4" />
                    GST Settings
                  </DropdownMenuItem>
                  <DropdownMenuItem render={<Link href="/settings/data" />}>
                    <Database className="h-4 w-4" />
                    Data Import & Backup
                  </DropdownMenuItem>
                  <DropdownMenuItem render={<Link href="/team" />}>
                    <Shield className="h-4 w-4" />
                    Team
                  </DropdownMenuItem>
                  <DropdownMenuItem render={<Link href="/logs" />}>
                    <Shield className="h-4 w-4" />
                    Logs
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Link href="/sync" aria-label="Open sync status" className="flex min-h-10 items-center touch-manipulation">
            <ConnectionStatus />
          </Link>
          {systemRole === 'super_admin' && tenants.length > 0 && selectedTenantId && (
            <div className="hidden md:block">
              <TenantSwitcher tenants={tenants} selectedTenantId={selectedTenantId} />
            </div>
          )}
          <div className="md:hidden">
            <MobileMoreMenu systemRole={systemRole} userRole={userRole} variant="avatar" />
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void handleSignOut()}
            title="Sign Out"
            className="hidden md:inline-flex"
          >
            <LogOut className="h-5 w-5 text-muted-foreground hover:text-destructive" />
          </Button>
        </div>
      </div>
    </header>
  );
}

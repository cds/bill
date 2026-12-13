'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Package, Users, ShoppingCart, LayoutDashboard, Receipt, LogOut, Shield, Settings, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { createClient } from '@/lib/supabase/client';
import { toast } from 'sonner';
import { TenantSwitcher } from '@/components/layout/tenant-switcher';
import { ConnectionStatus } from '@/components/layout/connection-status';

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
  const supabase = createClient();

  const handleSignOut = async () => {
    const { error } = await supabase.auth.signOut();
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
  
  // If tenant_admin, give them the admin links
  if (userRole === 'tenant_admin') {
    desktopNavItems.push({ href: '/team', label: 'Team', icon: Shield });
    desktopNavItems.push({ href: '/logs', label: 'Logs', icon: Shield });
  }

  // If super_admin, give them a link to the Super Admin Panel
  if (systemRole === 'super_admin') {
    desktopNavItems.push({ href: '/admin', label: 'Admin Panel', icon: Settings });
  }

  return (
    <header className="sticky top-0 z-50 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 print:hidden">
      <div className="flex items-center justify-between h-14 px-4 sm:px-6">
        <div className="flex items-center">
          {/* Logo / Brand */}
          <Link href="/" className="flex items-center gap-2 mr-4">
            <div className="rounded-lg bg-primary p-1.5">
              <Package className="h-5 w-5 text-primary-foreground" />
            </div>
            <span className="font-bold text-lg hidden sm:inline-block">
              Eatera Foods
            </span>
          </Link>

          {/* Role Badges */}
          <div className="hidden sm:flex items-center gap-2 mr-6">
            {systemRole === 'super_admin' && (
              <Badge variant="destructive" className="capitalize text-[10px] leading-none px-2 py-0.5 font-bold">
                Super Admin
              </Badge>
            )}
            {userRole && (
              <Badge variant={userRole === 'tenant_admin' ? 'default' : 'secondary'} className="capitalize text-[10px] leading-none px-2 py-0.5">
                {userRole.replace('_', ' ')}
              </Badge>
            )}
          </div>

          {/* Desktop Nav */}
          <nav className="hidden md:flex items-center gap-1">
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
                    'flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-primary/10 text-primary'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Mobile Brand (centered) */}
        <div className="absolute left-1/2 -translate-x-1/2 text-center flex flex-col items-center sm:hidden">
          <span className="font-bold text-lg leading-tight">Eatera Foods</span>
          <div className="flex gap-1 mt-0.5">
            {systemRole === 'super_admin' && (
              <span className="text-[9px] bg-destructive/10 text-destructive px-1.5 py-0.5 rounded font-bold capitalize leading-none">Super Admin</span>
            )}
            {userRole && (
              <span className="text-[9px] bg-muted-foreground/10 text-muted-foreground px-1.5 py-0.5 rounded capitalize leading-none">{userRole.replace('_', ' ')}</span>
            )}
          </div>
        </div>

        {/* Logout Button */}
        <div className="flex items-center gap-2">
          <ConnectionStatus />
          {systemRole === 'super_admin' && tenants.length > 0 && selectedTenantId && (
            <div className="hidden sm:block">
              <TenantSwitcher tenants={tenants} selectedTenantId={selectedTenantId} />
            </div>
          )}
          <Button variant="ghost" size="icon" onClick={handleSignOut} title="Sign Out">
            <LogOut className="w-5 h-5 text-muted-foreground hover:text-destructive" />
          </Button>
        </div>
      </div>
      {systemRole === 'super_admin' && tenants.length > 0 && selectedTenantId && (
        <div className="flex items-center gap-3 border-t px-4 py-2 sm:hidden">
          <span className="shrink-0 text-xs font-medium text-muted-foreground">Viewing tenant</span>
          <div className="min-w-0 flex-1">
            <TenantSwitcher tenants={tenants} selectedTenantId={selectedTenantId} />
          </div>
        </div>
      )}
    </header>
  );
}

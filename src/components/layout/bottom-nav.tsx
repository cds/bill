'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Package, Plus, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MobileMoreMenu } from './mobile-more-menu';

const navItems = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/items', label: 'Items', icon: Package },
  { href: '/sales/new', label: 'Sale', icon: Plus, isCenter: true },
  { href: '/parties', label: 'Parties', icon: Users },
];

export function BottomNav({ systemRole, userRole }: { systemRole?: string; userRole?: string }) {
  const pathname = usePathname();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden print:hidden">
      <div className="flex h-16 items-center justify-around px-2">
        {navItems.map((item) => {
          const isActive = item.href === '/'
            ? pathname === '/'
            : pathname.startsWith(item.href);
          const Icon = item.icon;

          if (item.isCenter) {
            return (
              <Link
                key={item.href}
                href={item.href}
                className="flex min-h-11 min-w-0 flex-1 -mt-5 flex-col items-center justify-center touch-manipulation"
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 shadow-lg shadow-emerald-700/25">
                  <Icon className="h-6 w-6 text-white" />
                </div>
                <span className="mt-1 text-[10px] font-medium text-emerald-700">
                  {item.label}
                </span>
              </Link>
            );
          }

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1 touch-manipulation',
                isActive
                  ? 'text-emerald-700'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="h-5 w-5" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          );
        })}
        <MobileMoreMenu systemRole={systemRole} userRole={userRole} />
      </div>
    </nav>
  );
}

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Database, FileText, LayoutGrid, LogOut, Receipt, RefreshCw, Settings, Shield, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

const links = [
  { href: '/sales', label: 'Sales', icon: ShoppingCart },
  { href: '/expenses', label: 'Expenses', icon: Receipt },
  { href: '/sync', label: 'Sync', icon: RefreshCw },
];

export function MobileMoreMenu({
  systemRole,
  userRole,
  variant = 'more',
}: {
  systemRole?: string;
  userRole?: string;
  variant?: 'more' | 'avatar';
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();

  const handleSignOut = async () => {
    const { error } = await createClient().auth.signOut();
    if (error) {
      toast.error('Failed to sign out');
      return;
    }

    toast.success('Signed out successfully');
    router.push('/login');
    router.refresh();
  };

  const canManageTenant = userRole === 'tenant_admin' || systemRole === 'super_admin';
  const visibleLinks = [
    ...links,
    ...(canManageTenant
      ? [
          { href: '/settings/gst', label: 'GST Settings', icon: FileText },
          { href: '/settings/data', label: 'Data Import & Backup', icon: Database },
          { href: '/team', label: 'Team', icon: Shield },
          { href: '/logs', label: 'Logs', icon: Shield },
        ]
      : []),
    ...(systemRole === 'super_admin'
      ? [{ href: '/admin', label: 'Admin', icon: Settings }]
      : []),
  ];

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <button
        type="button"
        aria-label={variant === 'avatar' ? 'Open account menu' : 'Open more navigation'}
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={variant === 'avatar'
          ? 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800 touch-manipulation'
          : 'flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-slate-500 touch-manipulation'}
      >
        {variant === 'avatar' ? (
          systemRole === 'super_admin' ? 'SA' : 'U'
        ) : (
          <>
            <LayoutGrid className="h-5 w-5" />
            <span className="text-[10px] font-medium">More</span>
          </>
        )}
      </button>
      <SheetContent side="bottom" className="rounded-t-2xl pb-[env(safe-area-inset-bottom)]">
        <SheetHeader>
          <SheetTitle>More</SheetTitle>
        </SheetHeader>
        <nav className="grid gap-1 px-4 pb-4">
          {visibleLinks.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-muted touch-manipulation"
            >
              <Icon className="h-5 w-5 text-muted-foreground" />
              {label}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-destructive hover:bg-destructive/10 touch-manipulation"
          >
            <LogOut className="h-5 w-5" />
            Logout
          </button>
        </nav>
      </SheetContent>
    </Sheet>
  );
}

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Settings, Users, Activity, LogOut, Shield, ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { createBrowserClient } from '@supabase/ssr';
import { useRouter } from 'next/navigation';

export function AdminHeader() {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = async () => {
    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  };

  const navItems = [
    { href: '/admin', label: 'Overview', icon: Activity },
    { href: '/admin/tenants', label: 'Tenants', icon: Settings },
    { href: '/admin/users', label: 'Global Users', icon: Users },
    { href: '/admin/logs', label: 'Audit Logs', icon: Shield },
  ];

  return (
    <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-4 lg:gap-6">
          <Link href="/admin" className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            <span className="hidden text-lg font-bold sm:inline-block">Eatera Admin Control</span>
            <span className="text-base font-bold sm:hidden">Admin</span>
          </Link>
          <nav className="hidden items-center gap-1 text-sm font-medium sm:flex lg:gap-2">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 transition-colors",
                  pathname === item.href || (pathname.startsWith(item.href) && item.href !== '/admin')
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href="/"
            className="inline-flex min-h-9 items-center gap-2 whitespace-nowrap rounded-md border px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Dashboard</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </div>
      {/* Mobile nav */}
      <div className="mx-auto flex w-full max-w-7xl gap-2 overflow-x-auto border-t px-4 py-2 text-sm sm:hidden">
        {navItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1",
              pathname === item.href || (pathname.startsWith(item.href) && item.href !== '/admin')
                ? "bg-primary/10 font-medium text-primary"
                : "text-muted-foreground"
            )}
          >
            <item.icon className="h-3.5 w-3.5 shrink-0" />
            {item.label}
          </Link>
        ))}
      </div>
    </header>
  );
}

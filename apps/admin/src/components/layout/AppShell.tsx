'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  BarChart3,
  Bell,
  CalendarClock,
  FileText,
  Gamepad2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Send,
  Settings,
  Smartphone,
  X,
} from 'lucide-react';
import type { PermissionCode } from '@ess-push/shared';
import { useAuth } from '@/components/auth/AuthContext';
import { Button, Modal } from '@/components/ui/Primitives';
import { apiFetch } from '@/lib/api-client';
import { humanRoleLabel } from '@/lib/format';
import type { GameListItem } from '@/lib/types';

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  permission: PermissionCode;
  group: 'core' | 'assets' | 'insights' | 'system';
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Overview', href: '/overview', icon: LayoutDashboard, permission: 'overview:read', group: 'core' },
  { label: 'Send Notification', href: '/send', icon: Send, permission: 'campaigns:write', group: 'core' },
  { label: 'Notification History', href: '/history', icon: History, permission: 'campaigns:read', group: 'core' },
  { label: 'Scheduled', href: '/scheduled', icon: CalendarClock, permission: 'schedules:read', group: 'core' },
  { label: 'Games', href: '/games', icon: Gamepad2, permission: 'games:read', group: 'assets' },
  { label: 'Devices', href: '/devices', icon: Smartphone, permission: 'devices:read', group: 'assets' },
  { label: 'Templates', href: '/templates', icon: FileText, permission: 'templates:read', group: 'assets' },
  { label: 'Analytics', href: '/analytics', icon: BarChart3, permission: 'analytics:read', group: 'insights' },
  { label: 'Admins & Settings', href: '/admins', icon: Settings, permission: 'audit:read', group: 'system' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { admin, hasPermission, signOut, signingOut } = useAuth();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickGames, setQuickGames] = useState<GameListItem[]>([]);

  const visibleItems = useMemo(
    () =>
      NAV_ITEMS.filter((item) => {
        if (item.href === '/admins') {
          return (
            hasPermission('admins:read') ||
            hasPermission('firebase:read') ||
            hasPermission('audit:read')
          );
        }
        return hasPermission(item.permission);
      }),
    [hasPermission],
  );

  const grouped = useMemo(
    () => ({
      core: visibleItems.filter((i) => i.group === 'core'),
      assets: visibleItems.filter((i) => i.group === 'assets'),
      insights: visibleItems.filter((i) => i.group === 'insights'),
      system: visibleItems.filter((i) => i.group === 'system'),
    }),
    [visibleItems],
  );

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!quickOpen || quickGames.length > 0) return;
    apiFetch<{ items: GameListItem[] }>('/games?limit=50')
      .then((res) => setQuickGames(res.items || []))
      .catch(() => undefined);
  }, [quickOpen, quickGames.length]);

  const filteredQuickPages = visibleItems.filter((i) =>
    i.label.toLowerCase().includes(quickQuery.trim().toLowerCase()),
  );
  const filteredQuickGames = quickGames
    .filter(
      (g) =>
        g.name.toLowerCase().includes(quickQuery.trim().toLowerCase()) ||
        g.packageId.toLowerCase().includes(quickQuery.trim().toLowerCase()),
    )
    .slice(0, 6);

  const initials = useMemo(() => {
    const parts = (admin.fullName || 'ES').trim().split(/\s+/);
    return parts
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
  }, [admin.fullName]);

  const renderNavLink = (item: NavItem) => {
    const Icon = item.icon;
    const active =
      pathname === item.href ||
      pathname.startsWith(`${item.href}/`) ||
      (item.href === '/history' && (pathname === '/campaigns' || pathname.startsWith('/campaigns/')));
    return (
      <Link
        key={item.href}
        href={item.href}
        title={collapsed ? item.label : undefined}
        className={`group flex items-center gap-3 rounded-full px-3.5 py-2.5 text-[13.5px] transition-all duration-150 ${
          active
            ? 'bg-white font-semibold text-[#0E1117] shadow-[0_2px_10px_rgba(15,23,42,0.06)] ring-1 ring-[#ECEEF5]'
            : 'font-medium text-[#5D657A] hover:bg-white/75 hover:text-[#0E1117]'
        } ${collapsed ? 'justify-center px-0' : ''}`}
      >
        <Icon
          className={`h-[17px] w-[17px] shrink-0 transition-colors ${
            active ? 'text-[#111318]' : 'text-[#8E95A9] group-hover:text-[#0E1117]'
          }`}
        />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </Link>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#FAFBFD] text-[#5D657A]">
      {/* Brand Header */}
      <div className="flex h-[74px] items-center justify-between px-4">
        <Link
          href="/overview"
          className={`flex items-center gap-2.5 overflow-hidden ${collapsed ? 'mx-auto' : ''}`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#111318] text-white shadow-[0_3px_10px_rgba(17,19,24,0.18)]">
            <Bell className="h-4 w-4" />
          </span>
          {!collapsed && (
            <div className="min-w-0">
              <p className="font-display truncate text-[15px] font-bold tracking-tight text-[#0E1117]">
                ESS Push
              </p>
              <p className="truncate text-[11px] text-[#8E95A9]">Notification Center</p>
            </div>
          )}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse sidebar"
            className="hidden rounded-full p-1.5 text-[#8E95A9] transition-colors hover:bg-white hover:text-[#0E1117] lg:inline-flex cursor-pointer"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-full p-1.5 text-[#8E95A9] hover:bg-white hover:text-[#0E1117] lg:hidden cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {collapsed && (
        <div className="mb-2 flex justify-center">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            aria-label="Expand sidebar"
            className="hidden rounded-full p-1.5 text-[#8E95A9] hover:bg-white hover:text-[#0E1117] lg:inline-flex cursor-pointer"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Frequency-Ordered Navigation */}
      <nav aria-label="Primary navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
        <div>
          {!collapsed && (
            <p className="mb-1.5 px-3.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#9DA4B8]">
              Core Operations
            </p>
          )}
          <div className="space-y-1">{grouped.core.map(renderNavLink)}</div>
        </div>

        <div>
          {!collapsed && (
            <p className="mb-1.5 px-3.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#9DA4B8]">
              Registry &amp; Assets
            </p>
          )}
          <div className="space-y-1">{grouped.assets.map(renderNavLink)}</div>
        </div>

        {grouped.insights.length > 0 && (
          <div>
            {!collapsed && (
              <p className="mb-1.5 px-3.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#9DA4B8]">
                Insights
              </p>
            )}
            <div className="space-y-1">{grouped.insights.map(renderNavLink)}</div>
          </div>
        )}
      </nav>

      {/* Pinned Bottom System & Sign Out */}
      <div className="border-t border-[#ECEEF5] px-3 py-3.5">
        {grouped.system.length > 0 && (
          <div className="mb-1.5 space-y-1">{grouped.system.map(renderNavLink)}</div>
        )}

        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          title="Sign out"
          aria-label="Sign out"
          className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2.5 text-[13.5px] font-medium text-[#5D657A] transition-colors hover:bg-[#FEF2F2] hover:text-[#B91C1C] cursor-pointer disabled:opacity-50 ${
            collapsed ? 'justify-center px-0' : ''
          }`}
        >
          <LogOut className="h-[17px] w-[17px] shrink-0 text-[#8E95A9]" />
          {!collapsed && <span>{signingOut ? 'Signing out...' : 'Sign out'}</span>}
        </button>

        {!collapsed && (
          <div className="mt-2.5 flex items-center gap-2.5 px-3.5 text-[11px] text-[#9DA4B8]">
            <Link href="/privacy" className="transition-colors hover:text-[#0E1117]">
              Privacy
            </Link>
            <span>·</span>
            <Link href="/terms" className="transition-colors hover:text-[#0E1117]">
              Terms
            </Link>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F4F5FA]">
      {/* Desktop Light Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-[#ECEEF5] bg-[#FAFBFD] transition-[width] duration-200 lg:sticky lg:top-0 lg:block lg:h-screen ${
          collapsed ? 'w-[76px]' : 'w-[244px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Out Sidebar */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-[#0E1117]/35 backdrop-blur-xs lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <div className="h-full w-[264px] border-r border-[#ECEEF5] bg-[#FAFBFD] shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-[74px] items-center justify-between gap-3 bg-[#F4F5FA]/88 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#ECEEF5] bg-white text-[#5D657A] shadow-[0_2px_8px_rgba(15,23,42,0.04)] hover:text-[#0E1117] lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              className="flex h-11 w-52 items-center justify-between gap-2 rounded-full border border-[#ECEEF5] bg-white px-4 text-xs text-[#8E95A9] shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition-all hover:border-[#D5DAE8] hover:text-[#5D657A] sm:w-80 cursor-pointer"
            >
              <span className="flex items-center gap-2.5 truncate">
                <Search className="h-4 w-4 shrink-0 text-[#8E95A9]" />
                <span className="truncate">Search games or sections...</span>
              </span>
              <kbd className="hidden rounded-full bg-[#F4F5FA] px-2 py-0.5 font-mono text-[10px] font-medium text-[#5D657A] sm:inline-block">
                ⌘ K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <span className="hidden items-center gap-2 rounded-full border border-[#ECEEF5] bg-white px-3.5 py-2 text-xs font-medium text-[#5D657A] shadow-[0_2px_8px_rgba(15,23,42,0.03)] xl:inline-flex">
              <span className="h-2 w-2 rounded-full bg-[#22C55E]" />
              <span className="font-mono text-[11px] text-[#0E1117]">ESS-MULTIGAME-NOTIFICATIONS</span>
            </span>

            {hasPermission('campaigns:write') && pathname !== '/send' && (
              <Link href="/send">
                <Button size="sm" className="h-10 px-4">
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Send Notification</span>
                  <span className="sm:hidden">Send</span>
                </Button>
              </Link>
            )}

            {/* Top-Right Admin Profile Pill */}
            <Link
              href="/admins"
              className="hidden items-center gap-2.5 rounded-full border border-[#ECEEF5] bg-white py-1.5 pr-3.5 pl-1.5 shadow-[0_2px_8px_rgba(15,23,42,0.03)] transition-colors hover:border-[#D5DAE8] sm:inline-flex"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#EEF0FF] font-display text-xs font-bold text-[#4F46E5]">
                {initials}
              </span>
              <div className="min-w-0 text-left leading-tight">
                <p className="max-w-[125px] truncate text-xs font-semibold text-[#0E1117]">
                  {admin.fullName}
                </p>
                <p className="max-w-[125px] truncate text-[10.5px] text-[#8E95A9]">
                  {humanRoleLabel(admin.role)}
                </p>
              </div>
            </Link>
          </div>
        </header>

        <main className="w-full flex-1 px-4 pt-2 pb-10 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      {/* Quick Jump Modal (Ctrl+K) */}
      <Modal
        open={quickOpen}
        onClose={() => {
          setQuickOpen(false);
          setQuickQuery('');
        }}
        title="Quick Jump"
        description="Search sections or registered mobile games."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
            <input
              type="text"
              autoFocus
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder="Type a page or game name..."
              className="h-11 w-full rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-4 pl-10 text-sm text-[#0E1117] placeholder:text-[#8E95A9] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
            />
          </div>

          <div>
            <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#8E95A9]">
              Sections
            </p>
            <div className="space-y-1">
              {filteredQuickPages.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => {
                      setQuickOpen(false);
                      setQuickQuery('');
                      router.push(item.href);
                    }}
                    className="group flex w-full items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium text-[#0E1117] transition-colors hover:bg-[#F4F5FA] cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 text-[#8E95A9] group-hover:text-[#0E1117]" />
                      <span>{item.label}</span>
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[#8E95A9] opacity-0 transition-opacity group-hover:opacity-100" />
                  </button>
                );
              })}
            </div>
          </div>

          {filteredQuickGames.length > 0 && (
            <div>
              <p className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#8E95A9]">
                Games
              </p>
              <div className="space-y-1">
                {filteredQuickGames.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setQuickOpen(false);
                      setQuickQuery('');
                      router.push(`/games/${g.id}`);
                    }}
                    className="group flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-[#F4F5FA] cursor-pointer"
                  >
                    <span className="truncate font-medium text-[#0E1117]">{g.name}</span>
                    <span className="truncate font-mono text-[11px] text-[#8E95A9]">{g.packageId}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}

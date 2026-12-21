'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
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
  { label: 'Campaigns', href: '/campaigns', icon: History, permission: 'campaigns:read', group: 'core' },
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

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Global Ctrl+K quick jump shortcut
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

  const renderNavLink = (item: NavItem) => {
    const Icon = item.icon;
    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
    return (
      <Link
        key={item.href}
        href={item.href}
        title={collapsed ? item.label : undefined}
        className={`group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
          active
            ? 'bg-[#12203A] text-white shadow-[inset_3px_0_0_#3B82F6]'
            : 'text-[#CBD5E1] hover:bg-[#12203A]/70 hover:text-white'
        }`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#60A5FA]' : 'text-[#94A3B8] group-hover:text-[#CBD5E1]'}`} />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </Link>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0B1528] text-[#CBD5E1]">
      {/* Brand Header */}
      <div className="flex h-16 items-center justify-between border-b border-[#1E3050] px-4">
        <Link href="/overview" className="flex items-center gap-2.5 overflow-hidden">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1D4ED8] text-white shadow-sm">
            <Bell className="h-4 w-4" />
          </span>
          {!collapsed && (
            <div className="min-w-0">
              <p className="font-display truncate text-sm font-bold tracking-tight text-white">
                ESS Push Center
              </p>
              <p className="truncate text-[11px] text-[#94A3B8]">Multi-Game Notification Hub</p>
            </div>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#12203A] hover:text-white lg:inline-flex cursor-pointer"
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#12203A] hover:text-white lg:hidden cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Frequency-Ordered Navigation */}
      <nav aria-label="Primary navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        <div>
          {!collapsed && (
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Core Operations
            </p>
          )}
          <div className="space-y-1">{grouped.core.map(renderNavLink)}</div>
        </div>

        <div>
          {!collapsed && (
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
              Registry & Assets
            </p>
          )}
          <div className="space-y-1">{grouped.assets.map(renderNavLink)}</div>
        </div>

        {grouped.insights.length > 0 && (
          <div>
            {!collapsed && (
              <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Insights
              </p>
            )}
            <div className="space-y-1">{grouped.insights.map(renderNavLink)}</div>
          </div>
        )}
      </nav>

      {/* Pinned Bottom System & Account */}
      <div className="border-t border-[#1E3050] px-3 py-3">
        {grouped.system.length > 0 && (
          <div className="mb-3 space-y-1">{grouped.system.map(renderNavLink)}</div>
        )}
        <div className="rounded-xl bg-[#12203A] p-3">
          {!collapsed ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">{admin.fullName}</p>
                  <p className="truncate text-[11px] text-[#94A3B8]">{humanRoleLabel(admin.role)}</p>
                </div>
                <button
                  type="button"
                  onClick={signOut}
                  disabled={signingOut}
                  title="Sign out"
                  aria-label="Sign out"
                  className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#1E3050] hover:text-white cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2.5 flex items-center gap-3 border-t border-[#1E3050] pt-2 text-[11px] text-[#64748B]">
                <Link href="/privacy" className="hover:text-[#CBD5E1]">
                  Privacy
                </Link>
                <span>·</span>
                <Link href="/terms" className="hover:text-[#CBD5E1]">
                  Terms
                </Link>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={signOut}
              disabled={signingOut}
              title="Sign out"
              aria-label="Sign out"
              className="flex w-full items-center justify-center rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#1E3050] hover:text-white cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F6F7F9]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-[#1E3050] transition-[width] duration-200 lg:sticky lg:top-0 lg:block lg:h-screen ${
          collapsed ? 'w-[72px]' : 'w-[248px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Out Sidebar */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-[#0B1528]/60 lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <div className="h-full w-[264px] shadow-2xl">{sidebarContent}</div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#E4E8F0] bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-[#E4E8F0] p-2 text-[#475569] hover:bg-[#F8FAFC] lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              className="flex h-9 w-56 items-center justify-between gap-2 rounded-lg border border-[#E4E8F0] bg-[#F8FAFC] px-3 text-xs text-[#64748B] hover:border-[#CBD5E1] hover:bg-white sm:w-72 cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" />
                Jump to game or section...
              </span>
              <kbd className="hidden rounded border border-[#CBD5E1] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#475569] sm:inline-block">
                Ctrl K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-[#DBEAFE] bg-[#EFF6FF] px-3 py-1 text-xs font-medium text-[#1D4ED8] md:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
              ESS-MULTIGAME-NOTIFICATIONS
            </span>
            {hasPermission('campaigns:write') && pathname !== '/send' && (
              <Link href="/send">
                <Button size="sm">
                  <Send className="h-3.5 w-3.5" /> Send Notification
                </Button>
              </Link>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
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
        description="Search sections or registered Android games."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <input
            type="text"
            autoFocus
            value={quickQuery}
            onChange={(e) => setQuickQuery(e.target.value)}
            placeholder="Type a page or game name..."
            className="h-10 w-full rounded-lg border border-[#CBD5E1] px-3.5 text-sm text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
          />

          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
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
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-[#0F172A] hover:bg-[#EFF6FF] hover:text-[#1D4ED8] cursor-pointer"
                  >
                    <Icon className="h-4 w-4 text-[#64748B]" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {filteredQuickGames.length > 0 && (
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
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
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-[#EFF6FF] cursor-pointer"
                  >
                    <span className="truncate font-medium text-[#0F172A]">{g.name}</span>
                    <span className="truncate font-mono text-[11px] text-[#64748B]">{g.packageId}</span>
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

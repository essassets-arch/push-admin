'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { History, RotateCcw, Search, Send } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  PaginationBar,
  StatusBadge,
  TableSkeleton,
} from '@/components/ui/Primitives';
import { apiFetch } from '@/lib/api-client';
import { formatIstDateTime, formatNumber, humanStatusLabel } from '@/lib/format';
import type { CampaignListItem, GameListItem, PaginationMeta } from '@/lib/types';

function CampaignsContent() {
  const searchParams = useSearchParams();
  const { hasPermission } = useAuth();

  const [games, setGames] = useState<GameListItem[]>([]);
  const [items, setItems] = useState<CampaignListItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [notificationType, setNotificationType] = useState('');
  const [targetMode, setTargetMode] = useState('');
  const [gameId, setGameId] = useState(searchParams.get('gameId') || '');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ items: GameListItem[] }>('/games?limit=100')
      .then((res) => setGames(res.items))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [search]);

  const loadCampaigns = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const qs = new URLSearchParams({ page: String(page), limit: '25' });
        if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
        if (status) qs.set('status', status);
        if (notificationType) qs.set('notificationType', notificationType);
        if (targetMode) qs.set('targetMode', targetMode);
        if (gameId) qs.set('gameId', gameId);
        const res = await apiFetch<{ items: CampaignListItem[]; pagination: PaginationMeta }>(
          `/campaigns?${qs.toString()}`,
        );
        setItems(res.items);
        setPagination(res.pagination);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Unable to load campaign history.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [page, debouncedSearch, status, notificationType, targetMode, gameId],
  );

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  const hasInFlight = items.some((c) => c.status === 'QUEUED' || c.status === 'PROCESSING');
  useEffect(() => {
    if (!hasInFlight) return;
    const timer = setInterval(() => {
      void loadCampaigns(true);
    }, 3500);
    return () => clearInterval(timer);
  }, [hasInFlight, loadCampaigns]);

  return (
    <div>
      <PageHeader
        title="Campaigns"
        subtitle="Track every notification campaign, inspect per-device outcomes, and safely retry failed deliveries."
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Campaigns' }]}
        actions={
          hasPermission('campaigns:write') ? (
            <Link href="/send">
              <Button>
                <Send className="h-4 w-4" /> New Campaign
              </Button>
            </Link>
          ) : undefined
        }
      />

      <Card padding="p-3.5" className="mb-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-3">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search campaign name or title..."
              className="h-9 w-full rounded-lg border border-[#CBD5E1] pr-3 pl-9 text-sm"
            />
          </div>
          <select
            aria-label="Filter by notification type"
            value={notificationType}
            onChange={(e) => {
              setNotificationType(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm md:col-span-2"
          >
            <option value="">All Types</option>
            <option value="TEXT">Normal Text</option>
            <option value="IMAGE">Image Notification</option>
            <option value="IMAGE_URL">Image + Clickable URL</option>
          </select>
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm md:col-span-2"
          >
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="QUEUED">Queued</option>
            <option value="PROCESSING">Sending</option>
            <option value="COMPLETED">Completed</option>
            <option value="PARTIALLY_FAILED">Partially Failed</option>
            <option value="FAILED">Failed</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <select
            aria-label="Filter by target mode"
            value={targetMode}
            onChange={(e) => {
              setTargetMode(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm md:col-span-2"
          >
            <option value="">All Modes</option>
            <option value="SINGLE_GAME">Single Game</option>
            <option value="SELECTED_GAMES">Selected Games</option>
            <option value="ALL_GAMES">All Games</option>
            <option value="SPECIFIC_DEVICES">Specific Users</option>
            <option value="TOPIC">Topic</option>
            <option value="SEGMENT">Segment</option>
          </select>
          <select
            aria-label="Filter by game"
            value={gameId}
            onChange={(e) => {
              setGameId(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm md:col-span-3"
          >
            <option value="">All Games</option>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {loading ? (
        <TableSkeleton rows={7} cols={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadCampaigns()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<History className="h-5 w-5" />}
          title="No campaigns match these filters"
          description="Compose a new notification campaign or adjust your search filters to view past sends."
          action={
            hasPermission('campaigns:write') ? (
              <Link href="/send">
                <Button size="sm">
                  <Send className="h-3.5 w-3.5" /> Send Notification
                </Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Card padding="p-0" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E4E8F0] bg-[#FAFBFD] text-xs font-semibold text-[#64748B]">
                <tr>
                  <th className="px-5 py-3">Campaign</th>
                  <th className="px-4 py-3">Target Games</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Accepted / Failed</th>
                  <th className="px-4 py-3 text-right">Displayed / Opened</th>
                  <th className="px-5 py-3 text-right">Submitted (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E8F0]">
                {items.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FAFBFD]">
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/campaigns/${c.id}`}
                          className="font-semibold text-[#0F172A] hover:text-[#1D4ED8]"
                        >
                          {c.name}
                        </Link>
                        <span className="rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
                          {humanStatusLabel(c.notificationType || 'TEXT')}
                        </span>
                      </div>
                      <p className="max-w-xs truncate text-xs text-[#64748B]">{c.title}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap gap-1">
                        {c.targets.slice(0, 2).map((t) => (
                          <span
                            key={t.id}
                            className="rounded bg-[#F1F5F9] px-2 py-0.5 text-xs text-[#334155]"
                          >
                            {t.game.name}
                          </span>
                        ))}
                        {c.targets.length > 2 && (
                          <span className="rounded bg-[#EFF6FF] px-2 py-0.5 text-xs font-medium text-[#1D4ED8]">
                            +{c.targets.length - 2} more
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-[#64748B]">
                        {humanStatusLabel(c.targetMode)} · Est. {formatNumber(c.estimatedTargetCount)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={c.status} />
                        {(c.status === 'PARTIALLY_FAILED' || c.status === 'FAILED') && (
                          <Link
                            href={`/campaigns/${c.id}`}
                            title="Inspect & Safe Retry"
                            className="rounded bg-[#FEF3C7] p-1 text-[#B45309] hover:bg-[#FDE68A]"
                          >
                            <RotateCcw className="h-3 w-3" />
                          </Link>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                      <span className="font-semibold text-[#15803D]">
                        {formatNumber(c.fcmAcceptedCount)}
                      </span>
                      <span className="mx-1 text-[#94A3B8]">/</span>
                      <span className={c.failedCount > 0 ? 'font-semibold text-[#B91C1C]' : 'text-[#64748B]'}>
                        {formatNumber(c.failedCount)}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#334155]">
                      {formatNumber(c.telemetry.displayed)} / {formatNumber(c.telemetry.opened)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs text-[#475569] tabular-nums">
                      {formatIstDateTime(c.submittedAt || c.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={pagination.page}
            limit={pagination.limit}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
          />
        </Card>
      )}
    </div>
  );
}

export default function CampaignsPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={6} cols={5} />}>
      <CampaignsContent />
    </Suspense>
  );
}

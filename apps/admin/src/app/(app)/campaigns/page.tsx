'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { History, Plus, RotateCcw, Search, Send } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  CircleActionIcon,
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

const FILTER_CLS =
  'h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]';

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
                <Plus className="h-4 w-4" /> New Campaign
              </Button>
            </Link>
          ) : undefined
        }
      />

      {/* Pillio Filter Toolbar */}
      <Card padding="p-4" className="mb-5">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div className="relative md:col-span-3">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search campaign name or title..."
              className="h-10 w-full rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-4 pl-10 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
            />
          </div>
          <select
            aria-label="Filter by notification type"
            value={notificationType}
            onChange={(e) => {
              setNotificationType(e.target.value);
              setPage(1);
            }}
            className={`${FILTER_CLS} md:col-span-2`}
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
            className={`${FILTER_CLS} md:col-span-2`}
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
            className={`${FILTER_CLS} md:col-span-2`}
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
            className={`${FILTER_CLS} md:col-span-3`}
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
              <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                <tr>
                  <th className="px-6 py-3.5">Campaign</th>
                  <th className="px-4 py-3.5">Target Games</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Accepted / Failed</th>
                  <th className="px-4 py-3.5 text-right">Displayed / Opened</th>
                  <th className="px-4 py-3.5 text-right">Submitted (IST)</th>
                  <th className="px-6 py-3.5 text-right" aria-label="Open" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F9]">
                {items.map((c) => (
                  <tr key={c.id} className="group transition-colors hover:bg-[#F8F9FC]">
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/campaigns/${c.id}`}
                          className="font-semibold text-[#0E1117] transition-colors hover:text-[#4F46E5]"
                        >
                          {c.name}
                        </Link>
                        <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10px] font-semibold text-[#4F46E5]">
                          {humanStatusLabel(c.notificationType || 'TEXT')}
                        </span>
                      </div>
                      <p className="mt-0.5 max-w-md truncate text-xs text-[#8E95A9] xl:max-w-lg">{c.title}</p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-1.5">
                        {c.targets.slice(0, 2).map((t) => (
                          <span
                            key={t.id}
                            className="rounded-full bg-[#F4F5FA] px-2.5 py-0.5 text-xs font-medium text-[#5D657A]"
                          >
                            {t.game.name}
                          </span>
                        ))}
                        {c.targets.length > 2 && (
                          <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-xs font-semibold text-[#4F46E5]">
                            +{c.targets.length - 2} more
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-[#8E95A9]">
                        {humanStatusLabel(c.targetMode)} · Est. {formatNumber(c.estimatedTargetCount)}
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={c.status} />
                        {(c.status === 'PARTIALLY_FAILED' || c.status === 'FAILED') && (
                          <Link
                            href={`/campaigns/${c.id}`}
                            title="Inspect & Safe Retry"
                            className="flex h-6 w-6 items-center justify-center rounded-full bg-[#FFF8EB] text-[#B45309] hover:bg-[#FDE8C0]"
                          >
                            <RotateCcw className="h-3 w-3" />
                          </Link>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-xs tabular-nums">
                      <span className="font-semibold text-[#15803D]">
                        {formatNumber(c.fcmAcceptedCount)}
                      </span>
                      <span className="mx-1.5 text-[#CBD1E0]">/</span>
                      <span
                        className={
                          c.failedCount > 0 ? 'font-semibold text-[#DC2626]' : 'text-[#8E95A9]'
                        }
                      >
                        {formatNumber(c.failedCount)}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-xs tabular-nums text-[#5D657A]">
                      {formatNumber(c.telemetry.displayed)} / {formatNumber(c.telemetry.opened)}
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                      {formatIstDateTime(c.submittedAt || c.createdAt)}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        href={`/campaigns/${c.id}`}
                        aria-label={`Inspect ${c.name}`}
                        className="inline-flex"
                      >
                        <CircleActionIcon />
                      </Link>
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

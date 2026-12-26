'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  History,
  Info,
  MousePointerClick,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PageHeader,
  PaginationBar,
  StatusBadge,
  TableSkeleton,
  useToast,
} from '@/components/ui/Primitives';
import { ApiError, apiDownloadFile, apiFetch } from '@/lib/api-client';
import { useAnalyticsRealtime } from '@/hooks/useAnalyticsRealtime';
import { formatIstDateTime, formatNumber, formatPercent, humanStatusLabel } from '@/lib/format';
import type {
  GameListItem,
  NotificationHistoryItem,
  NotificationHistoryResponse,
} from '@/lib/types';

const PRESETS = [
  { key: 'all', label: 'All Time' },
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'custom', label: 'Custom' },
] as const;

const FILTER_CLS =
  'h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]';

function getIstDateString(offsetDays = 0): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000 + offsetDays * 86_400_000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function pctBarWidth(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator <= 0) return 0;
  return Math.min(100, Math.max(3, Math.round((numerator / denominator) * 100)));
}

function NotificationHistoryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();

  const [games, setGames] = useState<GameListItem[]>([]);
  const [data, setData] = useState<NotificationHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [preset, setPreset] = useState(searchParams.get('preset') || '30d');
  const [draftCustomFrom, setDraftCustomFrom] = useState(() => getIstDateString(-6));
  const [draftCustomTo, setDraftCustomTo] = useState(() => getIstDateString(0));
  const [appliedCustomFrom, setAppliedCustomFrom] = useState(() => getIstDateString(-6));
  const [appliedCustomTo, setAppliedCustomTo] = useState(() => getIstDateString(0));
  const [customRangeError, setCustomRangeError] = useState<string | null>(null);

  const [gameId, setGameId] = useState(searchParams.get('gameId') || '');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [notificationType, setNotificationType] = useState('');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);

  // Live refresh & actions
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [retryTarget, setRetryTarget] = useState<NotificationHistoryItem | null>(null);
  const [retrying, setRetrying] = useState(false);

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

  const buildQueryParams = useCallback(
    (includePaging = true) => {
      const qs = new URLSearchParams({ preset, sortBy, sortDir });
      if (includePaging) {
        qs.set('page', String(page));
        qs.set('limit', '20');
      }
      if (preset === 'custom') {
        qs.set('from', appliedCustomFrom);
        qs.set('to', appliedCustomTo);
      }
      if (gameId) qs.set('gameId', gameId);
      if (status) qs.set('status', status);
      if (notificationType) qs.set('notificationType', notificationType);
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      return qs;
    },
    [
      preset,
      appliedCustomFrom,
      appliedCustomTo,
      gameId,
      status,
      notificationType,
      debouncedSearch,
      sortBy,
      sortDir,
      page,
    ],
  );

  const loadHistory = useCallback(
    async (silent = false) => {
      if (preset === 'custom' && (!appliedCustomFrom || !appliedCustomTo)) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      } else {
        setRefreshing(true);
      }
      try {
        const qs = buildQueryParams(true);
        const res = await apiFetch<NotificationHistoryResponse>(
          `/analytics/history?${qs.toString()}`,
        );
        setData(res);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Unable to load notification history.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [preset, appliedCustomFrom, appliedCustomTo, buildQueryParams],
  );

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // Real-time WebSocket push updates
  const realtime = useAnalyticsRealtime({
    enabled: autoRefresh,
    gameId,
    platform: '',
    onUpdate: () => {
      void loadHistory(true);
    },
  });

  // Fallback fast polling only while a campaign is actively sending in-flight
  const hasInFlight = Boolean(
    data?.items.some((c) => c.status === 'QUEUED' || c.status === 'PROCESSING'),
  );
  useEffect(() => {
    if (!autoRefresh || !hasInFlight) return;
    const timer = setInterval(() => {
      void loadHistory(true);
    }, 4000);
    return () => clearInterval(timer);
  }, [autoRefresh, hasInFlight, loadHistory]);

  const handleSelectPreset = (nextPreset: string) => {
    setCustomRangeError(null);
    if (nextPreset === 'custom') {
      const fromDefault = getIstDateString(-6);
      const toDefault = getIstDateString(0);
      setDraftCustomFrom(fromDefault);
      setDraftCustomTo(toDefault);
      setAppliedCustomFrom(fromDefault);
      setAppliedCustomTo(toDefault);
    }
    setPreset(nextPreset);
    setPage(1);
  };

  const handleApplyCustomRange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftCustomFrom || !draftCustomTo) {
      setCustomRangeError('Choose both a start date and an end date.');
      return;
    }
    if (draftCustomFrom > draftCustomTo) {
      setCustomRangeError('Start date must be on or before end date.');
      return;
    }
    const diffDays =
      (new Date(`${draftCustomTo}T00:00:00Z`).getTime() -
        new Date(`${draftCustomFrom}T00:00:00Z`).getTime()) /
      86_400_000;
    if (diffDays > 366) {
      setCustomRangeError('Custom range cannot exceed 366 days.');
      return;
    }
    setCustomRangeError(null);
    setAppliedCustomFrom(draftCustomFrom);
    setAppliedCustomTo(draftCustomTo);
    setPreset('custom');
    setPage(1);
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const qs = buildQueryParams(false);
      const filename = await apiDownloadFile(
        `/analytics/history/export?${qs.toString()}`,
        `ess-notification-history-${getIstDateString(0)}.csv`,
      );
      pushToast({
        type: 'success',
        title: 'Report exported',
        message: `Downloaded ${filename}`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Export failed',
        message: err instanceof ApiError ? err.message : 'Unable to export CSV report.',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleSafeRetry = async () => {
    if (!retryTarget) return;
    setRetrying(true);
    try {
      const res = await apiFetch<{ retriedCount: number; skippedPermanentOrIneligible: number }>(
        `/campaigns/${retryTarget.id}/retry`,
        { method: 'POST' },
      );
      setRetryTarget(null);
      pushToast({
        type: 'success',
        title: 'Safe retry started',
        message: `${res.retriedCount} eligible failed deliveries retried (${res.skippedPermanentOrIneligible} permanent/already sent skipped).`,
      });
      await loadHistory(true);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Retry failed',
        message: err instanceof ApiError ? err.message : 'Unable to retry campaign deliveries.',
      });
    } finally {
      setRetrying(false);
    }
  };

  const handleCopyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      pushToast({ type: 'success', title: 'Campaign ID copied', message: id });
    } catch {
      pushToast({ type: 'info', title: 'Campaign ID', message: id });
    }
  };

  const selectedGameName = useMemo(() => {
    if (!gameId) return 'All applications';
    return games.find((g) => g.id === gameId)?.name || 'Selected application';
  }, [gameId, games]);

  const activePresetLabel = useMemo(() => {
    if (preset === 'all') return 'All Time';
    if (preset === 'custom') {
      return appliedCustomFrom === appliedCustomTo
        ? formatShortDate(appliedCustomFrom)
        : `${formatShortDate(appliedCustomFrom)} – ${formatShortDate(appliedCustomTo)}`;
    }
    const base = PRESETS.find((p) => p.key === preset)?.label || 'Last 30 Days';
    if (data?.range.fromDate && data?.range.toDate) {
      const span =
        data.range.fromDate === data.range.toDate
          ? formatShortDate(data.range.fromDate)
          : `${formatShortDate(data.range.fromDate)} – ${formatShortDate(data.range.toDate)}`;
      return `${base} (${span})`;
    }
    return base;
  }, [preset, appliedCustomFrom, appliedCustomTo, data]);

  const summary = data?.summary;
  const audience = data?.audience;
  const downloads = data?.downloads;
  const funnelBase = Math.max(summary?.successfullySent ?? 0, summary?.totalSubmitted ?? 0, 1);

  return (
    <div>
      <PageHeader
        title="Notification History"
        subtitle={`${selectedGameName} · ${activePresetLabel} — Downloads, all devices, sent notifications, clicks, and failures in one place.`}
        breadcrumbs={[
          { label: 'Overview', href: '/overview' },
          { label: 'Notification History' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                realtime.status === 'connected'
                  ? 'border-[#D3F4E0] bg-[#EDFBF3] text-[#15803D]'
                  : realtime.status === 'paused'
                    ? 'border-[#ECEEF5] bg-white text-[#5D657A] hover:text-[#0E1117]'
                    : 'border-[#FDE8C0] bg-[#FFF8EB] text-[#B45309]'
              }`}
              title="Real-time WebSocket live updates"
            >
              {realtime.status === 'paused' ? (
                <WifiOff className="h-3.5 w-3.5" />
              ) : (
                <span className="relative flex h-2 w-2">
                  {realtime.status === 'connected' && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#22C55E] opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex h-2 w-2 rounded-full ${
                      realtime.status === 'connected' ? 'bg-[#16A34A]' : 'bg-[#D97706]'
                    }`}
                  />
                </span>
              )}
              {realtime.status === 'connected'
                ? 'Live Updates'
                : realtime.status === 'paused'
                  ? 'Live Paused'
                  : 'Connecting...'}
            </button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadHistory(true)}
              disabled={refreshing}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </Button>

            <Button
              variant="secondary"
              size="sm"
              loading={exporting}
              onClick={() => void handleExportCsv()}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>

            {hasPermission('campaigns:write') && (
              <Link href="/send">
                <Button size="sm">
                  <Plus className="h-3.5 w-3.5" /> Send Notification
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {/* Date Range + Application Filter Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-[#ECEEF5] bg-white p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)] sm:rounded-full">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => handleSelectPreset(p.key)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                preset === p.key
                  ? 'bg-[#111318] text-white shadow-xs'
                  : 'text-[#5D657A] hover:bg-[#F4F5FA] hover:text-[#0E1117]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="flex flex-col gap-1">
            <form
              onSubmit={handleApplyCustomRange}
              className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#ECEEF5] bg-white px-3 py-1 sm:rounded-full"
            >
              <input
                id="history-custom-from"
                name="historyCustomFrom"
                type="date"
                aria-label="Start date"
                value={draftCustomFrom}
                max={getIstDateString(0)}
                onChange={(e) => {
                  setDraftCustomFrom(e.target.value);
                  setCustomRangeError(null);
                }}
                className="h-8 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3 text-xs text-[#0E1117]"
              />
              <span className="text-xs text-[#8E95A9]">to</span>
              <input
                id="history-custom-to"
                name="historyCustomTo"
                type="date"
                aria-label="End date"
                value={draftCustomTo}
                max={getIstDateString(0)}
                onChange={(e) => {
                  setDraftCustomTo(e.target.value);
                  setCustomRangeError(null);
                }}
                className="h-8 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3 text-xs text-[#0E1117]"
              />
              <Button size="sm" type="submit">
                Apply
              </Button>
            </form>
            {customRangeError && (
              <p className="px-2 text-[11px] font-medium text-[#DC2626]">{customRangeError}</p>
            )}
          </div>
        )}
      </div>

      {/* Search, Game, Status, Type, Sort Toolbar */}
      <Card padding="p-4" className="mb-5">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div className="relative md:col-span-3">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
            <input
              id="history-search"
              name="historySearch"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, message, or campaign ID..."
              className="h-10 w-full rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-4 pl-10 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
            />
          </div>

          <select
            id="history-game-filter"
            name="historyGameId"
            aria-label="Filter by application"
            value={gameId}
            onChange={(e) => {
              setGameId(e.target.value);
              setPage(1);
            }}
            className={`${FILTER_CLS} md:col-span-3`}
          >
            <option value="">All Applications</option>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            id="history-status-filter"
            name="historyStatus"
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={`${FILTER_CLS} md:col-span-2`}
          >
            <option value="">All Statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="PARTIALLY_FAILED">Partially Failed</option>
            <option value="FAILED">Failed</option>
            <option value="PROCESSING">Sending</option>
            <option value="QUEUED">Queued</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="DRAFT">Draft</option>
            <option value="CANCELLED">Cancelled</option>
          </select>

          <select
            id="history-type-filter"
            name="historyNotificationType"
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
            <option value="IMAGE">Image</option>
            <option value="IMAGE_URL">Image + URL</option>
          </select>

          <select
            id="history-sort"
            name="historySort"
            aria-label="Sort campaigns"
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':');
              setSortBy(field);
              setSortDir(dir === 'asc' ? 'asc' : 'desc');
              setPage(1);
            }}
            className={`${FILTER_CLS} md:col-span-2`}
          >
            <option value="createdAt:desc">Newest First</option>
            <option value="createdAt:asc">Oldest First</option>
            <option value="fcmAcceptedCount:desc">Most Sent</option>
            <option value="failedCount:desc">Most Failed</option>
            <option value="name:asc">Name (A–Z)</option>
          </select>
        </div>
      </Card>

      {loading && !data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-32 animate-pulse rounded-[22px] border border-[#ECEEF5] bg-white"
              />
            ))}
          </div>
          <TableSkeleton rows={7} cols={8} />
        </div>
      ) : error || !data || !summary || !audience ? (
        <ErrorState
          message={error || 'Unable to load notification history.'}
          onRetry={() => void loadHistory()}
        />
      ) : (
        <div className="space-y-6">
          {/* 6 Simple Summary KPI Cards: Downloads, All Devices, Sent, Clicked, Not Clicked, Failed */}
          <section aria-label="Notification summary">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              {/* 1. Downloads */}
              <Link
                href="/analytics"
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#D7DCF4]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <Download className="h-4 w-4 text-[#6366F1]" /> Downloads
                  </span>
                  {downloads?.rangeStatus === 'PENDING_STORE_REPORT' && (
                    <span className="rounded-full bg-[#FFF8EB] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                      Store lag
                    </span>
                  )}
                </div>
                <div className="mt-3.5">
                  {downloads?.rangeStatus === 'PENDING_STORE_REPORT' ? (
                    <div className="font-display text-[22px] leading-none font-semibold text-[#5D657A]">
                      Pending
                    </div>
                  ) : (
                    <div className="font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
                      {downloads && downloads.totalDownloads !== null
                        ? formatNumber(downloads.totalDownloads)
                        : '—'}
                    </div>
                  )}
                  <p className="mt-2 text-[11.5px] text-[#8E95A9]">
                    {downloads?.rangeStatus === 'PENDING_STORE_REPORT' && downloads.latestAvailableDate
                      ? `Latest store day: ${formatShortDate(downloads.latestAvailableDate)}`
                      : `Play: ${downloads?.androidDownloads !== null && downloads?.androidDownloads !== undefined ? formatNumber(downloads.androidDownloads) : '—'} · iOS: ${downloads?.iosDownloads !== null && downloads?.iosDownloads !== undefined ? formatNumber(downloads.iosDownloads) : '—'}`}
                  </p>
                </div>
              </Link>

              {/* 2. All Devices */}
              <Link
                href={`/devices${gameId ? `?gameId=${gameId}` : ''}`}
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#D7DCF4]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <Smartphone className="h-4 w-4 text-[#0E1117]" /> All Devices
                  </span>
                  <span className="rounded-full bg-[#F4F5FA] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#5D657A]">
                    {formatNumber(summary.totalCampaigns)} sends
                  </span>
                </div>
                <div className="mt-3.5">
                  <div className="font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
                    {formatNumber(audience.totalRegisteredDevices)}
                  </div>
                  <p className="mt-2 text-[11.5px] text-[#8E95A9]">
                    {formatNumber(audience.notificationEnabledDevices)} notifications allowed
                  </p>
                </div>
              </Link>

              {/* 3. Sent */}
              <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <Send className="h-4 w-4 text-[#4F46E5]" /> Sent
                  </span>
                  <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4F46E5]">
                    {formatPercent(summary.deliveryRatePct)}
                  </span>
                </div>
                <div className="mt-3.5">
                  <div className="font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
                    {formatNumber(summary.successfullySent)}
                  </div>
                  <p className="mt-2 text-[11.5px] text-[#8E95A9]">
                    Accepted ({formatNumber(summary.totalSubmitted)} attempted)
                  </p>
                </div>
              </div>

              {/* 4. Clicked */}
              <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <MousePointerClick className="h-4 w-4 text-[#16A34A]" /> Clicked
                  </span>
                  <span className="rounded-full bg-[#EDFBF3] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#15803D]">
                    {formatPercent(summary.ctrPct)} CTR
                  </span>
                </div>
                <div className="mt-3.5">
                  <div className="font-display text-[30px] leading-none font-semibold text-[#15803D] tabular-nums">
                    {formatNumber(summary.uniqueClicks)}
                  </div>
                  <p className="mt-2 text-[11.5px] text-[#8E95A9]">
                    Confirmed taps ({formatNumber(summary.totalClicks)} total)
                  </p>
                </div>
              </div>

              {/* 5. Not Clicked */}
              <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <Clock className="h-4 w-4 text-[#B45309]" /> Not Clicked
                  </span>
                  {summary.confirmedDelivered !== null && (
                    <span className="rounded-full bg-[#F0F9FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#0369A1]">
                      {formatNumber(summary.confirmedDelivered)} deliv.
                    </span>
                  )}
                </div>
                <div className="mt-3.5">
                  <div className="font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
                    {formatNumber(summary.deliveredButNotClicked)}
                  </div>
                  <p className="mt-2 text-[11.5px] text-[#8E95A9]">
                    Sent devices not clicked yet
                  </p>
                </div>
              </div>

              {/* 6. Failed */}
              <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <AlertTriangle className="h-4 w-4 text-[#DC2626]" /> Failed
                  </span>
                  {summary.failedRetryable > 0 && (
                    <span className="rounded-full bg-[#FFF8EB] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#B45309]">
                      {formatNumber(summary.failedRetryable)} retryable
                    </span>
                  )}
                </div>
                <div className="mt-3.5">
                  <div
                    className={`font-display text-[30px] leading-none font-semibold tabular-nums ${
                      summary.failedNotifications > 0 ? 'text-[#DC2626]' : 'text-[#0E1117]'
                    }`}
                  >
                    {formatNumber(summary.failedNotifications)}
                  </div>
                  <p className="mt-2 text-[11.5px] text-[#8E95A9]">
                    {formatNumber(summary.failedUninstalled ?? summary.failedPermanent)} uninstalled
                    {' · '}
                    {formatNumber(summary.failedDeliveryErrors ?? summary.failedRetryable)} delivery errors
                    {summary.pendingNotifications > 0
                      ? ` · ${formatNumber(summary.pendingNotifications)} pending`
                      : ''}
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Honest Delivery Tracking Note */}
          <div className="flex items-start gap-3 rounded-[20px] border border-[#DCE0FE] bg-[#F6F7FF] px-4 py-3 text-xs text-[#5D657A]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" />
            <p className="leading-relaxed">
              <strong className="text-[#0E1117]">Accurate Delivery Tracking:</strong>{' '}
              <strong>Successfully Sent</strong> means Firebase accepted the message request.{' '}
              <strong>Delivered</strong> and <strong>Notification Clicks</strong> are counted strictly
              from confirmed in-app events (deduplicated per player device per campaign) and never
              estimated.
            </p>
          </div>

          {/* 2-Column Performance Funnel + Daily Trend Chart */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Notification Performance Funnel */}
            <Card className="lg:col-span-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0E1117]">
                    Notification Performance
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8E95A9]">
                    Campaign delivery and click-through breakdown.
                  </p>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-[#EDFBF3] px-3 py-1 font-mono text-xs font-bold text-[#15803D]">
                  {formatPercent(summary.ctrPct)} CTR
                </span>
              </div>

              <div className="space-y-3">
                {[
                  {
                    label: 'Successfully Sent',
                    value: summary.successfullySent,
                    display: formatNumber(summary.successfullySent),
                    color: 'bg-[#7C83F7]',
                  },
                  {
                    label: 'Confirmed Delivered',
                    value: summary.confirmedDeliveredRaw,
                    display:
                      summary.confirmedDelivered !== null
                        ? formatNumber(summary.confirmedDelivered)
                        : 'Unavailable',
                    color: 'bg-[#38BDF8]',
                  },
                  {
                    label: 'Unique Clicks',
                    value: summary.uniqueClicks,
                    display: formatNumber(summary.uniqueClicks),
                    color: 'bg-[#16A34A]',
                  },
                  {
                    label: 'Not Clicked (Remaining)',
                    value: summary.deliveredButNotClicked,
                    display: formatNumber(summary.deliveredButNotClicked),
                    color: 'bg-[#F5B971]',
                  },
                  {
                    label: 'Failed to Send',
                    value: summary.failedNotifications,
                    display: formatNumber(summary.failedNotifications),
                    color: 'bg-[#F08080]',
                  },
                ].map((bar) => (
                  <div
                    key={bar.label}
                    className="rounded-[16px] border border-[#ECEEF5] bg-[#FAFBFD] px-3.5 py-2.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0E1117]">{bar.label}</span>
                      <span className="font-mono font-bold text-[#0E1117] tabular-nums">
                        {bar.display}
                      </span>
                    </div>
                    <div className="ess-hatched-track mt-2 h-2 w-full overflow-hidden rounded-full">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${bar.color}`}
                        style={{ width: `${pctBarWidth(bar.value, funnelBase)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* Daily Engagement Trend Chart */}
            <Card className="lg:col-span-7">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0E1117]">
                    Daily Notification Activity (IST)
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8E95A9]">
                    Successfully sent notifications, failed sends, and confirmed clicks by day.
                  </p>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-[#F4F5FA] px-3 py-1 text-[11px] font-medium text-[#5D657A]">
                  {activePresetLabel}
                </span>
              </div>

              {data.dailySeries.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 className="h-5 w-5" />}
                  title="No notification activity in this date range"
                  description="Send a notification or broaden your date filter to view daily trends."
                />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.dailySeries}
                      margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#ECEEF5" vertical={false} />
                      <XAxis
                        dataKey="day"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#8E95A9' }}
                      />
                      <YAxis
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: '#8E95A9' }}
                      />
                      <Tooltip
                        cursor={{ fill: '#F4F5FA' }}
                        contentStyle={{
                          borderRadius: '16px',
                          border: '1px solid #ECEEF5',
                          boxShadow: '0 10px 28px rgba(15,23,42,0.08)',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                      <Bar
                        dataKey="fcmAccepted"
                        name="Successfully Sent"
                        fill="#7C83F7"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar dataKey="clicked" name="Clicked" fill="#16A34A" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="failed" name="Failed" fill="#F08080" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>
          </div>

          {/* Notification History Table */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F3F9] px-6 py-5">
              <div>
                <h2 className="font-display text-base font-bold text-[#0E1117]">
                  All Notifications ({formatNumber(data.pagination.total)})
                </h2>
                <p className="mt-0.5 text-xs text-[#8E95A9]">
                  Every notification sent across your games with sent, clicked, not clicked, and failed counts.
                </p>
              </div>
              <Link
                href={`/devices${gameId ? `?gameId=${gameId}` : ''}`}
                className="flex items-center gap-2 rounded-full border border-[#ECEEF5] bg-[#FAFBFD] px-3 py-1.5 text-xs text-[#5D657A] transition-colors hover:border-[#D7DCF4] hover:text-[#0E1117]"
              >
                <Smartphone className="h-3.5 w-3.5 text-[#4F46E5]" />
                <span>
                  All Devices:{' '}
                  <strong className="font-mono text-[#0E1117]">
                    {formatNumber(audience.totalRegisteredDevices)}
                  </strong>
                </span>
              </Link>
            </div>

            {data.items.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={<History className="h-5 w-5" />}
                  title="No notifications match your filters"
                  description="Try switching to All Time, clearing your search, or sending a new notification."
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
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                      <tr>
                        <th className="px-6 py-3.5 whitespace-nowrap">Notification</th>
                        <th className="px-3 py-3.5 whitespace-nowrap">Game</th>
                        <th className="px-3 py-3.5 text-right whitespace-nowrap">Sent</th>
                        <th className="px-3 py-3.5 text-right whitespace-nowrap">Clicked</th>
                        <th className="px-3 py-3.5 text-right whitespace-nowrap">Not Clicked</th>
                        <th className="px-3 py-3.5 text-right whitespace-nowrap">Failed</th>
                        <th className="px-3 py-3.5 text-right whitespace-nowrap">CTR</th>
                        <th className="px-3 py-3.5 whitespace-nowrap">Status</th>
                        <th className="px-3 py-3.5 text-right whitespace-nowrap">Sent At (IST)</th>
                        <th className="px-6 py-3.5 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F3F9]">
                      {data.items.map((row) => {
                        const canRetryRow =
                          hasPermission('campaigns:retry') &&
                          row.retryableFailedCount > 0 &&
                          (row.status === 'PARTIALLY_FAILED' || row.status === 'FAILED');

                        return (
                          <tr key={row.id} className="group transition-colors hover:bg-[#F8F9FC]">
                            {/* Campaign */}
                            <td className="px-6 py-3.5">
                              <div className="flex items-start gap-3">
                                {row.imageUrl && (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={row.imageUrl}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    className="mt-0.5 h-10 w-14 shrink-0 rounded-lg border border-[#ECEEF5] object-cover"
                                  />
                                )}
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Link
                                      href={`/history/${row.id}`}
                                      className="font-semibold text-[#0E1117] transition-colors hover:text-[#4F46E5]"
                                    >
                                      {row.name}
                                    </Link>
                                    <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10px] font-semibold text-[#4F46E5]">
                                      {humanStatusLabel(row.notificationType || 'TEXT')}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 max-w-xs truncate text-xs font-medium text-[#5D657A]">
                                    {row.title}
                                  </p>
                                  <div className="mt-1 flex items-center gap-2 text-[10.5px] text-[#9DA4B8]">
                                    <button
                                      type="button"
                                      onClick={() => void handleCopyId(row.id)}
                                      title="Copy full Campaign ID"
                                      className="inline-flex items-center gap-1 font-mono hover:text-[#4F46E5] cursor-pointer"
                                    >
                                      #{row.id.slice(0, 8)}
                                      <Copy className="h-2.5 w-2.5" />
                                    </button>
                                    {row.createdBy?.fullName && (
                                      <span>· {row.createdBy.fullName}</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Application */}
                            <td className="px-3 py-3.5">
                              <div className="flex flex-wrap gap-1">
                                {row.targetGames.slice(0, 2).map((g) => (
                                  <span
                                    key={g.id}
                                    className="rounded-full bg-[#F4F5FA] px-2.5 py-0.5 text-[11px] font-medium text-[#5D657A] whitespace-nowrap"
                                  >
                                    {g.name}
                                  </span>
                                ))}
                                {row.targetGames.length > 2 && (
                                  <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#4F46E5]">
                                    +{row.targetGames.length - 2}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Sent */}
                            <td
                              className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums"
                              title={`${formatNumber(row.acceptedCount)} accepted out of ${formatNumber(row.sentCount)} attempted`}
                            >
                              {formatNumber(row.acceptedCount)}
                            </td>

                            {/* Clicked */}
                            <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                              {formatNumber(row.uniqueClickedCount)}
                            </td>

                            {/* Not Clicked */}
                            <td className="px-3 py-3.5 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                              {formatNumber(row.notClickedCount)}
                            </td>

                            {/* Failed */}
                            <td className="px-3 py-3.5 text-right font-mono text-xs tabular-nums">
                              <span
                                className={
                                  row.failedCount > 0
                                    ? 'font-semibold text-[#DC2626]'
                                    : 'text-[#9DA4B8]'
                                }
                              >
                                {formatNumber(row.failedCount)}
                              </span>
                            </td>

                            {/* CTR */}
                            <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                              {formatPercent(row.ctrPct)}
                            </td>

                            {/* Status */}
                            <td className="px-3 py-3.5 whitespace-nowrap">
                              <StatusBadge status={row.status} />
                            </td>

                            {/* Sent At */}
                            <td className="px-3 py-3.5 text-right font-mono text-xs whitespace-nowrap text-[#5D657A] tabular-nums">
                              {formatIstDateTime(row.submittedAt || row.createdAt)}
                            </td>

                            {/* Actions */}
                            <td className="px-6 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <Link
                                  href={`/history/${row.id}`}
                                  title="View Details"
                                  className="inline-flex items-center gap-1 rounded-full border border-[#ECEEF5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0E1117] transition-colors hover:border-[#111318] hover:bg-[#111318] hover:text-white"
                                >
                                  <Eye className="h-3 w-3" /> Details
                                </Link>
                                {hasPermission('campaigns:write') && (
                                  <button
                                    type="button"
                                    title="Duplicate Campaign"
                                    onClick={() => router.push(`/send?duplicateFrom=${row.id}`)}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#ECEEF5] bg-white text-[#5D657A] transition-colors hover:border-[#8B92F6] hover:bg-[#EEF0FF] hover:text-[#4F46E5] cursor-pointer"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {canRetryRow && (
                                  <button
                                    type="button"
                                    title={`Retry ${row.retryableFailedCount} eligible failed deliveries`}
                                    onClick={() => setRetryTarget(row)}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#FDE8C0] bg-[#FFF8EB] text-[#B45309] transition-colors hover:bg-[#FDE8C0] cursor-pointer"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <PaginationBar
                  page={data.pagination.page}
                  limit={data.pagination.limit}
                  total={data.pagination.total}
                  totalPages={data.pagination.totalPages}
                  onPageChange={setPage}
                />
              </>
            )}
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(retryTarget)}
        onClose={() => setRetryTarget(null)}
        onConfirm={() => void handleSafeRetry()}
        title="Retry Failed Deliveries?"
        description={
          retryTarget
            ? `Retry ${formatNumber(retryTarget.retryableFailedCount)} eligible failed deliveries for "${retryTarget.name}". Already sent messages and invalid/uninstalled tokens will never be duplicated.`
            : ''
        }
        confirmLabel="Retry Eligible Failures"
        loading={retrying}
      />
    </div>
  );
}

export default function NotificationHistoryPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={7} cols={8} />}>
      <NotificationHistoryContent />
    </Suspense>
  );
}

'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Download,
  Info,
  MousePointerClick,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Upload,
  UserMinus,
  Users,
  Wifi,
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
  CircleActionIcon,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  StatusBadge,
  TableSkeleton,
  useToast,
} from '@/components/ui/Primitives';
import {
  appendDateRangeParams,
  createDateRangeState,
  DateRangeFilterBar,
  EXTENDED_DATE_RANGE_PRESETS,
  type DateRangeValue,
} from '@/components/ui/DateRangeFilterBar';
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAnalyticsRealtime } from '@/hooks/useAnalyticsRealtime';
import {
  formatIstDateTime,
  formatNumber,
  formatPercent,
  humanFailureReason,
  humanStatusLabel,
} from '@/lib/format';
import type {
  GameListItem,
  PublisherAnalyticsResponse,
  StoreDownloadsSyncStatus,
} from '@/lib/types';

const PLATFORMS = [
  { key: '', label: 'Android + iOS' },
  { key: 'ANDROID', label: 'Android' },
  { key: 'IOS', label: 'iOS' },
] as const;

const MODAL_INPUT_CLS =
  'h-10 w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]';

function formatOptionalCount(val: number | null | undefined): string {
  if (val === null || val === undefined) return '—';
  return formatNumber(val);
}

function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export default function AnalyticsPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const canRecordDownloads = hasPermission('games:write');

  const [dateRange, setDateRange] = useState<DateRangeValue>(() => createDateRangeState('30d'));
  const [gameId, setGameId] = useState('');
  const [platform, setPlatform] = useState('');
  const [gamesList, setGamesList] = useState<GameListItem[]>([]);

  const [pub, setPub] = useState<PublisherAnalyticsResponse | null>(null);
  const [syncStatus, setSyncStatus] = useState<StoreDownloadsSyncStatus | null>(null);
  const [syncingStores, setSyncingStores] = useState(false);
  const [loading, setLoading] = useState(true);
  const [realtimeEnabled, setRealtimeEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Record / Import Store Downloads Modal
  const [downloadsModalOpen, setDownloadsModalOpen] = useState(false);
  const [importMode, setImportMode] = useState<'single' | 'csv'>('single');
  const [dlGameId, setDlGameId] = useState('');
  const [dlPlatform, setDlPlatform] = useState<'ANDROID' | 'IOS'>('ANDROID');
  const [dlDate, setDlDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dlCount, setDlCount] = useState('');
  const [dlSource, setDlSource] = useState<'MANUAL_IMPORT' | 'GOOGLE_PLAY_API' | 'APP_STORE_CONNECT_API'>('MANUAL_IMPORT');
  const [dlNotes, setDlNotes] = useState('');
  const [csvText, setCsvText] = useState('');
  const [savingDownloads, setSavingDownloads] = useState(false);

  useEffect(() => {
    apiFetch<{ items: GameListItem[] }>('/games?limit=100')
      .then((res) => {
        setGamesList(res.items);
        if (res.items.length > 0) {
          setDlGameId((prev) => prev || res.items[0].id);
        }
      })
      .catch(() => undefined);
  }, []);

  const loadAnalytics = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = appendDateRangeParams(new URLSearchParams(), dateRange);
      if (gameId) qs.set('gameId', gameId);
      if (platform) qs.set('platform', platform);

      const [pRes, sRes] = await Promise.all([
        apiFetch<PublisherAnalyticsResponse>(`/analytics/publisher?${qs.toString()}`),
        apiFetch<StoreDownloadsSyncStatus>('/analytics/store-downloads/sync-status').catch(
          () => null,
        ),
      ]);
      setPub(pRes);
      if (sRes) setSyncStatus(sRes);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load analytics.');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [dateRange, gameId, platform]);

  const realtime = useAnalyticsRealtime({
    enabled: realtimeEnabled,
    gameId,
    platform,
    onUpdate: () => {
      void loadAnalytics(true);
    },
  });

  const handleJumpToLatestStoreDay = () => {
    const latest = pub?.storeDownloads.latestAvailableDate;
    if (!latest) return;
    setDateRange({ preset: 'custom', from: latest, to: latest });
  };

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const parsedCsvEntries = useMemo(() => {
    if (!csvText.trim()) return { rows: [], error: null as string | null };
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const rows: Array<{
      packageId: string;
      platform: 'ANDROID' | 'IOS';
      reportDate: string;
      downloads: number;
      source: 'MANUAL_IMPORT';
    }> = [];

    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].split(',').map((p) => p.trim());
      if (i === 0 && parts[0]?.toLowerCase().includes('package')) continue;
      if (parts.length < 4) {
        return {
          rows: [],
          error: `Line ${i + 1}: Expected "packageId,ANDROID|IOS,YYYY-MM-DD,downloads".`,
        };
      }
      const [pkg, rawPlat, reportDate, rawCount] = parts;
      const plat = rawPlat.toUpperCase();
      if (plat !== 'ANDROID' && plat !== 'IOS') {
        return { rows: [], error: `Line ${i + 1}: Platform must be ANDROID or IOS.` };
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
        return { rows: [], error: `Line ${i + 1}: Date must be YYYY-MM-DD.` };
      }
      const downloads = Number(rawCount);
      if (!Number.isInteger(downloads) || downloads < 0) {
        return { rows: [], error: `Line ${i + 1}: Downloads must be a non-negative whole number.` };
      }
      rows.push({
        packageId: pkg,
        platform: plat,
        reportDate,
        downloads,
        source: 'MANUAL_IMPORT',
      });
    }
    return { rows, error: null as string | null };
  }, [csvText]);

  const handleSaveStoreDownloads = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDownloads(true);
    try {
      if (importMode === 'single') {
        const count = Number(dlCount);
        if (!dlGameId || !Number.isInteger(count) || count < 0) {
          pushToast({
            type: 'error',
            title: 'Invalid input',
            message: 'Select a game and enter a valid non-negative download count.',
          });
          setSavingDownloads(false);
          return;
        }
        await apiFetch('/analytics/store-downloads/import', {
          method: 'POST',
          body: {
            entries: [
              {
                gameId: dlGameId,
                platform: dlPlatform,
                reportDate: dlDate,
                downloads: count,
                source: dlSource,
                notes: dlNotes.trim() || undefined,
              },
            ],
          },
        });
      } else {
        if (parsedCsvEntries.error || parsedCsvEntries.rows.length === 0) {
          pushToast({
            type: 'error',
            title: 'Check CSV format',
            message: parsedCsvEntries.error || 'Paste at least one store download row.',
          });
          setSavingDownloads(false);
          return;
        }
        await apiFetch('/analytics/store-downloads/import', {
          method: 'POST',
          body: { entries: parsedCsvEntries.rows },
        });
      }

      setDownloadsModalOpen(false);
      setDlCount('');
      setDlNotes('');
      setCsvText('');
      pushToast({
        type: 'success',
        title: 'Store downloads recorded',
        message: 'Publisher analytics updated with real store-reported downloads.',
      });
      await loadAnalytics();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Import failed',
        message: err instanceof ApiError ? err.message : 'Unable to save store download records.',
      });
    } finally {
      setSavingDownloads(false);
    }
  };

  const handleSyncStoresNow = async () => {
    setSyncingStores(true);
    try {
      const res = await apiFetch<NonNullable<StoreDownloadsSyncStatus['lastResult']>>(
        '/analytics/store-downloads/sync?daysBack=45',
        { method: 'POST' },
      );
      const gp = res.googlePlay;
      const ap = res.appleAppStore;
      const errors = [gp.error, ap.error].filter(Boolean);
      if (errors.length > 0) {
        pushToast({
          type: 'error',
          title: 'Store sync completed with warnings',
          message: errors.join(' · '),
        });
      } else {
        pushToast({
          type: 'success',
          title: 'Store downloads synced',
          message: `Google Play: ${formatNumber(gp.downloadsSynced)} downloads (${gp.gamesMatched} games) · App Store: ${formatNumber(ap.downloadsSynced)} downloads.`,
        });
      }
      await loadAnalytics();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Store sync failed',
        message: err instanceof ApiError ? err.message : 'Unable to sync store downloads.',
      });
    } finally {
      setSyncingStores(false);
    }
  };

  const selectedGameName = useMemo(() => {
    if (!gameId) return 'All applications';
    return gamesList.find((g) => g.id === gameId)?.name || 'Selected application';
  }, [gameId, gamesList]);

  const activePresetLabel = useMemo(() => {
    if (dateRange.preset === 'custom' && dateRange.from && dateRange.to) {
      return dateRange.from === dateRange.to
        ? formatShortDate(dateRange.from)
        : `${formatShortDate(dateRange.from)} – ${formatShortDate(dateRange.to)}`;
    }
    const base =
      EXTENDED_DATE_RANGE_PRESETS.find((p) => p.key === dateRange.preset)?.label || 'Last 30 Days';
    if (dateRange.preset === 'all') return base;
    if (pub?.storeDownloads.fromDate && pub?.storeDownloads.toDate) {
      const rangeText =
        pub.storeDownloads.fromDate === pub.storeDownloads.toDate
          ? formatShortDate(pub.storeDownloads.fromDate)
          : `${formatShortDate(pub.storeDownloads.fromDate)} – ${formatShortDate(pub.storeDownloads.toDate)}`;
      return `${base} (${rangeText})`;
    }
    return base;
  }, [dateRange, pub]);
  const activePlatformLabel = PLATFORMS.find((p) => p.key === platform)?.label || 'Android + iOS';

  return (
    <div>
      <PageHeader
        title="Device & Notification Analytics"
        subtitle={`${selectedGameName} · ${activePresetLabel} · ${activePlatformLabel} — Full journey from store downloads through confirmed clicks.`}
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Analytics' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRealtimeEnabled((prev) => !prev)}
              title={
                realtime.lastEventSummary
                  ? `Last live update: ${realtime.lastEventSummary}`
                  : 'Toggle real-time live updates'
              }
              className={`inline-flex h-10 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                realtime.status === 'connected'
                  ? 'border-[#D3F4E0] bg-[#EDFBF3] text-[#15803D]'
                  : realtime.status === 'paused'
                    ? 'border-[#ECEEF5] bg-white text-[#5D657A] hover:text-[#0E1117]'
                    : 'border-[#FDE8C0] bg-[#FFF8EB] text-[#B45309]'
              }`}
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
              <span>
                {realtime.status === 'connected'
                  ? 'Live Updates'
                  : realtime.status === 'paused'
                    ? 'Live Paused'
                    : realtime.status === 'reconnecting'
                      ? 'Reconnecting...'
                      : 'Connecting...'}
              </span>
              {realtime.eventCount > 0 && realtime.status === 'connected' && (
                <span className="rounded-full bg-white/80 px-1.5 py-0.5 font-mono text-[10px] text-[#15803D]">
                  {formatNumber(realtime.eventCount)}
                </span>
              )}
            </button>

            {canRecordDownloads && (
              <>
                {(syncStatus?.googlePlayConfigured || syncStatus?.appleConfigured) && (
                  <Button
                    loading={syncingStores}
                    onClick={() => void handleSyncStoresNow()}
                  >
                    <RefreshCw className={`h-4 w-4 ${syncingStores ? 'animate-spin' : ''}`} />
                    {syncingStores ? 'Syncing Stores...' : 'Sync Stores Now'}
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setDownloadsModalOpen(true)}>
                  <Plus className="h-4 w-4" /> Record Downloads
                </Button>
              </>
            )}
          </div>
        }
      />

      {realtime.lastEventSummary && realtime.lastEventAt && realtime.status === 'connected' && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D3F4E0] bg-[#F3FDF7] px-4 py-2 text-xs text-[#15803D]">
          <span className="flex items-center gap-2 font-medium">
            <Wifi className="h-3.5 w-3.5 shrink-0" />
            <span>Live update received: {realtime.lastEventSummary}</span>
          </span>
          <span className="font-mono text-[11px] text-[#16A34A]">
            {formatIstDateTime(realtime.lastEventAt)}
          </span>
        </div>
      )}

      {/* Unified Date + Platform + Application Filter Bar */}
      <DateRangeFilterBar
        value={dateRange}
        onChange={setDateRange}
        extendedPresets
        defaultCustomEndDate={pub?.storeDownloads.latestAvailableDate}
        idPrefix="analytics-date"
        className="mb-6"
        rightSlot={
          <>
            {dateRange.preset === 'custom' && pub?.storeDownloads.latestAvailableDate && (
              <button
                type="button"
                onClick={handleJumpToLatestStoreDay}
                className="rounded-full bg-[#EEF0FF] px-3 py-1.5 text-[11px] font-semibold text-[#4F46E5] transition-colors hover:bg-[#DCE0FE] cursor-pointer whitespace-nowrap"
              >
                Latest Store Day ({formatShortDate(pub.storeDownloads.latestAvailableDate)})
              </button>
            )}

            {/* Platform Segmented Pill */}
            <div className="inline-flex items-center gap-1 rounded-full border border-[#ECEEF5] bg-white p-1 shadow-[0_2px_8px_rgba(15,23,42,0.03)]">
              {PLATFORMS.map((pl) => (
                <button
                  key={pl.key || 'all'}
                  type="button"
                  onClick={() => setPlatform(pl.key)}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                    platform === pl.key
                      ? 'bg-[#EEF0FF] font-semibold text-[#4F46E5]'
                      : 'text-[#5D657A] hover:text-[#0E1117]'
                  }`}
                >
                  {pl.label}
                </button>
              ))}
            </div>

            <select
              id="analytics-game-filter"
              name="analyticsGameId"
              aria-label="Filter analytics by application"
              value={gameId}
              onChange={(e) => setGameId(e.target.value)}
              className="h-10 rounded-full border border-[#ECEEF5] bg-white pr-8 pl-4 text-xs font-medium text-[#0E1117] shadow-[0_2px_8px_rgba(15,23,42,0.03)] focus:border-[#8B92F6]"
            >
              <option value="">All Applications</option>
              {gamesList.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </>
        }
      />

      {loading && !pub ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-36 animate-pulse rounded-[22px] border border-[#ECEEF5] bg-white"
              />
            ))}
          </div>
          <TableSkeleton rows={7} cols={6} />
        </div>
      ) : error || !pub ? (
        <ErrorState message={error || 'Unable to load analytics.'} onRetry={() => void loadAnalytics()} />
      ) : (
        <div className="space-y-8">
          {/* ================================================================ */}
          {/* SECTION A: ACQUISITION & ACTIVITY                                */}
          {/* ================================================================ */}
          <section aria-label="Acquisition and Activity">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold tracking-wide text-[#0E1117] uppercase">
                  Acquisition &amp; Activity
                </h2>
                <p className="mt-0.5 text-xs text-[#8E95A9]">
                  Official store acquisition reports, registered device snapshot, and verified returning session activity across all installs.
                </p>
              </div>
              {pub.storeDownloads.lastUpdatedAt && (
                <span className="text-[11px] text-[#8E95A9]">
                  Last store sync: {formatIstDateTime(pub.storeDownloads.lastUpdatedAt)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {/* 1. Total Downloads */}
              <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <Download className="h-4 w-4 text-[#4F46E5]" />
                    <span>Total Downloads</span>
                  </div>
                  {canRecordDownloads &&
                    (syncStatus?.googlePlayConfigured || syncStatus?.appleConfigured ? (
                      <button
                        type="button"
                        disabled={syncingStores}
                        onClick={() => void handleSyncStoresNow()}
                        className="inline-flex items-center gap-1 rounded-full bg-[#F4F5FA] px-2.5 py-0.5 text-[11px] font-semibold text-[#5D657A] transition-colors hover:bg-[#E7E9F4] hover:text-[#0E1117] cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${syncingStores ? 'animate-spin' : ''}`} />
                        {syncingStores ? 'Syncing' : 'Sync Stores'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDownloadsModalOpen(true)}
                        className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4F46E5] transition-colors hover:bg-[#DCE0FE] cursor-pointer"
                      >
                        {pub.storeDownloads.hasStoreData ? 'Import' : '+ Connect'}
                      </button>
                    ))}
                </div>
                <div className="mt-4">
                  {pub.storeDownloads.rangeStatus === 'PENDING_STORE_REPORT' ? (
                    <>
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="font-display text-[28px] leading-none font-semibold tracking-tight text-[#5D657A]">
                          Pending
                        </span>
                        <span className="rounded-full bg-[#FFF8EB] px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309]">
                          24–48h store lag
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-[#8E95A9]">
                        Play &amp; App Store publish{' '}
                        <strong className="font-medium text-[#5D657A]">
                          {formatShortDate(pub.storeDownloads.fromDate)}
                        </strong>{' '}
                        reports 24–48h later.
                        {pub.storeDownloads.latestAvailableDate && (
                          <>
                            {' '}
                            Latest:{' '}
                            <button
                              type="button"
                              onClick={handleJumpToLatestStoreDay}
                              className="font-semibold text-[#4F46E5] underline-offset-2 hover:underline cursor-pointer"
                            >
                              {formatShortDate(pub.storeDownloads.latestAvailableDate)} (
                              {formatNumber(pub.storeDownloads.latestAvailableDayDownloads ?? 0)})
                            </button>
                          </>
                        )}
                      </p>
                    </>
                  ) : pub.storeDownloads.rangeStatus === 'NO_DATA_IN_RANGE' ? (
                    <>
                      <div className="font-display text-[32px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                        0
                      </div>
                      <p className="mt-2 text-xs text-[#8E95A9]">
                        No store downloads in selected range
                        {pub.storeDownloads.earliestAvailableDate &&
                          pub.storeDownloads.latestAvailableDate &&
                          ` · Synced ${formatShortDate(pub.storeDownloads.earliestAvailableDate)} – ${formatShortDate(pub.storeDownloads.latestAvailableDate)}`}
                      </p>
                    </>
                  ) : pub.storeDownloads.hasStoreData ? (
                    <>
                      <div className="font-display text-[32px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                        {formatOptionalCount(pub.storeDownloads.totalDownloads)}
                      </div>
                      <p className="mt-2 text-xs text-[#8E95A9]">
                        Play: {formatOptionalCount(pub.storeDownloads.androidDownloads)} · iOS:{' '}
                        {formatOptionalCount(pub.storeDownloads.iosDownloads)}
                        {pub.storeDownloads.latestAvailableDate && (
                          <span className="mt-0.5 block text-[11px] text-[#9DA4B8]">
                            Store reports finalized through{' '}
                            {formatShortDate(pub.storeDownloads.latestAvailableDate)}
                          </span>
                        )}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="font-display text-[26px] leading-none font-semibold tracking-tight text-[#8E95A9]">
                        Unavailable
                      </div>
                      <p className="mt-2 text-xs text-[#8E95A9]">
                        Connect or import Play &amp; App Store download reports
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* 2. Registered Devices */}
              <Link
                href={`/devices?preset=all${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#D7DCF4]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <Smartphone className="h-4 w-4 text-[#0E1117]" />
                    <span>Registered Devices</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4F46E5] tabular-nums">
                      +{formatNumber(pub.devices.registeredInRange)} in range
                    </span>
                    <ArrowUpRight className="h-4 w-4 text-[#8E95A9] transition-colors group-hover:text-[#0E1117]" />
                  </div>
                </div>
                <div className="mt-4">
                  <div className="font-display text-[32px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                    {formatNumber(pub.devices.totalRegistered)}
                  </div>
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    Android: {formatNumber(pub.devices.androidRegistered)} · iOS:{' '}
                    {formatNumber(pub.devices.iosRegistered)}
                  </p>
                </div>
              </Link>

              {/* 3. Active Players (30d) — Verified Repeat Sessions Across ALL Installs */}
              <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <Activity className="h-4 w-4 text-[#4F46E5]" />
                    <span>Active Players (30d)</span>
                  </div>
                  <span className="rounded-full bg-[#F4F5FA] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#5D657A] tabular-nums">
                    24h: {formatNumber(pub.devices.activePlayers24h ?? 0)} · 7d:{' '}
                    {formatNumber(pub.devices.activePlayers7d ?? 0)}
                  </span>
                </div>
                <div className="mt-4">
                  <div className="font-display text-[32px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                    {formatNumber(pub.devices.activePlayers30d ?? pub.devices.activeDevices)}
                  </div>
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    Verified returning installations (all permissions) ·{' '}
                    {formatNumber(pub.devices.activeInRange)} in range
                  </p>
                </div>
              </div>

              {/* 4. Confirmed Uninstalls — Never Conflated With Unregistered Tokens */}
              <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <UserMinus className="h-4 w-4 text-[#8E95A9]" />
                    <span>Confirmed Uninstalls</span>
                  </div>
                  <span className="rounded-full bg-[#F4F5FA] px-2.5 py-0.5 text-[10.5px] font-medium text-[#5D657A]">
                    Store report
                  </span>
                </div>
                <div className="mt-4">
                  {pub.devices.confirmedUninstalls !== null &&
                  pub.devices.confirmedUninstalls !== undefined ? (
                    <div className="font-display text-[32px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                      {formatNumber(pub.devices.confirmedUninstalls)}
                    </div>
                  ) : (
                    <div className="font-display text-[26px] leading-none font-semibold tracking-tight text-[#8E95A9]">
                      Unavailable
                    </div>
                  )}
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    Store uninstall data required; unregistered tokens are not counted as uninstalls
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION B: NOTIFICATION AUDIENCE                                 */}
          {/* ================================================================ */}
          <section aria-label="Notification Audience">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold tracking-wide text-[#0E1117] uppercase">
                  Notification Audience
                </h2>
                <p className="mt-0.5 text-xs text-[#8E95A9]">
                  Current permission snapshot and exact mutually-exclusive push eligibility breakdown across registered devices.
                </p>
              </div>
              <Link
                href={`/devices?preset=all${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline"
              >
                Inspect All Devices <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {/* 1. Notifications Allowed */}
              <Link
                href={`/devices?preset=all&permissionStatus=GRANTED${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#D3F4E0]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <Bell className="h-4 w-4 text-[#16A34A]" />
                    <span>Notifications Allowed</span>
                  </div>
                  <span className="rounded-full bg-[#EDFBF3] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#15803D] tabular-nums">
                    {formatPercent(pub.devices.permissions.optInRatePct)}
                  </span>
                </div>
                <div className="mt-4">
                  <div className="font-display text-[32px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                    {formatNumber(pub.devices.permissions.granted)}
                  </div>
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    {pub.devices.permissions.provisional > 0
                      ? `Plus ${formatNumber(pub.devices.permissions.provisional)} quiet (iOS) · `
                      : ''}
                    of {formatNumber(pub.devices.totalRegistered)} registered devices
                  </p>
                </div>
              </Link>

              {/* 2. Notifications Denied */}
              <Link
                href={`/devices?preset=all&permissionStatus=DENIED${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#FECACA]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <BellOff className="h-4 w-4 text-[#DC2626]" />
                    <span>Notifications Denied</span>
                  </div>
                  <span className="rounded-full bg-[#FEF2F2] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#B91C1C] tabular-nums">
                    {formatPercent(
                      pub.devices.permissions.deniedRatePct ??
                        (pub.devices.totalRegistered > 0
                          ? (pub.devices.permissions.denied / pub.devices.totalRegistered) * 100
                          : null),
                    )}
                  </span>
                </div>
                <div className="mt-4">
                  <div className="font-display text-[32px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                    {formatNumber(pub.devices.permissions.denied)}
                  </div>
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    of {formatNumber(pub.devices.totalRegistered)} registered devices
                  </p>
                </div>
              </Link>

              {/* 3. Ready to Notify */}
              <Link
                href={`/devices?preset=all&eligibility=ELIGIBLE${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#D7DCF4]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <ShieldCheck className="h-4 w-4 text-[#4F46E5]" />
                    <span>Ready to Notify</span>
                  </div>
                  <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#4F46E5] tabular-nums">
                    {formatPercent(pub.notifications.rates.eligibleVsRegisteredPct)}
                  </span>
                </div>
                <div className="mt-4">
                  <div className="font-display text-[32px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                    {formatNumber(pub.devices.eligibleDevices)}
                  </div>
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    Android: {formatNumber(pub.devices.androidEligible)} · iOS:{' '}
                    {formatNumber(pub.devices.iosEligible)}
                  </p>
                </div>
              </Link>

              {/* 4. Ineligible Devices (With Exact Granted-but-Ineligible Breakdown) */}
              <Link
                href={`/devices?preset=all&eligibility=INELIGIBLE${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#FDE8C0]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <ShieldAlert className="h-4 w-4 text-[#B45309]" />
                    <span>Ineligible Devices</span>
                  </div>
                  <span className="rounded-full bg-[#FFF8EB] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#B45309] tabular-nums">
                    {formatPercent(
                      pub.devices.totalRegistered > 0
                        ? ((pub.devices.ineligibleDevices ??
                            Math.max(0, pub.devices.totalRegistered - pub.devices.eligibleDevices)) /
                            pub.devices.totalRegistered) *
                            100
                        : null,
                    )}
                  </span>
                </div>
                <div className="mt-4">
                  <div className="font-display text-[32px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                    {formatNumber(
                      pub.devices.ineligibleDevices ??
                        Math.max(0, pub.devices.totalRegistered - pub.devices.eligibleDevices),
                    )}
                  </div>
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    {formatNumber(pub.devices.exclusionBreakdown?.grantedButIneligibleTotal ?? 0)}{' '}
                    granted but ineligible · {formatNumber(pub.devices.permissions.denied)} denied
                  </p>
                </div>
              </Link>
            </div>

            {/* Compact Mutually-Exclusive Eligibility & Token Breakdown Strip (Zero Double-Counting) */}
            {pub.devices.totalRegistered > 0 && (
              <div className="mt-4 rounded-[20px] border border-[#ECEEF5] bg-white px-5 py-4 shadow-[0_2px_10px_rgba(15,23,42,0.02)]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#0E1117]">
                    Eligibility &amp; Exclusion Breakdown ({formatNumber(pub.devices.totalRegistered)}{' '}
                    registered · mutually exclusive)
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5D657A]">
                    <span>
                      Valid tokens:{' '}
                      <strong className="font-mono text-[#15803D] tabular-nums">
                        {formatNumber(pub.devices.tokenHealth.valid)}
                      </strong>
                    </span>
                    <span className="text-[#CBD1E0]">·</span>
                    <Link
                      href={`/devices?preset=all&tokenStatus=UNREGISTERED${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                      className="hover:text-[#4F46E5] hover:underline"
                    >
                      Unregistered:{' '}
                      <strong className="font-mono text-[#B45309] tabular-nums">
                        {formatNumber(pub.devices.tokenHealth.unregistered)}
                      </strong>
                    </Link>
                    {pub.devices.tokenHealth.invalid + pub.devices.tokenHealth.stale > 0 && (
                      <>
                        <span className="text-[#CBD1E0]">·</span>
                        <span>
                          Invalid/Stale:{' '}
                          <strong className="font-mono text-[#DC2626] tabular-nums">
                            {formatNumber(
                              pub.devices.tokenHealth.invalid + pub.devices.tokenHealth.stale,
                            )}
                          </strong>
                        </span>
                      </>
                    )}
                    {pub.devices.permissions.notDetermined + pub.devices.permissions.unknown > 0 && (
                      <>
                        <span className="text-[#CBD1E0]">·</span>
                        <span>
                          Permission unknown:{' '}
                          <strong className="font-mono text-[#5D657A] tabular-nums">
                            {formatNumber(
                              pub.devices.permissions.notDetermined +
                                pub.devices.permissions.unknown,
                            )}
                          </strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Proportional Bar */}
                {(() => {
                  const ex = pub.devices.exclusionBreakdown;
                  const ready = pub.devices.eligibleDevices;
                  const grantedInelig = ex?.grantedButIneligibleTotal ?? 0;
                  const deniedValid = ex?.permissionDeniedValidToken ?? 0;
                  const deniedInactive = ex?.permissionDeniedInactiveToken ?? 0;
                  const other =
                    (ex?.deviceDisabledOrRevoked ?? 0) +
                    (ex?.gameTargetingPaused ?? 0) +
                    (ex?.otherIneligible ?? 0);
                  const total = Math.max(pub.devices.totalRegistered, 1);

                  return (
                    <>
                      <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-[#F1F3F9]">
                        {ready > 0 && (
                          <div
                            className="h-full bg-[#4F46E5] transition-all duration-500"
                            style={{ width: `${(ready / total) * 100}%` }}
                          />
                        )}
                        {grantedInelig > 0 && (
                          <div
                            className="h-full bg-[#F59E0B] transition-all duration-500"
                            style={{ width: `${(grantedInelig / total) * 100}%` }}
                          />
                        )}
                        {deniedValid > 0 && (
                          <div
                            className="h-full bg-[#F87171] transition-all duration-500"
                            style={{ width: `${(deniedValid / total) * 100}%` }}
                          />
                        )}
                        {deniedInactive > 0 && (
                          <div
                            className="h-full bg-[#CBD1E6] transition-all duration-500"
                            style={{ width: `${(deniedInactive / total) * 100}%` }}
                          />
                        )}
                        {other > 0 && (
                          <div
                            className="h-full bg-[#94A3B8] transition-all duration-500"
                            style={{ width: `${(other / total) * 100}%` }}
                          />
                        )}
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-[#5D657A]">
                        <Link
                          href={`/devices?preset=all&eligibility=ELIGIBLE${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                          className="inline-flex items-center gap-1.5 hover:text-[#4F46E5]"
                        >
                          <span className="h-2.5 w-2.5 rounded-full bg-[#4F46E5]" />
                          Allowed &amp; Eligible:{' '}
                          <strong className="font-mono text-[#0E1117] tabular-nums">
                            {formatNumber(ready)}
                          </strong>
                        </Link>
                        <Link
                          href={`/devices?preset=all&eligibility=GRANTED_INELIGIBLE${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                          className="inline-flex items-center gap-1.5 hover:text-[#B45309]"
                        >
                          <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" />
                          Granted, Unregistered/Inactive Token:{' '}
                          <strong className="font-mono text-[#0E1117] tabular-nums">
                            {formatNumber(grantedInelig)}
                          </strong>
                        </Link>
                        <Link
                          href={`/devices?preset=all&permissionStatus=DENIED&tokenStatus=VALID${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                          className="inline-flex items-center gap-1.5 hover:text-[#DC2626]"
                        >
                          <span className="h-2.5 w-2.5 rounded-full bg-[#F87171]" />
                          Denied (Valid Token):{' '}
                          <strong className="font-mono text-[#0E1117] tabular-nums">
                            {formatNumber(deniedValid)}
                          </strong>
                        </Link>
                        {deniedInactive > 0 && (
                          <Link
                            href={`/devices?preset=all&permissionStatus=DENIED&tokenStatus=UNREGISTERED${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                            className="inline-flex items-center gap-1.5 hover:text-[#0E1117]"
                          >
                            <span className="h-2.5 w-2.5 rounded-full bg-[#CBD1E6]" />
                            Denied &amp; Unregistered Token:{' '}
                            <strong className="font-mono text-[#0E1117] tabular-nums">
                              {formatNumber(deniedInactive)}
                            </strong>
                          </Link>
                        )}
                        {other > 0 && (
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#94A3B8]" />
                            Paused/Disabled:{' '}
                            <strong className="font-mono text-[#0E1117] tabular-nums">
                              {formatNumber(other)}
                            </strong>
                          </span>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>
            )}
          </section>

          {/* ================================================================ */}
          {/* SECTION C: NOTIFICATION PERFORMANCE                              */}
          {/* ================================================================ */}
          <section aria-label="Notification Performance">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-bold tracking-wide text-[#0E1117] uppercase">
                  Notification Performance
                </h2>
                <p className="mt-0.5 text-xs text-[#8E95A9]">
                  Executed campaign reconciliation and device events in {activePresetLabel}
                  {(pub.notifications.totalCampaigns ?? 0) > 0 &&
                    ` · ${formatNumber(pub.notifications.totalCampaigns ?? 0)} sent campaigns`}
                  {(pub.notifications.draftOrScheduledCampaigns ?? 0) > 0 &&
                    ` (${formatNumber(pub.notifications.draftOrScheduledCampaigns ?? 0)} unsent drafts excluded)`}
                </p>
              </div>
              <Link
                href={`/history${gameId ? `?gameId=${gameId}` : ''}`}
                className="inline-flex items-center gap-1 rounded-full border border-[#ECEEF5] bg-white px-3 py-1.5 text-xs font-semibold text-[#0E1117] transition-colors hover:border-[#111318] hover:bg-[#111318] hover:text-white"
              >
                Campaign History <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              {/* 1. Targeted Recipients */}
              <div className="flex flex-col justify-between rounded-[22px] border border-[#ECEEF5] bg-white p-4.5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <Users className="h-3.5 w-3.5 text-[#0E1117]" /> Targeted Recipients
                  </span>
                </div>
                <div className="mt-3">
                  <p className="font-display text-[28px] leading-none font-semibold text-[#0E1117] tabular-nums">
                    {formatNumber(pub.notifications.targetedRecipients ?? pub.notifications.submitted)}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#8E95A9]">
                    {formatNumber(pub.notifications.totalCampaigns ?? 0)} sent campaigns ·{' '}
                    {formatNumber(pub.notifications.submitted)} attempts
                  </p>
                </div>
              </div>

              {/* 2. Accepted Sends */}
              <div className="flex flex-col justify-between rounded-[22px] border border-[#ECEEF5] bg-white p-4.5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <Send className="h-3.5 w-3.5 text-[#4F46E5]" /> Accepted Sends
                  </span>
                  <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4F46E5] tabular-nums">
                    {formatPercent(pub.notifications.rates.fcmAcceptanceRatePct)}
                  </span>
                </div>
                <div className="mt-3">
                  <p className="font-display text-[28px] leading-none font-semibold text-[#0E1117] tabular-nums">
                    {formatNumber(pub.notifications.fcmAccepted)}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#8E95A9]">
                    of {formatNumber(pub.notifications.submitted)} attempts accepted
                  </p>
                </div>
              </div>

              {/* 3. Confirmed Delivered */}
              <div className="flex flex-col justify-between rounded-[22px] border border-[#ECEEF5] bg-white p-4.5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#0284C7]" /> Confirmed Delivered
                  </span>
                  {pub.notifications.rates.deliveryRatePct !== null &&
                    pub.notifications.rates.deliveryRatePct !== undefined && (
                      <span className="rounded-full bg-[#E0F2FE] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0369A1] tabular-nums">
                        {formatPercent(pub.notifications.rates.deliveryRatePct)}
                      </span>
                    )}
                </div>
                <div className="mt-3">
                  {pub.notifications.confirmedDelivered !== null &&
                  pub.notifications.confirmedDelivered !== undefined ? (
                    <p className="font-display text-[28px] leading-none font-semibold text-[#0E1117] tabular-nums">
                      {formatNumber(pub.notifications.confirmedDelivered)}
                    </p>
                  ) : (
                    <p className="font-display text-[22px] leading-none font-semibold text-[#8E95A9]">
                      Unavailable
                    </p>
                  )}
                  <p className="mt-1.5 text-[11px] text-[#8E95A9]">
                    {formatNumber(pub.notifications.unconfirmedDeliveries ?? 0)} unconfirmed (of
                    accepted)
                  </p>
                </div>
              </div>

              {/* 4. Unique Clicks (Primary Sent-Based CTR!) */}
              <div className="flex flex-col justify-between rounded-[22px] border border-[#ECEEF5] bg-white p-4.5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <MousePointerClick className="h-3.5 w-3.5 text-[#16A34A]" /> Unique Clicks
                  </span>
                  <span className="rounded-full bg-[#EDFBF3] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#15803D] tabular-nums">
                    {formatPercent(
                      pub.notifications.rates.sentBasedCtrPct ??
                        pub.notifications.rates.clickRateVsAcceptedPct,
                    )}
                  </span>
                </div>
                <div className="mt-3">
                  <p className="font-display text-[28px] leading-none font-semibold text-[#15803D] tabular-nums">
                    {formatNumber(pub.notifications.uniqueClicks ?? pub.notifications.clicked)}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#8E95A9]">
                    Sent-based CTR:{' '}
                    <strong className="font-mono text-[#0E1117]">
                      {formatPercent(
                        pub.notifications.rates.sentBasedCtrPct ??
                          pub.notifications.rates.clickRateVsAcceptedPct,
                      )}
                    </strong>
                    {pub.notifications.deliveryCoverageReliable &&
                    pub.notifications.rates.clickRateVsConfirmedDeliveredPct !== null &&
                    pub.notifications.rates.clickRateVsConfirmedDeliveredPct !== undefined
                      ? ` · ${formatPercent(pub.notifications.rates.clickRateVsConfirmedDeliveredPct)} of delivered`
                      : ''}
                  </p>
                </div>
              </div>

              {/* 5. Failed Sends */}
              <div className="flex flex-col justify-between rounded-[22px] border border-[#ECEEF5] bg-white p-4.5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <AlertTriangle className="h-3.5 w-3.5 text-[#DC2626]" /> Failed Sends
                  </span>
                  <span className="rounded-full bg-[#FEF2F2] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B91C1C] tabular-nums">
                    {formatPercent(
                      pub.notifications.rates.attemptFailureRatePct ??
                        (pub.notifications.submitted > 0
                          ? (pub.notifications.failed / pub.notifications.submitted) * 100
                          : null),
                    )}
                  </span>
                </div>
                <div className="mt-3">
                  <p className="font-display text-[28px] leading-none font-semibold text-[#DC2626] tabular-nums">
                    {formatNumber(pub.notifications.failed)}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#8E95A9]">
                    {formatNumber(pub.notifications.failedPermanent)} permanent ·{' '}
                    {formatNumber(pub.notifications.failedTransient)} retryable
                    {(pub.notifications.retryAttempts ?? 0) > 0
                      ? ` · ${formatNumber(pub.notifications.retryAttempts ?? 0)} retries`
                      : ''}
                  </p>
                </div>
              </div>

              {/* 6. Pending / Unreconciled Recipients */}
              <div
                className={`flex flex-col justify-between rounded-[22px] border bg-white p-4.5 shadow-[0_2px_12px_rgba(15,23,42,0.03)] ${
                  (pub.notifications.unreconciledRecipients ?? 0) > 0
                    ? 'border-[#FDE68A] bg-[#FFFDF5]'
                    : 'border-[#ECEEF5]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
                    <Clock className="h-3.5 w-3.5 text-[#5D657A]" /> Pending / Unreconciled
                  </span>
                  {(pub.notifications.unreconciledRecipients ?? 0) > 0 ? (
                    <span className="rounded-full bg-[#FFF8EB] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                      Check
                    </span>
                  ) : (
                    <span className="rounded-full bg-[#EDFBF3] px-2 py-0.5 text-[10px] font-semibold text-[#15803D]">
                      Reconciled
                    </span>
                  )}
                </div>
                <div className="mt-3">
                  <p className="font-display text-[28px] leading-none font-semibold text-[#0E1117] tabular-nums">
                    {formatNumber(
                      (pub.notifications.pending ?? 0) +
                        (pub.notifications.unreconciledRecipients ?? 0),
                    )}
                  </p>
                  <p className="mt-1.5 text-[11px] text-[#8E95A9]">
                    {formatNumber(pub.notifications.pending ?? 0)} pending ·{' '}
                    {formatNumber(pub.notifications.skipped ?? 0)} skipped ·{' '}
                    {formatNumber(pub.notifications.unreconciledRecipients ?? 0)} unreconciled
                  </p>
                </div>
              </div>
            </div>

            {pub.notifications.deliveryTelemetryNote && (
              <div className="mt-4 flex items-start gap-2.5 rounded-[18px] border border-[#DCE0FE] bg-[#F6F7FF] px-4 py-3 text-xs text-[#5D657A]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" />
                <p className="leading-relaxed">
                  <strong className="font-semibold text-[#0E1117]">Delivery Tracking Note:</strong>{' '}
                  {pub.notifications.deliveryTelemetryNote}
                </p>
              </div>
            )}
          </section>

          {/* Daily Delivery Trend & Failure Diagnostics */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8">
              <h2 className="font-display text-base font-bold text-[#0E1117]">
                Daily Delivery &amp; Clicks (IST)
              </h2>
              <p className="mt-0.5 mb-5 text-xs text-[#8E95A9]">
                Daily sent, failed, displayed, and clicked counts in {activePresetLabel}.
              </p>
              {pub.dailySeries.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 className="h-5 w-5" />}
                  title="No daily events in this range"
                  description="Send a campaign or expand the date range to inspect daily notification performance."
                />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={pub.dailySeries}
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
                        name="Sent (Accepted)"
                        fill="#7C83F7"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar dataKey="failed" name="Failed" fill="#F08080" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="displayed" name="Displayed" fill="#38BDF8" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="clicked" name="Clicked" fill="#16A34A" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-4">
              <h2 className="font-display text-base font-bold text-[#0E1117]">Failure Diagnostics</h2>
              <p className="mt-0.5 mb-4 text-xs text-[#8E95A9]">
                Why notifications could not be delivered in {activePresetLabel}.
              </p>
              {pub.errorBreakdown.length === 0 ? (
                <div className="rounded-[18px] border border-dashed border-[#DDE1EE] bg-[#FAFBFD] p-8 text-center text-xs text-[#8E95A9]">
                  Zero failed sends recorded in this range.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pub.errorBreakdown.map((errRow) => {
                    const info = humanFailureReason(errRow.errorCode, errRow.status);
                    return (
                      <div
                        key={`${errRow.errorCode}-${errRow.status}`}
                        className="flex items-start justify-between gap-3 rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0E1117]">{info.title}</p>
                          <p className="mt-1 leading-relaxed text-[11px] text-[#5D657A]">
                            {info.description}
                          </p>
                          <div className="mt-2">
                            <StatusBadge status={info.badgeStatus} label={info.badgeLabel} />
                          </div>
                        </div>
                        <span
                          className={`shrink-0 font-display text-xl font-bold tabular-nums ${
                            info.isAutoCleaned ? 'text-[#B45309]' : 'text-[#DC2626]'
                          }`}
                        >
                          {formatNumber(errRow.count)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>

          {/* Application-Wise Performance Table */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F3F9] px-6 py-5">
              <div>
                <h2 className="font-display text-base font-bold text-[#0E1117]">
                  Application-Wise Performance
                </h2>
                <p className="mt-0.5 text-xs text-[#8E95A9]">
                  Reconciled downloads, registered devices, verified active players, audience eligibility, and campaign performance per application.
                </p>
              </div>
              {canRecordDownloads && (
                <Button variant="secondary" size="sm" onClick={() => setDownloadsModalOpen(true)}>
                  <Upload className="h-3.5 w-3.5" /> Import Store Downloads
                </Button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                  <tr>
                    <th className="px-6 py-3.5">Application</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Downloads</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Registered</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Active (30d)</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Allowed / Denied</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Ready to Notify</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Sent</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Delivered</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Unique Clicks</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">CTR</th>
                    <th className="px-6 py-3.5 text-right" aria-label="Open" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F9]">
                  {pub.perGame.map((row) => {
                    // Always display honest sent-based CTR as primary unless confirmed delivery coverage is statistically reliable
                    const rowCtr = row.rates.clickRateVsAcceptedPct;
                    return (
                      <tr key={row.id} className="group transition-colors hover:bg-[#F8F9FC]">
                        <td className="px-6 py-3.5">
                          <Link
                            href={`/games/${row.id}`}
                            className="font-semibold text-[#0E1117] transition-colors hover:text-[#4F46E5]"
                          >
                            {row.name}
                          </Link>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#8E95A9]">
                            <span className="font-mono">{row.packageId}</span>
                            {row.iosRegistered > 0 && (
                              <span className="rounded-full bg-[#111318] px-1.5 py-0.5 text-[9.5px] font-semibold text-white">
                                iOS {formatNumber(row.iosRegistered)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#4F46E5] tabular-nums">
                          {row.storeDownloads !== null ? (
                            formatNumber(row.storeDownloads)
                          ) : pub.storeDownloads.rangeStatus === 'PENDING_STORE_REPORT' ? (
                            <span
                              title="Play & App Store publish daily download reports 24–48 hours later"
                              className="rounded-full bg-[#FFF8EB] px-2 py-0.5 font-sans text-[10.5px] font-medium text-[#B45309]"
                            >
                              Pending
                            </span>
                          ) : pub.storeDownloads.rangeStatus === 'NO_DATA_IN_RANGE' ? (
                            <span className="text-[#8E95A9]">0</span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#0E1117] whitespace-nowrap tabular-nums">
                          <span>{formatNumber(row.totalRegistered)}</span>
                          {row.registeredInRange > 0 && (
                            <span className="ml-1 text-[10.5px] font-medium text-[#4F46E5]">
                              (+{formatNumber(row.registeredInRange)})
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                          {formatNumber(row.activeDevices)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                          <span className="font-semibold text-[#15803D]">
                            {formatNumber(row.permissions.granted)}
                          </span>
                          <span className="mx-1 text-[#CBD1E0]">/</span>
                          <span
                            className={
                              row.permissions.denied > 0
                                ? 'font-semibold text-[#DC2626]'
                                : 'text-[#8E95A9]'
                            }
                          >
                            {formatNumber(row.permissions.denied)}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                          {formatNumber(row.eligibleDevices)}
                        </td>
                        <td
                          className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#0E1117] whitespace-nowrap tabular-nums"
                          title={`${formatNumber(row.fcmAccepted)} accepted of ${formatNumber(row.messagesSubmitted)} attempts (${formatNumber(row.failedSends)} failed)`}
                        >
                          {formatNumber(row.fcmAccepted)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                          {row.confirmedDelivered !== null && row.confirmedDelivered !== undefined
                            ? formatNumber(row.confirmedDelivered)
                            : '—'}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                          {formatNumber(row.clicked)}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                          {formatPercent(rowCtr)}
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <Link href={`/games/${row.id}`} className="inline-flex">
                            <CircleActionIcon className="h-7 w-7" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Recent Confirmed Clicks */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F3F9] px-6 py-5">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EDFBF3] text-[#15803D]">
                  <MousePointerClick className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-base font-bold text-[#0E1117]">
                    Recent Confirmed Clicks
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8E95A9]">
                    Individual notification open and action tap events reported by player devices.
                  </p>
                </div>
              </div>
              <Link
                href={`/history${gameId ? `?gameId=${gameId}` : ''}`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline"
              >
                All Campaigns <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {pub.recentClicks.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8E95A9]">
                No confirmed notification click or open events recorded in this date range yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                    <tr>
                      <th className="px-6 py-3.5">Campaign</th>
                      <th className="px-4 py-3.5">Application</th>
                      <th className="px-4 py-3.5">Device &amp; Platform</th>
                      <th className="px-4 py-3.5">Event</th>
                      <th className="px-4 py-3.5">Notification ID</th>
                      <th className="px-6 py-3.5 text-right">Clicked At (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {pub.recentClicks.map((clk) => (
                      <tr key={clk.id} className="transition-colors hover:bg-[#F8F9FC]">
                        <td className="px-6 py-3.5">
                          <Link
                            href={`/history/${clk.campaignId}`}
                            className="font-semibold text-[#0E1117] hover:text-[#4F46E5]"
                          >
                            {clk.campaignName}
                          </Link>
                          <p className="mt-0.5 max-w-xs truncate text-xs text-[#8E95A9]">
                            {clk.notificationTitle}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-medium text-[#0E1117]">
                          {clk.gameName}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                clk.platform === 'IOS'
                                  ? 'bg-[#111318] text-white'
                                  : 'bg-[#EDFBF3] text-[#15803D]'
                              }`}
                            >
                              {clk.platform === 'IOS' ? 'iOS' : 'Android'}
                            </span>
                            <span className="text-xs text-[#5D657A]">
                              {clk.deviceModel || clk.fcmTokenMasked}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            status="COMPLETED"
                            label={humanStatusLabel(clk.eventType)}
                          />
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[11px] text-[#8E95A9]">
                          {clk.notificationId ? `${clk.notificationId.slice(0, 20)}…` : '—'}
                        </td>
                        <td className="px-6 py-3.5 text-right font-mono text-xs whitespace-nowrap text-[#5D657A] tabular-nums">
                          {formatIstDateTime(clk.occurredAtUtc)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Record / Import Store Downloads Modal */}
      <Modal
        open={downloadsModalOpen}
        onClose={() => setDownloadsModalOpen(false)}
        title="Record Store-Reported Downloads"
        description="Log genuine daily download counts from Google Play Console or Apple App Store Connect. Existing dates update cleanly without duplicates."
        maxWidth="max-w-xl"
      >
        <div className="mb-5 inline-flex rounded-full bg-[#F4F5FA] p-1">
          <button
            type="button"
            onClick={() => setImportMode('single')}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              importMode === 'single' ? 'bg-white text-[#0E1117] shadow-xs' : 'text-[#5D657A]'
            }`}
          >
            Quick Single Entry
          </button>
          <button
            type="button"
            onClick={() => setImportMode('csv')}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              importMode === 'csv' ? 'bg-white text-[#0E1117] shadow-xs' : 'text-[#5D657A]'
            }`}
          >
            Bulk CSV Paste
          </button>
        </div>

        <form onSubmit={(e) => void handleSaveStoreDownloads(e)} className="space-y-4">
          {importMode === 'single' ? (
            <>
              <div>
                <label htmlFor="dl-game" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                  Game *
                </label>
                <select
                  id="dl-game"
                  required
                  value={dlGameId}
                  onChange={(e) => setDlGameId(e.target.value)}
                  className={MODAL_INPUT_CLS}
                >
                  {gamesList.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.packageId})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div>
                  <label htmlFor="dl-platform" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                    Store Platform *
                  </label>
                  <select
                    id="dl-platform"
                    value={dlPlatform}
                    onChange={(e) => setDlPlatform(e.target.value as 'ANDROID' | 'IOS')}
                    className={MODAL_INPUT_CLS}
                  >
                    <option value="ANDROID">Android · Play</option>
                    <option value="IOS">iOS · App Store</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="dl-date" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                    Report Date *
                  </label>
                  <input
                    id="dl-date"
                    type="date"
                    required
                    value={dlDate}
                    onChange={(e) => setDlDate(e.target.value)}
                    className={MODAL_INPUT_CLS}
                  />
                </div>
                <div>
                  <label htmlFor="dl-count" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                    Downloads *
                  </label>
                  <input
                    id="dl-count"
                    type="number"
                    min={0}
                    required
                    value={dlCount}
                    onChange={(e) => setDlCount(e.target.value)}
                    placeholder="e.g. 1250"
                    className={`${MODAL_INPUT_CLS} font-mono`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="dl-source" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                    Reporting Source
                  </label>
                  <select
                    id="dl-source"
                    value={dlSource}
                    onChange={(e) =>
                      setDlSource(
                        e.target.value as
                          | 'MANUAL_IMPORT'
                          | 'GOOGLE_PLAY_API'
                          | 'APP_STORE_CONNECT_API',
                      )
                    }
                    className={MODAL_INPUT_CLS}
                  >
                    <option value="MANUAL_IMPORT">Manual Store Export</option>
                    <option value="GOOGLE_PLAY_API">Google Play Console</option>
                    <option value="APP_STORE_CONNECT_API">App Store Connect</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="dl-notes" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                    Notes (optional)
                  </label>
                  <input
                    id="dl-notes"
                    value={dlNotes}
                    onChange={(e) => setDlNotes(e.target.value)}
                    placeholder="e.g. Play Console weekly report"
                    className={MODAL_INPUT_CLS}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="dl-csv" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                  Paste CSV Rows (
                  <code className="rounded bg-[#F4F5FA] px-1.5 py-0.5 font-mono text-[11px] text-[#0E1117]">
                    packageId,ANDROID|IOS,YYYY-MM-DD,downloads
                  </code>
                  )
                </label>
                <textarea
                  id="dl-csv"
                  rows={6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={`packageId,platform,reportDate,downloads\ncom.emperorsmartsolutions.carromclash,ANDROID,2026-12-26,420\ncom.emperorsmartsolutions.carromclash,IOS,2026-12-26,85`}
                  className="w-full rounded-2xl border border-[#E2E5F0] bg-[#FAFBFD] p-3.5 font-mono text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
                />
              </div>
              {parsedCsvEntries.error ? (
                <p className="text-xs font-medium text-[#DC2626]">{parsedCsvEntries.error}</p>
              ) : parsedCsvEntries.rows.length > 0 ? (
                <p className="text-xs font-medium text-[#15803D]">
                  Ready to import {parsedCsvEntries.rows.length} validated store download row(s).
                </p>
              ) : null}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setDownloadsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingDownloads}>
              Save Store Downloads
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

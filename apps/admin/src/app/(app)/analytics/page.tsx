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
  Download,
  Info,
  MousePointerClick,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  UserMinus,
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
import { ApiError, apiFetch } from '@/lib/api-client';
import { useAnalyticsRealtime } from '@/hooks/useAnalyticsRealtime';
import { formatIstDateTime, formatNumber, formatPercent, humanStatusLabel } from '@/lib/format';
import type {
  GameListItem,
  PublisherAnalyticsResponse,
  StoreDownloadsSyncStatus,
} from '@/lib/types';

interface CampaignAnalyticsRow {
  id: string;
  name: string;
  status: string;
  targetGames: Array<{ id: string; name: string }>;
  messagesSubmitted: number;
  fcmAccepted: number;
  failedSends: number;
  deliveryTelemetryReceived: number;
  notificationsDisplayed: number;
  notificationsOpened: number;
  notificationActionsClicked?: number;
  submittedAt: string | null;
  createdAt: string;
  rates: {
    fcmAcceptanceRatePct: number | null;
    openRateVsFcmAcceptedPct: number | null;
    openRateVsDisplayedPct: number | null;
  };
}

const PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'custom', label: 'Custom' },
] as const;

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

function getIstDateString(offsetDays = 0): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000 + offsetDays * 86_400_000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function shiftDateString(dateStr: string, deltaDays: number): string {
  const base = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) return getIstDateString(deltaDays);
  return new Date(base.getTime() + deltaDays * 86_400_000).toISOString().slice(0, 10);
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

export default function AnalyticsPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const canRecordDownloads = hasPermission('games:write');

  const [preset, setPreset] = useState('30d');
  const [draftCustomFrom, setDraftCustomFrom] = useState(() => getIstDateString(-6));
  const [draftCustomTo, setDraftCustomTo] = useState(() => getIstDateString(0));
  const [appliedCustomFrom, setAppliedCustomFrom] = useState(() => getIstDateString(-6));
  const [appliedCustomTo, setAppliedCustomTo] = useState(() => getIstDateString(0));
  const [customRangeError, setCustomRangeError] = useState<string | null>(null);
  const [gameId, setGameId] = useState('');
  const [platform, setPlatform] = useState('');
  const [gamesList, setGamesList] = useState<GameListItem[]>([]);

  const [pub, setPub] = useState<PublisherAnalyticsResponse | null>(null);
  const [syncStatus, setSyncStatus] = useState<StoreDownloadsSyncStatus | null>(null);
  const [syncingStores, setSyncingStores] = useState(false);
  const [campaignStats, setCampaignStats] = useState<CampaignAnalyticsRow[]>([]);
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
    if (preset === 'custom' && (!appliedCustomFrom || !appliedCustomTo)) return;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = new URLSearchParams({ preset });
      if (preset === 'custom') {
        qs.set('from', new Date(`${appliedCustomFrom}T00:00:00.000+05:30`).toISOString());
        qs.set('to', new Date(`${appliedCustomTo}T23:59:59.999+05:30`).toISOString());
      }
      if (gameId) qs.set('gameId', gameId);
      if (platform) qs.set('platform', platform);

      const [pRes, cRes, sRes] = await Promise.all([
        apiFetch<PublisherAnalyticsResponse>(`/analytics/publisher?${qs.toString()}`),
        apiFetch<{ items: CampaignAnalyticsRow[] }>(`/analytics/campaigns?${qs.toString()}&limit=25`),
        apiFetch<StoreDownloadsSyncStatus>('/analytics/store-downloads/sync-status').catch(
          () => null,
        ),
      ]);
      setPub(pRes);
      setCampaignStats(cRes.items);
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
  }, [preset, appliedCustomFrom, appliedCustomTo, gameId, platform]);

  const realtime = useAnalyticsRealtime({
    enabled: realtimeEnabled,
    gameId,
    platform,
    onUpdate: () => {
      void loadAnalytics(true);
    },
  });

  const handleSelectPreset = (nextPreset: string) => {
    setCustomRangeError(null);
    if (nextPreset === 'custom') {
      const anchor = pub?.storeDownloads.latestAvailableDate || getIstDateString(0);
      const defaultFrom = shiftDateString(anchor, -6);
      setDraftCustomFrom(defaultFrom);
      setDraftCustomTo(anchor);
      setAppliedCustomFrom(defaultFrom);
      setAppliedCustomTo(anchor);
    }
    setPreset(nextPreset);
  };

  const handleApplyCustomRange = (fromStr = draftCustomFrom, toStr = draftCustomTo) => {
    if (!fromStr || !toStr) {
      setCustomRangeError('Choose both a start date and an end date.');
      return;
    }
    if (fromStr > toStr) {
      setCustomRangeError('Start date must be on or before end date.');
      return;
    }
    const diffDays =
      (new Date(`${toStr}T00:00:00Z`).getTime() - new Date(`${fromStr}T00:00:00Z`).getTime()) /
      86_400_000;
    if (diffDays > 366) {
      setCustomRangeError('Custom range cannot exceed 366 days.');
      return;
    }
    setCustomRangeError(null);
    setDraftCustomFrom(fromStr);
    setDraftCustomTo(toStr);
    setAppliedCustomFrom(fromStr);
    setAppliedCustomTo(toStr);
    setPreset('custom');
  };

  const handleJumpToLatestStoreDay = () => {
    const latest = pub?.storeDownloads.latestAvailableDate;
    if (!latest) return;
    handleApplyCustomRange(latest, latest);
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
    if (!gameId) return 'All games';
    return gamesList.find((g) => g.id === gameId)?.name || 'Selected game';
  }, [gameId, gamesList]);

  const activePresetLabel = useMemo(() => {
    if (preset === 'custom' && appliedCustomFrom && appliedCustomTo) {
      return appliedCustomFrom === appliedCustomTo
        ? formatShortDate(appliedCustomFrom)
        : `${formatShortDate(appliedCustomFrom)} – ${formatShortDate(appliedCustomTo)}`;
    }
    const base = PRESETS.find((p) => p.key === preset)?.label || 'Last 30 Days';
    if (pub?.storeDownloads.fromDate && pub?.storeDownloads.toDate) {
      const rangeText =
        pub.storeDownloads.fromDate === pub.storeDownloads.toDate
          ? formatShortDate(pub.storeDownloads.fromDate)
          : `${formatShortDate(pub.storeDownloads.fromDate)} – ${formatShortDate(pub.storeDownloads.toDate)}`;
      return `${base} (${rangeText})`;
    }
    return base;
  }, [preset, appliedCustomFrom, appliedCustomTo, pub]);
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

      {/* Unified Date + Platform + Game Filter Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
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

        <div className="flex flex-wrap items-center gap-2.5">
          {preset === 'custom' && (
            <div className="flex flex-col gap-1">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleApplyCustomRange();
                }}
                className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#ECEEF5] bg-white px-3 py-1 sm:rounded-full"
              >
                <input
                  id="analytics-custom-from"
                  name="customFrom"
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
                  id="analytics-custom-to"
                  name="customTo"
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
                <Button size="sm" type="submit" disabled={!draftCustomFrom || !draftCustomTo}>
                  Apply
                </Button>
                {pub?.storeDownloads.latestAvailableDate && (
                  <button
                    type="button"
                    onClick={handleJumpToLatestStoreDay}
                    className="rounded-full bg-[#EEF0FF] px-2.5 py-1 text-[11px] font-semibold text-[#4F46E5] transition-colors hover:bg-[#DCE0FE] cursor-pointer whitespace-nowrap"
                  >
                    Latest ({formatShortDate(pub.storeDownloads.latestAvailableDate)})
                  </button>
                )}
              </form>
              {customRangeError && (
                <p className="px-2 text-[11px] font-medium text-[#DC2626]">{customRangeError}</p>
              )}
            </div>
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
            aria-label="Filter analytics by game"
            value={gameId}
            onChange={(e) => setGameId(e.target.value)}
            className="h-10 rounded-full border border-[#ECEEF5] bg-white pr-8 pl-4 text-xs font-medium text-[#0E1117] shadow-[0_2px_8px_rgba(15,23,42,0.03)] focus:border-[#8B92F6]"
          >
            <option value="">All Games</option>
            {gamesList.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Honest Funnel Separation Notice */}
      <div className="mb-6 flex items-start gap-3 rounded-[22px] border border-[#DCE0FE] bg-[#F6F7FF] p-4 text-xs text-[#5D657A]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" />
        <div className="space-y-1">
          <p className="font-semibold text-[#0E1117]">Separate, Honest Publisher Metrics</p>
          <p className="leading-relaxed">
            <strong className="text-[#0E1117]">Store Downloads</strong> come strictly from Google Play
            / App Store reports (shown as <strong>—</strong> when not yet imported).{' '}
            <strong className="text-[#0E1117]">Registered Devices</strong>,{' '}
            <strong className="text-[#0E1117]">Notification Allowed</strong>, and{' '}
            <strong className="text-[#0E1117]">Eligible Devices</strong> are tracked separately.{' '}
            <strong className="text-[#0E1117]">Accepted by Firebase</strong> does not guarantee phone
            delivery—<strong className="text-[#0E1117]">Received</strong>,{' '}
            <strong className="text-[#0E1117]">Displayed</strong>, and{' '}
            <strong className="text-[#0E1117]">Clicked</strong> are counted strictly from app events.
          </p>
        </div>
      </div>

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
        <div className="space-y-6">
          {/* ================================================================ */}
          {/* SECTION 1: DOWNLOADS & INSTALLATIONS JOURNEY (4 HERO CARDS)      */}
          {/* ================================================================ */}
          <section aria-label="Downloads and Installations">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {/* 1. Store Downloads */}
              <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <Download className="h-4 w-4 text-[#6366F1]" />
                    <span>Downloads</span>
                  </div>
                  {canRecordDownloads && (
                    syncStatus?.googlePlayConfigured || syncStatus?.appleConfigured ? (
                      <button
                        type="button"
                        disabled={syncingStores}
                        onClick={() => void handleSyncStoresNow()}
                        className="inline-flex items-center gap-1 rounded-full bg-[#EDFBF3] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D] transition-colors hover:bg-[#D3F4E0] cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${syncingStores ? 'animate-spin' : ''}`} />
                        {syncingStores ? 'Syncing' : 'Live Sync'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDownloadsModalOpen(true)}
                        className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4F46E5] transition-colors hover:bg-[#DCE0FE] cursor-pointer"
                      >
                        {pub.storeDownloads.hasStoreData ? 'Import' : '+ Connect'}
                      </button>
                    )
                  )}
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
                      <div className="font-display text-[34px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                        0
                      </div>
                      <p className="mt-2 text-xs text-[#8E95A9]">
                        No store downloads in selected range
                        {pub.storeDownloads.earliestAvailableDate &&
                          pub.storeDownloads.latestAvailableDate &&
                          ` · Synced ${formatShortDate(pub.storeDownloads.earliestAvailableDate)} – ${formatShortDate(pub.storeDownloads.latestAvailableDate)}`}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="font-display text-[34px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                        {formatOptionalCount(pub.storeDownloads.totalDownloads)}
                      </div>
                      <p className="mt-2 text-xs text-[#8E95A9]">
                        {pub.storeDownloads.hasStoreData ? (
                          <>
                            Play: {formatOptionalCount(pub.storeDownloads.androidDownloads)} · App
                            Store: {formatOptionalCount(pub.storeDownloads.iosDownloads)}
                            {pub.storeDownloads.latestAvailableDate &&
                              pub.storeDownloads.toDate &&
                              pub.storeDownloads.toDate > pub.storeDownloads.latestAvailableDate && (
                                <span className="mt-0.5 block text-[11px] text-[#9DA4B8]">
                                  Store reports finalized through{' '}
                                  {formatShortDate(pub.storeDownloads.latestAvailableDate)}
                                </span>
                              )}
                          </>
                        ) : (
                          'Store-reported downloads (Play / App Store)'
                        )}
                      </p>
                    </>
                  )}
                </div>
              </div>

              {/* 2. Installations */}
              <Link
                href={`/devices${gameId ? `?gameId=${gameId}` : ''}`}
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#D7DCF4]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <Smartphone className="h-4 w-4 text-[#0E1117]" />
                    <span>Installations</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4F46E5] tabular-nums">
                      +{formatNumber(pub.devices.registeredInRange)} in range
                    </span>
                    <ArrowUpRight className="h-4 w-4 text-[#8E95A9] transition-colors group-hover:text-[#0E1117]" />
                  </div>
                </div>
                <div className="mt-4">
                  <div className="font-display text-[34px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                    {formatNumber(pub.devices.totalRegistered)}
                  </div>
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    Total devices · Android: {formatNumber(pub.devices.androidRegistered)} · iOS:{' '}
                    {formatNumber(pub.devices.iosRegistered)}
                  </p>
                </div>
              </Link>

              {/* 3. Notifications Allowed */}
              <Link
                href={`/devices?permissionStatus=GRANTED${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#D3F4E0]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <Bell className="h-4 w-4 text-[#16A34A]" />
                    <span>Notifications Allowed</span>
                  </div>
                  <span className="rounded-full bg-[#EDFBF3] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#15803D]">
                    {formatPercent(pub.devices.permissions.optInRatePct)}
                  </span>
                </div>
                <div className="mt-4">
                  <div className="font-display text-[34px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                    {formatNumber(pub.devices.permissions.granted)}
                  </div>
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    Permission allowed · Denied: {formatNumber(pub.devices.permissions.denied)}
                  </p>
                </div>
              </Link>

              {/* 4. Ready to Notify */}
              <Link
                href={`/devices?status=ACTIVE${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                className="group flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)] transition-all hover:-translate-y-0.5 hover:border-[#D7DCF4]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[13px] font-medium text-[#5D657A]">
                    <ShieldCheck className="h-4 w-4 text-[#4F46E5]" />
                    <span>Ready to Notify</span>
                  </div>
                  <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#4F46E5]">
                    {formatPercent(pub.notifications.rates.eligibleVsRegisteredPct)}
                  </span>
                </div>
                <div className="mt-4">
                  <div className="font-display text-[34px] leading-none font-semibold tracking-tight text-[#0E1117] tabular-nums">
                    {formatNumber(pub.devices.eligibleDevices)}
                  </div>
                  <p className="mt-2 text-xs text-[#8E95A9]">
                    Still installed &amp; reachable · Uninstalls:{' '}
                    {formatNumber(pub.devices.uninstalledDevices ?? pub.devices.tokenHealth.unregistered)}
                  </p>
                </div>
              </Link>
            </div>

            {/* Compact Secondary Metric Strip (Active / Uninstalls / Denied / Reachable / Failed) */}
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
              <div className="flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-white px-4 py-3">
                <span className="flex items-center gap-2 text-xs font-medium text-[#5D657A]">
                  <Activity className="h-3.5 w-3.5 text-[#4F46E5]" /> Active Players (30d)
                </span>
                <span className="font-mono text-sm font-bold text-[#0E1117] tabular-nums">
                  {formatNumber(pub.devices.activeDevices)}
                </span>
              </div>
              <Link
                href={`/devices?tokenStatus=UNREGISTERED${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                className="flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-white px-4 py-3 transition-colors hover:border-[#FECACA] hover:bg-[#FFF9F9]"
              >
                <span className="flex items-center gap-2 text-xs font-medium text-[#5D657A]">
                  <UserMinus className="h-3.5 w-3.5 text-[#DC2626]" /> Uninstalls
                </span>
                <span className="font-mono text-sm font-bold text-[#DC2626] tabular-nums">
                  {formatNumber(pub.devices.uninstalledDevices ?? pub.devices.tokenHealth.unregistered)}
                </span>
              </Link>
              <div className="flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-white px-4 py-3">
                <span className="flex items-center gap-2 text-xs font-medium text-[#5D657A]">
                  <BellOff className="h-3.5 w-3.5 text-[#DC2626]" /> Notifications Denied
                </span>
                <span className="font-mono text-sm font-bold text-[#DC2626] tabular-nums">
                  {formatNumber(pub.devices.permissions.denied)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-white px-4 py-3">
                <span className="flex items-center gap-2 text-xs font-medium text-[#5D657A]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" /> Active Installs
                </span>
                <span className="font-mono text-sm font-bold text-[#15803D] tabular-nums">
                  {formatNumber(pub.devices.tokenHealth.valid)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-white px-4 py-3">
                <span className="flex items-center gap-2 text-xs font-medium text-[#5D657A]">
                  <AlertTriangle className="h-3.5 w-3.5 text-[#B45309]" /> Failed Sends
                </span>
                <span className="font-mono text-sm font-bold text-[#B91C1C] tabular-nums">
                  {formatNumber(pub.notifications.failed)}
                </span>
              </div>
            </div>
          </section>

          {/* ================================================================ */}
          {/* SECTION 2: DEVICE PERMISSION ANALYTICS & DELIVERY FUNNEL         */}
          {/* ================================================================ */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Device Permission Analytics */}
            <Card className="lg:col-span-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0E1117]">
                    Device Permission Analytics
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8E95A9]">
                    Breakdown of OS notification permissions across registered installations.
                  </p>
                </div>
                <Link
                  href="/devices"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#ECEEF5] bg-[#FAFBFD] px-3 py-1 text-xs font-medium text-[#0E1117] transition-colors hover:border-[#111318] hover:bg-[#111318] hover:text-white"
                >
                  Devices <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="space-y-3.5">
                {[
                  {
                    key: 'GRANTED',
                    label: 'Allowed (Granted)',
                    count: pub.devices.permissions.granted,
                    barColor: 'bg-[#22C55E]',
                    badgeCls: 'bg-[#EDFBF3] text-[#15803D]',
                  },
                  {
                    key: 'PROVISIONAL',
                    label: 'Provisional (iOS Quiet)',
                    count: pub.devices.permissions.provisional,
                    barColor: 'bg-[#7C83F7]',
                    badgeCls: 'bg-[#EEF0FF] text-[#4F46E5]',
                  },
                  {
                    key: 'DENIED',
                    label: 'Denied',
                    count: pub.devices.permissions.denied,
                    barColor: 'bg-[#F08080]',
                    badgeCls: 'bg-[#FEF2F2] text-[#B91C1C]',
                  },
                  {
                    key: 'NOT_DETERMINED',
                    label: 'Not Asked Yet',
                    count: pub.devices.permissions.notDetermined,
                    barColor: 'bg-[#F5B971]',
                    badgeCls: 'bg-[#FFF8EB] text-[#B45309]',
                  },
                  {
                    key: 'UNKNOWN',
                    label: 'Unknown',
                    count: pub.devices.permissions.unknown,
                    barColor: 'bg-[#CBD1E6]',
                    badgeCls: 'bg-[#F4F5FA] text-[#5D657A]',
                  },
                ].map((row) => {
                  const share =
                    pub.devices.totalRegistered > 0
                      ? (row.count / pub.devices.totalRegistered) * 100
                      : null;
                  return (
                    <Link
                      key={row.key}
                      href={`/devices?permissionStatus=${row.key}${gameId ? `&gameId=${gameId}` : ''}${platform ? `&platform=${platform}` : ''}`}
                      className="group block rounded-[16px] border border-transparent p-2 transition-colors hover:border-[#ECEEF5] hover:bg-[#FAFBFD]"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#0E1117] group-hover:text-[#4F46E5]">
                          {row.label}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#0E1117] tabular-nums">
                            {formatNumber(row.count)}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums ${row.badgeCls}`}
                          >
                            {formatPercent(share)}
                          </span>
                        </div>
                      </div>
                      <div className="ess-hatched-track mt-2 h-2 w-full overflow-hidden rounded-full">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${row.barColor}`}
                          style={{
                            width: `${pctBarWidth(row.count, pub.devices.totalRegistered)}%`,
                          }}
                        />
                      </div>
                    </Link>
                  );
                })}
              </div>

              {/* Token Health Footer */}
              <div className="mt-5 grid grid-cols-4 gap-2 border-t border-[#F1F3F9] pt-4 text-center">
                <div className="rounded-2xl bg-[#FAFBFD] p-2.5">
                  <p className="font-mono text-sm font-bold text-[#15803D] tabular-nums">
                    {formatNumber(pub.devices.tokenHealth.valid)}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#8E95A9]">Valid</p>
                </div>
                <div className="rounded-2xl bg-[#FAFBFD] p-2.5">
                  <p className="font-mono text-sm font-bold text-[#B45309] tabular-nums">
                    {formatNumber(pub.devices.tokenHealth.stale)}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#8E95A9]">Stale</p>
                </div>
                <div className="rounded-2xl bg-[#FAFBFD] p-2.5">
                  <p className="font-mono text-sm font-bold text-[#DC2626] tabular-nums">
                    {formatNumber(pub.devices.tokenHealth.invalid)}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#8E95A9]">Invalid</p>
                </div>
                <div className="rounded-2xl bg-[#FAFBFD] p-2.5">
                  <p className="font-mono text-sm font-bold text-[#5D657A] tabular-nums">
                    {formatNumber(pub.devices.tokenHealth.unregistered)}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#8E95A9]">Unreg.</p>
                </div>
              </div>
            </Card>

            {/* Right: Notification Delivery Funnel */}
            <Card className="lg:col-span-7">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0E1117]">
                    Notification Delivery Funnel
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8E95A9]">
                    End-to-end messaging performance in selected date range, platform, and game scope.
                  </p>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-[#F4F5FA] px-3 py-1 text-[11px] font-medium text-[#5D657A]">
                  {activePresetLabel}
                </span>
              </div>

              <div className="space-y-3.5">
                {[
                  {
                    label: 'Notifications Sent',
                    hint: 'Total push messages sent to Firebase',
                    value: pub.notifications.submitted,
                    denominator: Math.max(pub.notifications.submitted, 1),
                    rateLabel: pub.notifications.submitted > 0 ? '100%' : '—',
                    barColor: 'bg-[#111318]',
                  },
                  {
                    label: 'Accepted by Firebase',
                    hint: 'Accepted for delivery (not handset confirmed)',
                    value: pub.notifications.fcmAccepted,
                    denominator: Math.max(pub.notifications.submitted, 1),
                    rateLabel: `${formatPercent(pub.notifications.rates.fcmAcceptanceRatePct)} of sent`,
                    barColor: 'bg-[#7C83F7]',
                  },
                  {
                    label: 'Received on Phones',
                    hint: 'Confirmed delivered to player phone',
                    value: pub.notifications.received,
                    denominator: Math.max(pub.notifications.submitted, 1),
                    rateLabel: `${formatPercent(pub.notifications.rates.receivedVsAcceptedPct)} of accepted`,
                    barColor: 'bg-[#60A5FA]',
                  },
                  {
                    label: 'Shown on Phones',
                    hint: 'Confirmed shown in notification tray',
                    value: pub.notifications.displayed,
                    denominator: Math.max(pub.notifications.submitted, 1),
                    rateLabel: `${formatPercent(pub.notifications.rates.displayedVsAcceptedPct)} of accepted`,
                    barColor: 'bg-[#38BDF8]',
                  },
                  {
                    label: 'Notifications Clicked',
                    hint: `${formatNumber(pub.notifications.opened)} opened · ${formatNumber(pub.notifications.actionClicked)} button clicks`,
                    value: pub.notifications.clicked,
                    denominator: Math.max(pub.notifications.submitted, 1),
                    rateLabel: `${formatPercent(pub.notifications.rates.clickRateVsAcceptedPct)} of accepted`,
                    barColor: 'bg-[#16A34A]',
                  },
                  {
                    label: 'Failed Attempts',
                    hint: `${formatNumber(pub.notifications.failedTransient)} retryable · ${formatNumber(pub.notifications.failedPermanent)} permanent`,
                    value: pub.notifications.failed,
                    denominator: Math.max(pub.notifications.submitted, 1),
                    rateLabel:
                      pub.notifications.submitted > 0
                        ? formatPercent((pub.notifications.failed / pub.notifications.submitted) * 100)
                        : '—',
                    barColor: 'bg-[#F08080]',
                  },
                ].map((stage) => (
                  <div
                    key={stage.label}
                    className="rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] px-4 py-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-[#0E1117]">{stage.label}</span>
                        <span className="ml-2 text-[11px] text-[#8E95A9]">{stage.hint}</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono text-sm font-bold text-[#0E1117] tabular-nums">
                          {formatNumber(stage.value)}
                        </span>
                        <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-[#5D657A] ring-1 ring-[#ECEEF5] tabular-nums">
                          {stage.rateLabel}
                        </span>
                      </div>
                    </div>
                    <div className="ess-hatched-track mt-2.5 h-2 w-full overflow-hidden rounded-full">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${stage.barColor}`}
                        style={{ width: `${pctBarWidth(stage.value, stage.denominator)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* ================================================================ */}
          {/* SECTION 3: DATE-WISE TREND & FAILURE DIAGNOSTICS                 */}
          {/* ================================================================ */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8">
              <h2 className="font-display text-base font-bold text-[#0E1117]">
                Date-Wise Delivery &amp; Clicks (IST)
              </h2>
              <p className="mt-0.5 mb-5 text-xs text-[#8E95A9]">
                Daily counts across Firebase accepted, failed, displayed, and clicked events.
              </p>
              {pub.dailySeries.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 className="h-5 w-5" />}
                  title="No date-wise events yet"
                  description="Send a campaign to populate real daily delivery and engagement charts."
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
                        name="Accepted by Firebase"
                        fill="#7C83F7"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar dataKey="failed" name="Failed" fill="#F08080" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="displayed" name="Displayed" fill="#38BDF8" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="clicked" name="Clicked / Opened" fill="#16A34A" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-4">
              <h2 className="font-display text-base font-bold text-[#0E1117]">Failure Diagnostics</h2>
              <p className="mt-0.5 mb-4 text-xs text-[#8E95A9]">
                Grouped Firebase send failure reasons in selected date range.
              </p>
              {pub.errorBreakdown.length === 0 ? (
                <div className="rounded-[18px] border border-dashed border-[#DDE1EE] bg-[#FAFBFD] p-8 text-center text-xs text-[#8E95A9]">
                  Zero failed sends recorded in this range.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pub.errorBreakdown.map((errRow) => (
                    <div
                      key={`${errRow.errorCode}-${errRow.status}`}
                      className="flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3.5 text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate font-mono font-semibold text-[#0E1117]">
                          {errRow.errorCode}
                        </p>
                        <div className="mt-1.5">
                          <StatusBadge status={errRow.status} />
                        </div>
                      </div>
                      <span className="font-display text-xl font-bold text-[#DC2626] tabular-nums">
                        {formatNumber(errRow.count)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* ================================================================ */}
          {/* SECTION 4: CLICK & OPEN ANALYTICS                                */}
          {/* ================================================================ */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="flex flex-col justify-between gap-3 border-b border-[#F1F3F9] px-6 py-5 lg:flex-row lg:items-center">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EDFBF3] text-[#15803D]">
                  <MousePointerClick className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-base font-bold text-[#0E1117]">
                    Click &amp; Open Analytics
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8E95A9]">
                    Confirmed player taps recording campaign, game, device installation, notification ID, and timestamp.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-[#EDFBF3] px-3 py-1 font-mono font-semibold text-[#15803D]">
                  Clicked: {formatNumber(pub.notifications.clicked)}
                </span>
                <span className="rounded-full bg-[#F4F5FA] px-3 py-1 font-mono font-medium text-[#5D657A]">
                  CTR vs Accepted: {formatPercent(pub.notifications.rates.clickRateVsAcceptedPct)}
                </span>
                <span className="rounded-full bg-[#F4F5FA] px-3 py-1 font-mono font-medium text-[#5D657A]">
                  CTR vs Displayed: {formatPercent(pub.notifications.rates.clickRateVsDisplayedPct)}
                </span>
              </div>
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
                      <th className="px-4 py-3.5">Game</th>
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
                            href={`/campaigns/${clk.campaignId}`}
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

          {/* ================================================================ */}
          {/* SECTION 5: GAME-WISE PERFORMANCE TABLE                           */}
          {/* ================================================================ */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F3F9] px-6 py-5">
              <div>
                <h2 className="font-display text-base font-bold text-[#0E1117]">
                  Game-Wise Performance
                </h2>
                <p className="mt-0.5 text-xs text-[#8E95A9]">
                  Store downloads, installations, active players, and notification clicks for each game.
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
                    <th className="px-6 py-3.5">Game</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Downloads</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Installations</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Active Players</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Allowed / Denied</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Ready to Notify</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Notifications Sent</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Shown</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Notification Clicked</th>
                    <th className="px-3 py-3.5 text-right whitespace-nowrap">Click Rate</th>
                    <th className="px-6 py-3.5 text-right" aria-label="Open" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F9]">
                  {pub.perGame.map((row) => (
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
                            row.permissions.denied > 0 ? 'font-semibold text-[#DC2626]' : 'text-[#8E95A9]'
                          }
                        >
                          {formatNumber(row.permissions.denied)}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                        {formatNumber(row.eligibleDevices)}
                      </td>
                      <td
                        className="px-3 py-3.5 text-right font-mono text-xs whitespace-nowrap tabular-nums"
                        title={`${formatNumber(row.messagesSubmitted)} sent · ${formatNumber(row.fcmAccepted)} accepted by Firebase`}
                      >
                        <span className="font-semibold text-[#0E1117]">
                          {formatNumber(row.messagesSubmitted)}
                        </span>
                        <span className="mx-1 text-[#CBD1E0]">/</span>
                        <span className="font-semibold text-[#15803D]">
                          {formatNumber(row.fcmAccepted)}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                        {formatNumber(row.displayed)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                        {formatNumber(row.clicked)}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                        {formatPercent(row.rates.clickRateVsAcceptedPct)}
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <Link href={`/games/${row.id}`} className="inline-flex">
                          <CircleActionIcon className="h-7 w-7" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Campaign-Wise Performance */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="border-b border-[#F1F3F9] px-6 py-5">
              <h2 className="font-display text-base font-bold text-[#0E1117]">
                Campaign-Wise Performance
              </h2>
              <p className="mt-0.5 text-xs text-[#8E95A9]">
                Recent campaigns in the selected date window with full funnel rates.
              </p>
            </div>
            {campaignStats.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#8E95A9]">
                No campaigns recorded in this window yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                    <tr>
                      <th className="px-6 py-3.5">Campaign</th>
                      <th className="px-4 py-3.5">Status</th>
                      <th className="px-4 py-3.5 text-right">Submitted</th>
                      <th className="px-4 py-3.5 text-right">Accepted (%)</th>
                      <th className="px-4 py-3.5 text-right">Displayed</th>
                      <th className="px-4 py-3.5 text-right">Clicked</th>
                      <th className="px-4 py-3.5 text-right">Click / Accepted</th>
                      <th className="px-4 py-3.5 text-right">Date (IST)</th>
                      <th className="px-6 py-3.5 text-right" aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {campaignStats.map((c) => {
                      const clicked =
                        c.notificationsOpened + (c.notificationActionsClicked || 0);
                      return (
                        <tr key={c.id} className="group transition-colors hover:bg-[#F8F9FC]">
                          <td className="px-6 py-3.5">
                            <Link
                              href={`/campaigns/${c.id}`}
                              className="font-semibold text-[#0E1117] transition-colors hover:text-[#4F46E5]"
                            >
                              {c.name}
                            </Link>
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusBadge status={c.status} />
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#5D657A]">
                            {formatNumber(c.messagesSubmitted)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#0E1117]">
                            {formatNumber(c.fcmAccepted)} ({formatPercent(c.rates.fcmAcceptanceRatePct)})
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#5D657A]">
                            {formatNumber(c.notificationsDisplayed)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                            {formatNumber(clicked)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#5D657A]">
                            {formatPercent(c.rates.openRateVsFcmAcceptedPct)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs whitespace-nowrap text-[#8E95A9] tabular-nums">
                            {formatIstDateTime(c.submittedAt || c.createdAt)}
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            <Link href={`/campaigns/${c.id}`} className="inline-flex">
                              <CircleActionIcon className="h-7 w-7" />
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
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

'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Activity,
  Ban,
  Bell,
  CheckCircle2,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  CircleActionIcon,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PageHeader,
  PaginationBar,
  SlideOverDrawer,
  StatusBadge,
  TableSkeleton,
  useToast,
} from '@/components/ui/Primitives';
import {
  appendDateRangeParams,
  createDateRangeState,
  DateRangeFilterBar,
  formatDateRangeLabel,
  type DateRangeValue,
} from '@/components/ui/DateRangeFilterBar';
import { ApiError, apiFetch } from '@/lib/api-client';
import { formatIstDateTime, formatNumber, formatPercent } from '@/lib/format';
import type {
  DeviceBreakdownSummary,
  GameListItem,
  InstallationDetailResponse,
  InstallationItem,
  PaginationMeta,
} from '@/lib/types';

function formatVerificationLabel(status?: InstallationItem['attestationStatus']): string {
  switch (status) {
    case 'APP_CHECK_VERIFIED':
      return 'App Verified';
    case 'PLAY_INTEGRITY_VERIFIED':
      return 'Play Verified';
    case 'HMAC_VERIFIED':
      return 'Signed Key';
    case 'DEV_BYPASS':
      return 'Dev Test';
    case 'FAILED':
      return 'Check Failed';
    default:
      return 'Unverified';
  }
}

const FILTER_PILL_CLS =
  'h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-8 pl-3.5 text-xs font-medium text-[#0E1117] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]';

function DevicesContent() {
  const searchParams = useSearchParams();
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const canManage = hasPermission('devices:manage');

  const [games, setGames] = useState<GameListItem[]>([]);
  const [items, setItems] = useState<InstallationItem[]>([]);
  const [summary, setSummary] = useState<DeviceBreakdownSummary | null>(null);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });

  const [dateRange, setDateRange] = useState<DateRangeValue>(() => {
    const rawPreset = (searchParams.get('preset') || '30d').toLowerCase();
    const valid = ['today', 'yesterday', '7d', '30d', '90d', 'all'].includes(rawPreset)
      ? (rawPreset as DateRangeValue['preset'])
      : '30d';
    return createDateRangeState(valid);
  });
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [gameId, setGameId] = useState(searchParams.get('gameId') || '');
  const [platform, setPlatform] = useState(searchParams.get('platform') || '');
  const [appVersion, setAppVersion] = useState('');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [tokenStatus, setTokenStatus] = useState(searchParams.get('tokenStatus') || '');
  const [permissionStatus, setPermissionStatus] = useState(
    searchParams.get('permissionStatus') || '',
  );
  const [eligibility, setEligibility] = useState(searchParams.get('eligibility') || '');
  const [onlyStale, setOnlyStale] = useState(searchParams.get('onlyStale') === 'true');
  const [onlyDuplicates, setOnlyDuplicates] = useState(
    searchParams.get('onlyDuplicates') === 'true',
  );
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Inspection drawer
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [detail, setDetail] = useState<InstallationDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Confirmations
  const [actionTarget, setActionTarget] = useState<{
    id: string;
    type: 'disable' | 'enable' | 'revoke';
    gameName: string;
  } | null>(null);
  const [mutating, setMutating] = useState(false);
  const [sweeping, setSweeping] = useState(false);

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

  const loadSummary = useCallback(async () => {
    try {
      const qs = appendDateRangeParams(new URLSearchParams(), dateRange);
      if (gameId) qs.set('gameId', gameId);
      if (platform) qs.set('platform', platform);
      if (appVersion.trim()) qs.set('appVersion', appVersion.trim());
      const res = await apiFetch<DeviceBreakdownSummary>(
        `/installations/summary?${qs.toString()}`,
      );
      setSummary(res);
    } catch {
      // Keep previous summary quietly if summary request fails
    }
  }, [gameId, platform, appVersion, dateRange]);

  const loadDevices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = appendDateRangeParams(
        new URLSearchParams({ page: String(page), limit: '25' }),
        dateRange,
      );
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      if (gameId) qs.set('gameId', gameId);
      if (platform) qs.set('platform', platform);
      if (appVersion.trim()) qs.set('appVersion', appVersion.trim());
      if (status) qs.set('status', status);
      if (tokenStatus) qs.set('tokenStatus', tokenStatus);
      if (permissionStatus) qs.set('permissionStatus', permissionStatus);
      if (eligibility) qs.set('eligibility', eligibility);
      if (onlyStale) qs.set('onlyStale', 'true');
      if (onlyDuplicates) qs.set('onlyDuplicates', 'true');

      const res = await apiFetch<{ items: InstallationItem[]; pagination: PaginationMeta }>(
        `/installations?${qs.toString()}`,
      );
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load device registrations.');
    } finally {
      setLoading(false);
    }
  }, [
    page,
    debouncedSearch,
    gameId,
    platform,
    appVersion,
    status,
    tokenStatus,
    permissionStatus,
    eligibility,
    onlyStale,
    onlyDuplicates,
    dateRange,
  ]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const openInspector = async (id: string) => {
    setInspectId(id);
    setLoadingDetail(true);
    setDetail(null);
    try {
      const res = await apiFetch<InstallationDetailResponse>(`/installations/${id}`);
      setDetail(res);
    } catch {
      pushToast({
        type: 'error',
        title: 'Load failed',
        message: 'Could not load installation details.',
      });
    } finally {
      setLoadingDetail(false);
    }
  };

  const executeStatusMutation = async () => {
    if (!actionTarget) return;
    setMutating(true);
    try {
      if (actionTarget.type === 'revoke') {
        await apiFetch(`/installations/${actionTarget.id}/revoke`, { method: 'POST' });
        pushToast({
          type: 'success',
          title: 'Registration revoked',
          message: 'Device will no longer receive notifications.',
        });
      } else {
        await apiFetch(`/installations/${actionTarget.id}/disable`, {
          method: 'PATCH',
          body: { disabled: actionTarget.type === 'disable' },
        });
        pushToast({
          type: 'success',
          title:
            actionTarget.type === 'disable'
              ? 'Installation disabled'
              : 'Installation re-enabled',
        });
      }
      setActionTarget(null);
      await Promise.all([loadDevices(), loadSummary()]);
      if (inspectId === actionTarget.id) {
        await openInspector(actionTarget.id);
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Action failed',
        message: err instanceof ApiError ? err.message : 'Unable to update installation.',
      });
    } finally {
      setMutating(false);
    }
  };

  const handleHygieneSweep = async () => {
    setSweeping(true);
    try {
      const res = await apiFetch<{ checked: number; pruned: number }>('/campaigns/hygiene-sweep', {
        method: 'POST',
      });
      pushToast({
        type: 'success',
        title: 'Device hygiene complete',
        message:
          res.pruned > 0
            ? `Checked ${formatNumber(res.checked)} active devices and cleaned ${formatNumber(res.pruned)} uninstalled subscription(s).`
            : `Checked ${formatNumber(res.checked)} active devices — all subscriptions are active.`,
      });
      void loadDevices();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Hygiene check failed',
        message: err instanceof ApiError ? err.message : 'Unable to check uninstalled devices.',
      });
    } finally {
      setSweeping(false);
    }
  };

  const activeSharePct =
    summary && summary.totalRegistered > 0
      ? (summary.activeDevices / summary.totalRegistered) * 100
      : null;

  return (
    <div>
      <PageHeader
        title="Devices"
        subtitle="Detailed per-game device breakdown, notification permission health, and masked installations."
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Devices' }]}
        actions={
          canManage ? (
            <Button
              variant="secondary"
              size="sm"
              loading={sweeping}
              onClick={() => void handleHygieneSweep()}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Clean Uninstalled
            </Button>
          ) : undefined
        }
      />

      <DateRangeFilterBar
        value={dateRange}
        onChange={(next) => {
          setDateRange(next);
          setPage(1);
        }}
        extendedPresets={dateRange.preset === 'all' || dateRange.preset === '90d'}
        idPrefix="devices-date"
        className="mb-4"
      />

      {/* Detailed Device Breakdown Strip */}
      {summary && (
        <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* 1. Registered & Platform Split */}
          <div className="rounded-[22px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between text-[13px] font-medium text-[#5D657A]">
              <span className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-[#0E1117]" /> Registered Devices
              </span>
            </div>
            <div className="mt-3 font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
              {formatNumber(summary.totalRegistered)}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPlatform((p) => (p === 'ANDROID' ? '' : 'ANDROID'));
                  setPage(1);
                }}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  platform === 'ANDROID'
                    ? 'bg-[#15803D] text-white'
                    : 'bg-[#EDFBF3] text-[#15803D] hover:bg-[#D3F4E0]'
                }`}
              >
                Android: {formatNumber(summary.androidCount)}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlatform((p) => (p === 'IOS' ? '' : 'IOS'));
                  setPage(1);
                }}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  platform === 'IOS'
                    ? 'bg-[#111318] text-white ring-2 ring-[#8B92F6]'
                    : 'bg-[#111318] text-white opacity-90 hover:opacity-100'
                }`}
              >
                iOS: {formatNumber(summary.iosCount)}
              </button>
            </div>
          </div>

          {/* 2. Recently Active Devices */}
          <div className="rounded-[22px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between text-[13px] font-medium text-[#5D657A]">
              <span className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#4F46E5]" /> Active ({formatDateRangeLabel(dateRange)})
              </span>
              <span className="font-mono text-[11px] font-semibold text-[#4F46E5]">
                {formatPercent(activeSharePct)}
              </span>
            </div>
            <div className="mt-3 font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
              {formatNumber(summary.activeDevices)}
            </div>
            <div className="ess-hatched-track mt-3.5 h-2 w-full overflow-hidden rounded-full">
              <div
                className="h-full rounded-full bg-[#9BA0F9]"
                style={{
                  width: `${
                    summary.totalRegistered > 0
                      ? Math.min(
                          100,
                          Math.max(4, Math.round((summary.activeDevices / summary.totalRegistered) * 100)),
                        )
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {/* 3. Notification Permission Breakdown (Clickable Filters) */}
          <div className="rounded-[22px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between text-[13px] font-medium text-[#5D657A]">
              <span className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#16A34A]" /> Permission Breakdown
              </span>
              {permissionStatus && (
                <button
                  type="button"
                  onClick={() => {
                    setPermissionStatus('');
                    setPage(1);
                  }}
                  className="text-[11px] font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setPermissionStatus((p) => (p === 'GRANTED' ? '' : 'GRANTED'));
                  setPage(1);
                }}
                className={`flex items-center justify-between rounded-xl px-2.5 py-1.5 font-medium transition-all cursor-pointer ${
                  permissionStatus === 'GRANTED'
                    ? 'bg-[#15803D] text-white'
                    : 'bg-[#EDFBF3] text-[#15803D] hover:bg-[#D3F4E0]'
                }`}
              >
                <span>Allowed</span>
                <strong className="font-mono">{formatNumber(summary.permissions.granted)}</strong>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPermissionStatus((p) => (p === 'DENIED' ? '' : 'DENIED'));
                  setPage(1);
                }}
                className={`flex items-center justify-between rounded-xl px-2.5 py-1.5 font-medium transition-all cursor-pointer ${
                  permissionStatus === 'DENIED'
                    ? 'bg-[#DC2626] text-white'
                    : 'bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FAD6D6]'
                }`}
              >
                <span>Denied</span>
                <strong className="font-mono">{formatNumber(summary.permissions.denied)}</strong>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPermissionStatus((p) => (p === 'PROVISIONAL' ? '' : 'PROVISIONAL'));
                  setPage(1);
                }}
                className={`flex items-center justify-between rounded-xl px-2.5 py-1.5 font-medium transition-all cursor-pointer ${
                  permissionStatus === 'PROVISIONAL'
                    ? 'bg-[#4F46E5] text-white'
                    : 'bg-[#EEF0FF] text-[#4F46E5] hover:bg-[#DCE0FE]'
                }`}
              >
                <span>Provisional</span>
                <strong className="font-mono">
                  {formatNumber(summary.permissions.provisional)}
                </strong>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPermissionStatus((p) => (p === 'UNKNOWN' ? '' : 'UNKNOWN'));
                  setPage(1);
                }}
                className={`flex items-center justify-between rounded-xl px-2.5 py-1.5 font-medium transition-all cursor-pointer ${
                  permissionStatus === 'UNKNOWN'
                    ? 'bg-[#111318] text-white'
                    : 'bg-[#F4F5FA] text-[#5D657A] hover:bg-[#E5E8F2]'
                }`}
              >
                <span>Unknown</span>
                <strong className="font-mono">
                  {formatNumber(summary.permissions.unknown + summary.permissions.notDetermined)}
                </strong>
              </button>
            </div>
          </div>

          {/* 4. Eligible & Token Health */}
          <div className="rounded-[22px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
            <div className="flex items-center justify-between text-[13px] font-medium text-[#5D657A]">
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#4F46E5]" /> Eligible for Push
              </span>
              <span className="font-mono text-[11px] font-medium text-[#8E95A9]">
                Verified: {formatNumber(summary.attestations.verified)}
              </span>
            </div>
            <div className="mt-3 font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
              {formatNumber(summary.eligibleDevices)}
            </div>
            <p className="mt-2.5 text-[11px] text-[#8E95A9]">
              Valid: <strong className="text-[#15803D]">{formatNumber(summary.tokens.valid)}</strong>{' '}
              · Unreg.:{' '}
              <strong className="text-[#B45309]">{formatNumber(summary.tokens.unregistered)}</strong> ·
              Invalid:{' '}
              <strong className="text-[#DC2626]">{formatNumber(summary.tokens.invalid)}</strong>
            </p>
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <Card padding="p-4" className="mb-5 space-y-3.5">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
            <input
              id="devices-search"
              name="devicesSearch"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search installation ID, model, or masked token..."
              className="h-10 w-full rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-4 pl-10 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
            />
          </div>
          <select
            id="devices-game-filter"
            name="devicesGameId"
            aria-label="Filter by game"
            value={gameId}
            onChange={(e) => {
              setGameId(e.target.value);
              setPage(1);
            }}
            className={`${FILTER_PILL_CLS} md:col-span-3`}
          >
            <option value="">All Games</option>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <input
            id="devices-version-filter"
            name="devicesAppVersion"
            value={appVersion}
            onChange={(e) => {
              setAppVersion(e.target.value);
              setPage(1);
            }}
            placeholder="App version..."
            className="h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF] md:col-span-2"
          />
          <select
            id="devices-status-filter"
            name="devicesStatus"
            aria-label="Filter by registration status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={`${FILTER_PILL_CLS} md:col-span-3`}
          >
            <option value="">All Registration Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="DISABLED">Disabled</option>
            <option value="REVOKED">Revoked</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#F1F3F9] pt-3.5">
          <select
            id="devices-platform-filter"
            name="devicesPlatform"
            aria-label="Filter by platform"
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value);
              setPage(1);
            }}
            className="h-8.5 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-8 pl-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
          >
            <option value="">All Platforms</option>
            <option value="ANDROID">Android</option>
            <option value="IOS">iOS</option>
          </select>

          <select
            id="devices-permission-filter"
            name="devicesPermission"
            aria-label="Filter by notification permission"
            value={permissionStatus}
            onChange={(e) => {
              setPermissionStatus(e.target.value);
              setPage(1);
            }}
            className="h-8.5 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-8 pl-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
          >
            <option value="">All Permissions</option>
            <option value="GRANTED">Allowed (Granted)</option>
            <option value="PROVISIONAL">Provisional (iOS)</option>
            <option value="DENIED">Denied</option>
            <option value="NOT_DETERMINED">Not Asked</option>
            <option value="UNKNOWN">Unknown</option>
          </select>

          <select
            id="devices-token-filter"
            name="devicesTokenStatus"
            aria-label="Filter by token status"
            value={tokenStatus}
            onChange={(e) => {
              setTokenStatus(e.target.value);
              setPage(1);
            }}
            className="h-8.5 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-8 pl-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
          >
            <option value="">All Token States</option>
            <option value="VALID">Valid</option>
            <option value="STALE">Stale</option>
            <option value="INVALID">Invalid</option>
            <option value="UNREGISTERED">Unregistered</option>
          </select>

          <select
            id="devices-eligibility-filter"
            name="devicesEligibility"
            aria-label="Filter by push eligibility"
            value={eligibility}
            onChange={(e) => {
              setEligibility(e.target.value);
              setPage(1);
            }}
            className="h-8.5 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-8 pl-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
          >
            <option value="">All Eligibility</option>
            <option value="ELIGIBLE">Ready to Notify (Eligible)</option>
            <option value="INELIGIBLE">Ineligible Devices</option>
            <option value="GRANTED_INELIGIBLE">Granted but Ineligible</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setOnlyStale((v) => !v);
              setPage(1);
            }}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
              onlyStale
                ? 'border-[#F59E0B] bg-[#FFF8EB] text-[#B45309]'
                : 'border-[#ECEEF5] bg-white text-[#5D657A] hover:border-[#D5DAE8]'
            }`}
          >
            Stale / Inactive Tokens
          </button>

          <button
            type="button"
            onClick={() => {
              setOnlyDuplicates((v) => !v);
              setPage(1);
            }}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
              onlyDuplicates
                ? 'border-[#8B92F6] bg-[#EEF0FF] text-[#4F46E5]'
                : 'border-[#ECEEF5] bg-white text-[#5D657A] hover:border-[#D5DAE8]'
            }`}
          >
            Duplicate Registrations
          </button>
        </div>
      </Card>

      {loading ? (
        <TableSkeleton rows={7} cols={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadDevices()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Smartphone className="h-5 w-5" />}
          title="No game installations found"
          description="Try adjusting your filters or wait for mobile game installations to register."
        />
      ) : (
        <Card padding="p-0" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                <tr>
                  <th className="px-6 py-3.5">Installation &amp; Game</th>
                  <th className="px-4 py-3.5">Platform / Version</th>
                  <th className="px-4 py-3.5">Identity (Masked)</th>
                  <th className="px-4 py-3.5">Permission</th>
                  <th className="px-4 py-3.5">Verification &amp; Status</th>
                  <th className="px-6 py-3.5 text-right">Last Activity (IST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F9]">
                {items.map((d) => (
                  <tr
                    key={d.id}
                    onClick={() => void openInspector(d.id)}
                    className="group cursor-pointer transition-colors hover:bg-[#F8F9FC]"
                  >
                    <td className="px-6 py-4">
                      <p className="font-semibold text-[#0E1117] group-hover:text-[#4F46E5]">
                        {d.game.name}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-[#8E95A9]">
                        {d.installationUuid.slice(0, 18)}… · {d.game.packageId}
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            d.platform === 'IOS'
                              ? 'bg-[#111318] text-white'
                              : 'bg-[#EDFBF3] text-[#15803D]'
                          }`}
                        >
                          {d.platform === 'IOS' ? 'iOS' : 'Android'}
                        </span>
                        <span className="text-xs font-medium text-[#0E1117]">v{d.appVersion}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#8E95A9]">
                        {d.deviceModel || 'Unknown model'}
                        {d.sdkVersion ? ` · Pkg ${d.sdkVersion}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#4F46E5]">
                          {d.identifierType === 'FID' ? 'FID' : 'FCM'}
                        </span>
                        <StatusBadge status={d.tokenStatus} />
                        {d.isDuplicateToken && (
                          <span className="rounded-full bg-[#FFF8EB] px-2 py-0.5 text-[10px] font-semibold text-[#B45309]">
                            Duplicate
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-[#8E95A9]">{d.fcmTokenMasked}</p>
                    </td>
                    <td className="px-4 py-4">
                      <StatusBadge status={d.permissionStatus} />
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge status={d.status} />
                        <span className="text-[11px] font-medium text-[#5D657A]">
                          {formatVerificationLabel(d.attestationStatus)}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2.5">
                        <span className="font-mono text-xs text-[#5D657A] tabular-nums">
                          {formatIstDateTime(d.lastActivityAt)}
                        </span>
                        <CircleActionIcon className="h-7 w-7" />
                      </div>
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

      {/* Slide-Over Inspection Drawer */}
      <SlideOverDrawer
        open={Boolean(inspectId)}
        onClose={() => setInspectId(null)}
        title={detail?.installation.game.name || 'Installation Details'}
        subtitle={detail?.installation.installationUuid}
      >
        {loadingDetail || !detail ? (
          <div className="space-y-3 py-8 text-center text-sm text-[#8E95A9]">
            Loading installation details...
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap gap-2">
              <StatusBadge status={detail.installation.status} />
              <StatusBadge status={detail.installation.tokenStatus} />
              <StatusBadge status={detail.installation.permissionStatus} />
            </div>

            {canManage && detail.installation.status !== 'REVOKED' && (
              <div className="flex flex-wrap gap-2">
                {detail.installation.status === 'ACTIVE' ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setActionTarget({
                        id: detail.installation.id,
                        type: 'disable',
                        gameName: detail.installation.game.name,
                      })
                    }
                  >
                    <Ban className="h-3.5 w-3.5" /> Disable Device
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setActionTarget({
                        id: detail.installation.id,
                        type: 'enable',
                        gameName: detail.installation.game.name,
                      })
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" /> Re-Enable
                  </Button>
                )}
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() =>
                    setActionTarget({
                      id: detail.installation.id,
                      type: 'revoke',
                      gameName: detail.installation.game.name,
                    })
                  }
                >
                  <ShieldOff className="h-3.5 w-3.5" /> Revoke Registration
                </Button>
              </div>
            )}

            <dl className="divide-y divide-[#F1F3F9] rounded-[20px] border border-[#ECEEF5] bg-[#FAFBFD] px-4 text-xs">
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">Registration Type</dt>
                <dd className="font-mono text-[#0E1117]">
                  {detail.installation.identifierType === 'FID'
                    ? 'Firebase Installation ID (FID)'
                    : 'Legacy Push Token'}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">App Verification</dt>
                <dd className="font-medium text-[#0E1117]">
                  {formatVerificationLabel(detail.installation.attestationStatus)}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">Masked Identifier</dt>
                <dd className="font-mono text-[#0E1117]">{detail.installation.fcmTokenMasked}</dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">Package ID</dt>
                <dd className="font-mono text-[#0E1117]">{detail.installation.game.packageId}</dd>
              </div>
              <div className="flex justify-between gap-3 py-3">
                <dt className="shrink-0 text-[#8E95A9]">Firebase App ID</dt>
                <dd className="truncate font-mono text-[#0E1117]">
                  {detail.installation.firebaseAndroidApp.firebaseAppId}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">App / OS</dt>
                <dd className="text-[#0E1117]">
                  v{detail.installation.appVersion} · {detail.installation.osVersion || 'Mobile'}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">Locale / Timezone</dt>
                <dd className="text-[#0E1117]">
                  {detail.installation.locale} · {detail.installation.timezone}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">Last Token Update</dt>
                <dd className="font-mono text-[#5D657A]">
                  {formatIstDateTime(detail.installation.lastTokenUpdatedAt)}
                </dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">Last Activity</dt>
                <dd className="font-mono text-[#5D657A]">
                  {formatIstDateTime(detail.installation.lastActivityAt)}
                </dd>
              </div>
            </dl>

            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#8E95A9]">
                Subscribed Game Topics
              </h3>
              {detail.installation.topicSubscriptions.length === 0 ? (
                <p className="text-xs text-[#8E95A9]">No topic subscriptions recorded.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {detail.installation.topicSubscriptions.map((t) => (
                    <span
                      key={t.id}
                      className="rounded-full bg-[#EEF0FF] px-3 py-1 font-mono text-[11px] text-[#4F46E5]"
                    >
                      {t.topicName}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#8E95A9]">
                Recent Deliveries
              </h3>
              {detail.recentDeliveries.length === 0 ? (
                <p className="text-xs text-[#8E95A9]">No notification deliveries yet.</p>
              ) : (
                <div className="space-y-2">
                  {detail.recentDeliveries.map((del) => (
                    <div
                      key={del.id}
                      className="flex items-center justify-between rounded-2xl border border-[#ECEEF5] bg-white p-3 text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate font-semibold text-[#0E1117]">{del.campaign.name}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#8E95A9]">
                          {formatIstDateTime(del.sentAt || del.createdAt)}
                        </p>
                      </div>
                      <StatusBadge status={del.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </SlideOverDrawer>

      <ConfirmDialog
        open={Boolean(actionTarget)}
        onClose={() => setActionTarget(null)}
        onConfirm={() => void executeStatusMutation()}
        title={
          actionTarget?.type === 'revoke'
            ? 'Revoke Device Registration?'
            : actionTarget?.type === 'disable'
              ? 'Disable Installation?'
              : 'Re-Enable Installation?'
        }
        description={
          actionTarget?.type === 'revoke'
            ? `Revoking this ${actionTarget.gameName} registration permanently removes it from targeting until the app registers fresh credentials.`
            : `Update targeting eligibility for this ${actionTarget?.gameName || 'game'} installation.`
        }
        confirmLabel={
          actionTarget?.type === 'revoke'
            ? 'Revoke Registration'
            : actionTarget?.type === 'disable'
              ? 'Disable'
              : 'Re-Enable'
        }
        danger={actionTarget?.type === 'revoke'}
        loading={mutating}
      />
    </div>
  );
}

export default function DevicesPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={6} cols={5} />}>
      <DevicesContent />
    </Suspense>
  );
}

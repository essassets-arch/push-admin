'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Send,
  Smartphone,
  WifiOff,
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
  StatusBadge,
  TableSkeleton,
  useToast,
} from '@/components/ui/Primitives';
import { ApiError, apiDownloadFile, apiFetch } from '@/lib/api-client';
import { useAnalyticsRealtime } from '@/hooks/useAnalyticsRealtime';
import { formatIstDateTime, formatNumber, formatPercent, humanStatusLabel } from '@/lib/format';
import type { CampaignDetailResponse, DeliveryRowItem, PaginationMeta } from '@/lib/types';

type RecipientTab = 'all' | 'not_clicked' | 'clicked';

function pctBarWidth(numerator: number, denominator: number): number {
  if (denominator <= 0 || numerator <= 0) return 0;
  return Math.min(100, Math.max(3, Math.round((numerator / denominator) * 100)));
}

export default function NotificationHistoryDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();

  const [campaign, setCampaign] = useState<CampaignDetailResponse | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryRowItem[]>([]);
  const [delPagination, setDelPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });

  const [activeTab, setActiveTab] = useState<RecipientTab>('all');
  const [delStatusFilter, setDelStatusFilter] = useState('');
  const [delPage, setDelPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmRetry, setConfirmRetry] = useState(false);
  const [acting, setActing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadDetail = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      } else {
        setRefreshing(true);
      }
      try {
        const dQs = new URLSearchParams({
          page: String(delPage),
          limit: '25',
          engagement: activeTab,
        });
        if (activeTab === 'all' && delStatusFilter) {
          dQs.set('status', delStatusFilter);
        }

        const [cRes, dRes] = await Promise.all([
          apiFetch<CampaignDetailResponse>(`/campaigns/${params.id}`),
          apiFetch<{ items: DeliveryRowItem[]; pagination: PaginationMeta }>(
            `/campaigns/${params.id}/deliveries?${dQs.toString()}`,
          ),
        ]);
        setCampaign(cRes);
        setDeliveries(dRes.items);
        setDelPagination(dRes.pagination);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Unable to load campaign performance.');
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [params.id, delPage, activeTab, delStatusFilter],
  );

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const realtime = useAnalyticsRealtime({
    enabled: autoRefresh,
    gameId: '',
    platform: '',
    onUpdate: () => {
      void loadDetail(true);
    },
  });

  const isInFlight = campaign?.status === 'QUEUED' || campaign?.status === 'PROCESSING';
  useEffect(() => {
    if (!autoRefresh || !isInFlight) return;
    const timer = setInterval(() => {
      void loadDetail(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [autoRefresh, isInFlight, loadDetail]);

  const handleCopyId = async () => {
    if (!campaign) return;
    try {
      await navigator.clipboard.writeText(campaign.id);
      pushToast({ type: 'success', title: 'Campaign ID copied', message: campaign.id });
    } catch {
      pushToast({ type: 'info', title: 'Campaign ID', message: campaign.id });
    }
  };

  const handleExportCsv = async () => {
    if (!campaign) return;
    setExporting(true);
    try {
      const filename = await apiDownloadFile(
        `/campaigns/${campaign.id}/export`,
        `ess-campaign-${campaign.id.slice(0, 8)}.csv`,
      );
      pushToast({ type: 'success', title: 'Campaign report exported', message: `Downloaded ${filename}` });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Export failed',
        message: err instanceof ApiError ? err.message : 'Unable to export campaign CSV.',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleSafeRetry = async () => {
    setActing(true);
    try {
      const res = await apiFetch<{ retriedCount: number; skippedPermanentOrIneligible: number }>(
        `/campaigns/${params.id}/retry`,
        { method: 'POST' },
      );
      setConfirmRetry(false);
      pushToast({
        type: 'success',
        title: 'Safe retry started',
        message: `${res.retriedCount} eligible failed deliveries retried (${res.skippedPermanentOrIneligible} permanent/already sent skipped).`,
      });
      await loadDetail(true);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Retry failed',
        message: err instanceof ApiError ? err.message : 'Unable to retry campaign.',
      });
    } finally {
      setActing(false);
    }
  };

  const handleCancel = async () => {
    setActing(true);
    try {
      await apiFetch(`/campaigns/${params.id}/cancel`, { method: 'POST' });
      setConfirmCancel(false);
      pushToast({ type: 'success', title: 'Campaign cancelled' });
      await loadDetail(true);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        setConfirmCancel(false);
        await loadDetail(true);
        pushToast({
          type: 'info',
          title: 'Campaign already finished',
          message: 'This campaign finished sending before cancel was requested.',
        });
      } else {
        pushToast({
          type: 'error',
          title: 'Cancel failed',
          message: err instanceof ApiError ? err.message : 'Unable to cancel campaign.',
        });
      }
    } finally {
      setActing(false);
    }
  };

  if (loading && !campaign) return <TableSkeleton rows={6} cols={5} />;
  if (error || !campaign) {
    return (
      <ErrorState
        message={error || 'Campaign was not found.'}
        onRetry={() => void loadDetail()}
      />
    );
  }

  const m = campaign.metrics ?? {
    targetedRecipients: campaign.estimatedTargetCount,
    submitted: campaign.submittedCount,
    successfullySent: campaign.fcmAcceptedCount,
    confirmedDelivered:
      campaign.telemetry.received + campaign.telemetry.displayed + campaign.telemetry.opened > 0
        ? Math.max(
            campaign.telemetry.received,
            campaign.telemetry.displayed,
            campaign.telemetry.opened,
          )
        : null,
    impressions: campaign.telemetry.displayed > 0 ? campaign.telemetry.displayed : null,
    uniqueClicks: campaign.telemetry.opened,
    totalClicks: campaign.telemetry.opened + campaign.telemetry.actionClicked,
    notClicked: Math.max(0, campaign.fcmAcceptedCount - campaign.telemetry.opened),
    pendingCount:
      (campaign.deliveriesByStatus.QUEUED || 0) + (campaign.deliveriesByStatus.SUBMITTED || 0),
    failedCount: campaign.failedCount,
    retryableFailedCount: campaign.deliveriesByStatus.FAILED_TRANSIENT || 0,
    permanentFailedCount: campaign.deliveriesByStatus.FAILED_PERMANENT || 0,
    acceptanceRatePct:
      campaign.submittedCount > 0
        ? Math.round((campaign.fcmAcceptedCount / campaign.submittedCount) * 10000) / 100
        : null,
    confirmedDeliveryRatePct: null,
    ctrPct:
      campaign.fcmAcceptedCount > 0
        ? Math.round((campaign.telemetry.opened / campaign.fcmAcceptedCount) * 10000) / 100
        : null,
    ctrVsConfirmedDeliveredPct: null,
  };

  const canRetry =
    hasPermission('campaigns:retry') &&
    (campaign.status === 'PARTIALLY_FAILED' || campaign.status === 'FAILED');
  const canCancel =
    hasPermission('campaigns:cancel') &&
    ['DRAFT', 'SCHEDULED', 'QUEUED', 'PROCESSING'].includes(campaign.status);

  const funnelBase = Math.max(m.successfullySent, m.submitted, 1);

  return (
    <div>
      <PageHeader
        title={campaign.name}
        subtitle={`Sent ${formatIstDateTime(campaign.submittedAt || campaign.createdAt)}${campaign.createdBy ? ` · By ${campaign.createdBy.fullName}` : ''}`}
        breadcrumbs={[
          { label: 'Overview', href: '/overview' },
          { label: 'Notification History', href: '/history' },
          { label: campaign.name },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={campaign.status} />

            <button
              type="button"
              onClick={() => void handleCopyId()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#ECEEF5] bg-white px-3 font-mono text-[11px] font-medium text-[#5D657A] transition-colors hover:border-[#8B92F6] hover:text-[#4F46E5] cursor-pointer"
              title="Copy full Campaign ID"
            >
              #{campaign.id.slice(0, 8)}
              <Copy className="h-3 w-3" />
            </button>

            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                realtime.status === 'connected'
                  ? 'border-[#D3F4E0] bg-[#EDFBF3] text-[#15803D]'
                  : realtime.status === 'paused'
                    ? 'border-[#ECEEF5] bg-white text-[#5D657A]'
                    : 'border-[#FDE8C0] bg-[#FFF8EB] text-[#B45309]'
              }`}
            >
              {realtime.status === 'paused' ? (
                <WifiOff className="h-3.5 w-3.5" />
              ) : (
                <span
                  className={`h-2 w-2 rounded-full ${
                    realtime.status === 'connected' ? 'animate-pulse bg-[#16A34A]' : 'bg-[#D97706]'
                  }`}
                />
              )}
              {realtime.status === 'connected'
                ? 'Live'
                : realtime.status === 'paused'
                  ? 'Paused'
                  : 'Connecting...'}
            </button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadDetail(true)}
              disabled={refreshing}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </Button>

            {hasPermission('campaigns:write') && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => router.push(`/send?duplicateFrom=${campaign.id}`)}
              >
                <Copy className="h-3.5 w-3.5" /> Duplicate
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              loading={exporting}
              onClick={() => void handleExportCsv()}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>

            {canRetry && (
              <Button size="sm" onClick={() => setConfirmRetry(true)}>
                <RotateCcw className="h-3.5 w-3.5" /> Retry Failed
              </Button>
            )}

            {canCancel && (
              <Button variant="danger" size="sm" onClick={() => setConfirmCancel(true)}>
                <Ban className="h-3.5 w-3.5" /> Cancel
              </Button>
            )}
          </div>
        }
      />

      {/* 6 Simple Notification Detail KPI Cards */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
          <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
            <Smartphone className="h-4 w-4 text-[#6366F1]" /> Devices Attempted
          </span>
          <div className="mt-3.5">
            <div className="font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
              {formatNumber(m.submitted)}
            </div>
            <p className="mt-2 text-[11.5px] text-[#8E95A9]">
              {formatNumber(campaign.targets.length)} game(s)
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-1">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
              <Send className="h-4 w-4 text-[#4F46E5]" /> Sent
            </span>
            <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4F46E5]">
              {formatPercent(m.acceptanceRatePct)}
            </span>
          </div>
          <div className="mt-3.5">
            <div className="font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
              {formatNumber(m.successfullySent)}
            </div>
            <p className="mt-2 text-[11.5px] text-[#8E95A9]">Accepted by Firebase</p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
          <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
            <CheckCircle2 className="h-4 w-4 text-[#0284C7]" /> Delivered
          </span>
          <div className="mt-3.5">
            {m.confirmedDelivered !== null ? (
              <div className="font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
                {formatNumber(m.confirmedDelivered)}
              </div>
            ) : (
              <div className="font-display text-[22px] leading-none font-semibold text-[#8E95A9]">
                Unavailable
              </div>
            )}
            <p className="mt-2 text-[11.5px] text-[#8E95A9]">
              Shown: {m.impressions !== null ? formatNumber(m.impressions) : 'Unavailable'}
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-1">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
              <MousePointerClick className="h-4 w-4 text-[#16A34A]" /> Clicks
            </span>
            <span className="rounded-full bg-[#EDFBF3] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#15803D]">
              {formatPercent(m.ctrPct)} CTR
            </span>
          </div>
          <div className="mt-3.5">
            <div className="font-display text-[30px] leading-none font-semibold text-[#15803D] tabular-nums">
              {formatNumber(m.uniqueClicks)}
            </div>
            <p className="mt-2 text-[11.5px] text-[#8E95A9]">
              Unique ({formatNumber(m.totalClicks)} total clicks)
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
          <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
            <Clock className="h-4 w-4 text-[#B45309]" /> Not Clicked
          </span>
          <div className="mt-3.5">
            <div className="font-display text-[30px] leading-none font-semibold text-[#0E1117] tabular-nums">
              {formatNumber(m.notClicked)}
            </div>
            <p className="mt-2 text-[11.5px] text-[#8E95A9]">Remaining accepted recipients</p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-[24px] border border-[#ECEEF5] bg-white p-5 shadow-[0_2px_14px_rgba(15,23,42,0.03)]">
          <span className="flex items-center gap-1.5 text-xs font-medium text-[#5D657A]">
            <AlertTriangle className="h-4 w-4 text-[#DC2626]" /> Failed
          </span>
          <div className="mt-3.5">
            <div
              className={`font-display text-[30px] leading-none font-semibold tabular-nums ${
                m.failedCount > 0 ? 'text-[#DC2626]' : 'text-[#0E1117]'
              }`}
            >
              {formatNumber(m.failedCount)}
            </div>
            <p className="mt-2 text-[11.5px] text-[#8E95A9]">
              {formatNumber(m.retryableFailedCount)} retryable · {formatNumber(m.pendingCount)}{' '}
              pending
            </p>
          </div>
        </div>
      </div>

      {/* Funnel + Original Content + Target Apps */}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Performance Funnel */}
        <Card className="lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#0E1117]">
                Campaign Performance
              </h2>
              <p className="mt-0.5 text-xs text-[#8E95A9]">
                Acceptance, clicks, remaining recipients, and failures.
              </p>
            </div>
            <span className="rounded-full bg-[#EDFBF3] px-3 py-1 font-mono text-xs font-bold text-[#15803D]">
              {formatPercent(m.ctrPct)} CTR
            </span>
          </div>

          <div className="space-y-3">
            {[
              {
                label: 'Successfully Sent',
                value: m.successfullySent,
                display: formatNumber(m.successfullySent),
                color: 'bg-[#7C83F7]',
              },
              {
                label: 'Confirmed Delivered',
                value: m.confirmedDelivered ?? 0,
                display: m.confirmedDelivered !== null ? formatNumber(m.confirmedDelivered) : 'Unavailable',
                color: 'bg-[#38BDF8]',
              },
              {
                label: 'Unique Clicks',
                value: m.uniqueClicks,
                display: formatNumber(m.uniqueClicks),
                color: 'bg-[#16A34A]',
              },
              {
                label: 'Not Clicked (Remaining)',
                value: m.notClicked,
                display: formatNumber(m.notClicked),
                color: 'bg-[#F5B971]',
              },
              {
                label: 'Failed to Send',
                value: m.failedCount,
                display: formatNumber(m.failedCount),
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
                    className={`h-full rounded-full ${bar.color}`}
                    style={{ width: `${pctBarWidth(bar.value, funnelBase)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Middle: Original Notification Content */}
        <Card className="lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#0E1117]">Original Message</h2>
            <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4F46E5]">
              {humanStatusLabel(campaign.notificationType || 'TEXT')}
            </span>
          </div>

          <dl className="mt-4 divide-y divide-[#F1F3F9] text-sm">
            <div className="py-2.5">
              <dt className="text-xs font-medium text-[#8E95A9]">Notification Title</dt>
              <dd className="mt-0.5 font-semibold text-[#0E1117]">{campaign.title}</dd>
            </div>
            <div className="py-2.5">
              <dt className="text-xs font-medium text-[#8E95A9]">Message</dt>
              <dd className="mt-0.5 text-xs leading-relaxed text-[#5D657A]">{campaign.body}</dd>
            </div>
            {campaign.imageUrl && (
              <div className="py-2.5">
                <dt className="mb-1.5 text-xs font-medium text-[#8E95A9]">Promotional Image</dt>
                <dd>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={campaign.imageUrl}
                    alt="Notification banner"
                    referrerPolicy="no-referrer"
                    className="aspect-[2/1] max-h-36 w-full rounded-2xl border border-[#ECEEF5] object-cover"
                  />
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-3 py-2.5 text-xs">
              <dt className="shrink-0 text-[#8E95A9]">Click URL / Link</dt>
              <dd className="truncate font-mono text-[#0E1117]">
                {campaign.clickUrl || campaign.deepLink || 'Opens app'}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-2.5 text-xs">
              <dt className="shrink-0 text-[#8E95A9]">Created By</dt>
              <dd className="truncate font-medium text-[#0E1117]">
                {campaign.createdBy?.fullName || campaign.createdBy?.email || '—'}
              </dd>
            </div>
          </dl>
        </Card>

        {/* Right: Games Included */}
        <Card className="lg:col-span-3">
          <h2 className="font-display text-base font-bold text-[#0E1117]">
            Games ({campaign.targets.length})
          </h2>
          <p className="mt-0.5 text-xs text-[#8E95A9]">
            Applications included in this notification
          </p>
          <div className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-1">
            {campaign.targets.map((t) => (
              <Link
                key={t.id}
                href={`/games/${t.game.id}`}
                className="group flex items-center justify-between rounded-[16px] border border-[#ECEEF5] bg-[#FAFBFD] px-3.5 py-2.5 text-xs transition-all hover:border-[#D7DCF4] hover:bg-white"
              >
                <div className="min-w-0 pr-2">
                  <p className="truncate font-semibold text-[#0E1117] group-hover:text-[#4F46E5]">
                    {t.game.name}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[10.5px] text-[#8E95A9]">
                    {t.game.packageId}
                  </p>
                </div>
                <CircleActionIcon className="h-7 w-7 shrink-0" />
              </Link>
            ))}
          </div>
        </Card>
      </div>

      {/* Per-Application Analytics Breakdown (shown for multi-application campaigns) */}
      {campaign.perApplicationBreakdown && campaign.perApplicationBreakdown.length > 1 && (
        <Card padding="p-0" className="mb-6 overflow-hidden">
          <div className="border-b border-[#F1F3F9] px-6 py-4">
            <h2 className="font-display text-base font-bold text-[#0E1117]">
              Application-Level Breakdown ({campaign.perApplicationBreakdown.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#8E95A9]">
              Individual delivery, click, and invalid-token metrics per application from this campaign&rsquo;s snapshot.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                <tr>
                  <th className="px-6 py-3">Application</th>
                  <th className="px-3 py-3 text-right">Targeted</th>
                  <th className="px-3 py-3 text-right">Sent</th>
                  <th className="px-3 py-3 text-right">Delivered</th>
                  <th className="px-3 py-3 text-right">Clicked</th>
                  <th className="px-3 py-3 text-right">Not Clicked</th>
                  <th className="px-3 py-3 text-right">Failed</th>
                  <th className="px-3 py-3 text-right">Invalid Tokens</th>
                  <th className="px-6 py-3 text-right">CTR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F9]">
                {campaign.perApplicationBreakdown.map((appRow) => (
                  <tr key={appRow.gameId} className="transition-colors hover:bg-[#F8F9FC]">
                    <td className="px-6 py-3">
                      <Link
                        href={`/games/${appRow.gameId}`}
                        className="font-semibold text-[#0E1117] hover:text-[#4F46E5]"
                      >
                        {appRow.gameName}
                      </Link>
                      <p className="font-mono text-[10.5px] text-[#8E95A9]">{appRow.packageId}</p>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                      {formatNumber(appRow.targetedRecipients)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                      {formatNumber(appRow.accepted)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                      {appRow.confirmedDelivered !== null
                        ? formatNumber(appRow.confirmedDelivered)
                        : '—'}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                      {formatNumber(appRow.uniqueClicks)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                      {formatNumber(appRow.notClicked)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                      <span
                        className={
                          appRow.failed > 0 ? 'font-semibold text-[#DC2626]' : 'text-[#9DA4B8]'
                        }
                      >
                        {formatNumber(appRow.failed)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-[#8E95A9] tabular-nums">
                      {formatNumber(appRow.invalidTokens)}
                    </td>
                    <td className="px-6 py-3 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                      {formatPercent(appRow.ctrPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Recipient Breakdown Tabs: All / Remaining Users (Not Clicked) / Clicked Users */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="flex flex-col justify-between gap-3 border-b border-[#F1F3F9] px-6 py-5 lg:flex-row lg:items-center">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-[#ECEEF5] bg-[#FAFBFD] p-1 sm:rounded-full">
            {(
              [
                { key: 'all', label: `All Deliveries (${formatNumber(m.submitted)})` },
                {
                  key: 'not_clicked',
                  label: `Remaining Users · Not Clicked (${formatNumber(m.notClicked)})`,
                },
                {
                  key: 'clicked',
                  label: `Clicked Users (${formatNumber(m.uniqueClicks)})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  setDelPage(1);
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                  activeTab === tab.key
                    ? 'bg-[#111318] text-white shadow-xs'
                    : 'text-[#5D657A] hover:text-[#0E1117]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'all' && (
            <select
              aria-label="Filter delivery status"
              value={delStatusFilter}
              onChange={(e) => {
                setDelStatusFilter(e.target.value);
                setDelPage(1);
              }}
              className="h-9 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
            >
              <option value="">All Statuses</option>
              <option value="FCM_ACCEPTED">Successfully Sent</option>
              <option value="FAILED_TRANSIENT">Retryable Failure</option>
              <option value="FAILED_PERMANENT">Permanent Failure</option>
              <option value="QUEUED">Pending / Queued</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          )}
        </div>

        {deliveries.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<Send className="h-5 w-5" />}
              title={
                activeTab === 'clicked'
                  ? 'No confirmed clicks recorded yet'
                  : activeTab === 'not_clicked'
                    ? 'No remaining unclicked recipients'
                    : 'No delivery records found'
              }
              description={
                activeTab === 'clicked'
                  ? 'When players tap this notification inside the game, their confirmed click appears here automatically.'
                  : activeTab === 'not_clicked'
                    ? 'All accepted recipients have either clicked or no accepted deliveries exist yet.'
                    : 'Delivery rows appear once this campaign runs against eligible devices.'
              }
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                  <tr>
                    <th className="px-6 py-3.5">Application &amp; Device</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5">Attempt</th>
                    <th className="px-4 py-3.5">Outcome</th>
                    <th className="px-6 py-3.5 text-right">Time (IST)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F9]">
                  {deliveries.map((d) => (
                    <tr key={d.id} className="transition-colors hover:bg-[#F8F9FC]">
                      <td className="px-6 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[#0E1117]">{d.game.name}</span>
                          {d.installation?.platform && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                d.installation.platform === 'IOS'
                                  ? 'bg-[#111318] text-white'
                                  : 'bg-[#EDFBF3] text-[#15803D]'
                              }`}
                            >
                              {d.installation.platform === 'IOS' ? 'iOS' : 'Android'}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-[#8E95A9]">
                          {d.deliveryChannel === 'TOPIC'
                            ? `Topic: ${d.topicName}`
                            : [d.installation?.deviceModel, d.installation?.fcmTokenMasked || 'Device']
                                .filter(Boolean)
                                .join(' · ')}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={d.status} />
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[#5D657A]">
                        #{d.attemptCount}
                        {d.retryOfDeliveryId && (
                          <span className="ml-1.5 rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10px] font-semibold text-[#4F46E5]">
                            Retry
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        {d.errorCode ? (
                          <div>
                            <p className="font-mono font-semibold text-[#DC2626]">{d.errorCode}</p>
                            <p className="max-w-md truncate text-[#8E95A9]">{d.errorMessage}</p>
                          </div>
                        ) : activeTab === 'clicked' ? (
                          <span className="font-semibold text-[#15803D]">Notification Clicked</span>
                        ) : activeTab === 'not_clicked' ? (
                          <span className="text-[#B45309]">Sent · Not yet clicked</span>
                        ) : (
                          <span className="font-mono text-[11px] text-[#15803D]">
                            {d.fcmMessageId || 'Accepted'}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                        {formatIstDateTime(d.sentAt || d.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationBar
              page={delPagination.page}
              limit={delPagination.limit}
              total={delPagination.total}
              totalPages={delPagination.totalPages}
              onPageChange={setDelPage}
            />
          </>
        )}
      </Card>

      <ConfirmDialog
        open={confirmRetry}
        onClose={() => setConfirmRetry(false)}
        onConfirm={() => void handleSafeRetry()}
        title="Retry Eligible Failed Deliveries?"
        description="Only temporary failed deliveries on active devices will be retried. Already sent messages and invalid/uninstalled tokens are skipped automatically."
        confirmLabel="Retry Eligible Failures"
        loading={acting}
      />

      <ConfirmDialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => void handleCancel()}
        title="Cancel Campaign?"
        description="Pending queued batches or scheduled sends for this campaign will stop immediately."
        confirmLabel="Cancel Campaign"
        danger
        loading={acting}
      />
    </div>
  );
}

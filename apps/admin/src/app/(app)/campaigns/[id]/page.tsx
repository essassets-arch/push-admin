'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  Send,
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
  StatCard,
  StatusBadge,
  TableSkeleton,
  useToast,
} from '@/components/ui/Primitives';
import { ApiError, apiFetch } from '@/lib/api-client';
import { formatIstDateTime, formatNumber, humanStatusLabel } from '@/lib/format';
import type { CampaignDetailResponse, DeliveryRowItem, PaginationMeta } from '@/lib/types';

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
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
  const [delStatusFilter, setDelStatusFilter] = useState('');
  const [delPage, setDelPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmRetry, setConfirmRetry] = useState(false);
  const [acting, setActing] = useState(false);

  const loadCampaign = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const [cRes, dRes] = await Promise.all([
          apiFetch<CampaignDetailResponse>(`/campaigns/${params.id}`),
          apiFetch<{ items: DeliveryRowItem[]; pagination: PaginationMeta }>(
            `/campaigns/${params.id}/deliveries?page=${delPage}&limit=25${
              delStatusFilter ? `&status=${delStatusFilter}` : ''
            }`,
          ),
        ]);
        setCampaign(cRes);
        setDeliveries(dRes.items);
        setDelPagination(dRes.pagination);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Unable to load campaign details.');
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [params.id, delPage, delStatusFilter],
  );

  useEffect(() => {
    void loadCampaign();
  }, [loadCampaign]);

  const isInFlight = campaign?.status === 'QUEUED' || campaign?.status === 'PROCESSING';
  useEffect(() => {
    if (!isInFlight) return;
    const timer = setInterval(() => {
      void loadCampaign(true);
    }, 2500);
    return () => clearInterval(timer);
  }, [isInFlight, loadCampaign]);

  const handleCancel = async () => {
    setActing(true);
    try {
      await apiFetch(`/campaigns/${params.id}/cancel`, { method: 'POST' });
      setConfirmCancel(false);
      pushToast({ type: 'success', title: 'Campaign cancelled' });
      await loadCampaign(true);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        setConfirmCancel(false);
        await loadCampaign(true);
        pushToast({
          type: 'info',
          title: 'Campaign already finished',
          message:
            'This campaign completed sending before cancel was requested. Status has been refreshed.',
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
        title: 'Safe Retry completed',
        message: `${res.retriedCount} eligible deliveries retried (${res.skippedPermanentOrIneligible} permanent/ineligible skipped).`,
      });
      await loadCampaign();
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

  if (loading && !campaign) return <TableSkeleton rows={6} cols={5} />;
  if (error || !campaign) {
    return <ErrorState message={error || 'Campaign not found.'} onRetry={() => void loadCampaign()} />;
  }

  const canRetry =
    hasPermission('campaigns:retry') &&
    (campaign.status === 'PARTIALLY_FAILED' || campaign.status === 'FAILED');
  const canCancel =
    hasPermission('campaigns:cancel') &&
    ['DRAFT', 'SCHEDULED', 'QUEUED', 'PROCESSING'].includes(campaign.status);

  const acceptPct =
    campaign.submittedCount > 0
      ? Math.round((campaign.fcmAcceptedCount / campaign.submittedCount) * 100)
      : 0;

  return (
    <div>
      <PageHeader
        title={campaign.name}
        subtitle={`${humanStatusLabel(campaign.targetMode)} · Created ${formatIstDateTime(campaign.createdAt)}`}
        breadcrumbs={[
          { label: 'Overview', href: '/overview' },
          { label: 'Campaigns', href: '/campaigns' },
          { label: campaign.name },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={campaign.status} />
            <Button variant="secondary" size="sm" onClick={() => void loadCampaign(true)}>
              <RefreshCw className={`h-3.5 w-3.5 ${isInFlight ? 'animate-spin' : ''}`} /> Refresh
            </Button>
            {canRetry && (
              <Button size="sm" onClick={() => setConfirmRetry(true)}>
                <RotateCcw className="h-3.5 w-3.5" /> Safe Retry Failed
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

      {/* Funnel KPI Strip */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Submitted"
          value={formatNumber(campaign.submittedCount)}
          meta={`Estimated target: ${formatNumber(campaign.estimatedTargetCount)}`}
          accent="brand"
          icon={<Send className="h-4 w-4" />}
        />
        <StatCard
          label="Accepted by Firebase"
          value={formatNumber(campaign.fcmAcceptedCount)}
          meta={`${acceptPct}% acceptance rate`}
          accent="success"
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <StatCard
          label="Failed Sends"
          value={formatNumber(campaign.failedCount)}
          meta={`${formatNumber(campaign.deliveriesByStatus.FAILED_TRANSIENT || 0)} retryable · ${formatNumber(campaign.deliveriesByStatus.FAILED_PERMANENT || 0)} permanent`}
          accent={campaign.failedCount > 0 ? 'danger' : 'default'}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
        <StatCard
          label="App Telemetry Opens"
          value={formatNumber(campaign.telemetry.opened)}
          meta={`${formatNumber(campaign.telemetry.received)} received · ${formatNumber(campaign.telemetry.displayed)} displayed`}
          accent="success"
          icon={<MousePointerClick className="h-4 w-4" />}
        />
      </div>

      {/* Message Content & Target Games */}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#0E1117]">Message Summary</h2>
            <span className="rounded-full bg-[#EEF0FF] px-3 py-1 text-[11px] font-semibold text-[#4F46E5]">
              {humanStatusLabel(campaign.notificationType || 'TEXT')}
            </span>
          </div>

          {/* Pillio Hatched Acceptance Bar */}
          {campaign.submittedCount > 0 && (
            <div className="mt-4 rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#5D657A]">Delivery Acceptance Progress</span>
                <span className="font-mono font-semibold text-[#0E1117] tabular-nums">
                  {acceptPct}%
                </span>
              </div>
              <div className="ess-hatched-track mt-2 h-2.5 w-full overflow-hidden rounded-full">
                <div
                  className={`h-full rounded-full transition-all ${
                    campaign.failedCount > 0 && acceptPct < 60 ? 'bg-[#F49090]' : 'bg-[#9BA0F9]'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(2, acceptPct))}%` }}
                />
              </div>
            </div>
          )}

          <dl className="mt-4 divide-y divide-[#F1F3F9] text-sm">
            <div className="py-3">
              <dt className="text-xs font-medium text-[#8E95A9]">Title</dt>
              <dd className="mt-0.5 font-semibold text-[#0E1117]">{campaign.title}</dd>
            </div>
            <div className="py-3">
              <dt className="text-xs font-medium text-[#8E95A9]">Body</dt>
              <dd className="mt-0.5 text-[#5D657A]">{campaign.body}</dd>
            </div>
            {campaign.imageUrl && (
              <div className="py-3">
                <dt className="mb-1.5 text-xs font-medium text-[#8E95A9]">Promotional Image</dt>
                <dd className="space-y-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={campaign.imageUrl}
                    alt="Campaign banner"
                    referrerPolicy="no-referrer"
                    className="aspect-[2/1] max-h-40 w-full rounded-2xl border border-[#ECEEF5] object-cover"
                  />
                  <p className="truncate font-mono text-[11px] text-[#8E95A9]">
                    {campaign.imageUrl}
                  </p>
                </dd>
              </div>
            )}
            <div className="flex justify-between py-3 text-xs">
              <dt className="text-[#8E95A9]">Category / Priority</dt>
              <dd className="font-semibold text-[#0E1117]">
                {campaign.category} · {campaign.priority}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-3 text-xs">
              <dt className="shrink-0 text-[#8E95A9]">Click URL / Deep Link</dt>
              <dd className="truncate font-mono text-[#0E1117]">
                {campaign.clickUrl || campaign.deepLink || '—'}
              </dd>
            </div>
            <div className="flex justify-between py-3 text-xs">
              <dt className="text-[#8E95A9]">Submitted At (IST)</dt>
              <dd className="font-mono text-[#5D657A]">{formatIstDateTime(campaign.submittedAt)}</dd>
            </div>
          </dl>
        </Card>

        <Card>
          <h2 className="font-display text-base font-bold text-[#0E1117]">
            Targeted Games ({campaign.targets.length})
          </h2>
          <div className="mt-4 max-h-72 space-y-2 overflow-y-auto pr-1">
            {campaign.targets.map((t) => (
              <Link
                key={t.id}
                href={`/games/${t.game.id}`}
                className="group flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] px-4 py-3 text-xs transition-all hover:border-[#D7DCF4] hover:bg-white"
              >
                <div className="min-w-0 pr-2">
                  <p className="truncate font-semibold text-[#0E1117] group-hover:text-[#4F46E5]">
                    {t.game.name}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-[#8E95A9]">
                    {t.topicName || t.game.packageId}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <span className="font-mono text-xs font-medium text-[#5D657A] tabular-nums">
                    Est. {formatNumber(t.estimatedInstallations)}
                  </span>
                  <CircleActionIcon className="h-7 w-7" />
                </div>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      {/* Per-Delivery Audit Log */}
      <Card padding="p-0" className="overflow-hidden">
        <div className="flex flex-col justify-between gap-3 border-b border-[#F1F3F9] px-6 py-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-base font-bold text-[#0E1117]">Delivery Records</h2>
            <p className="mt-0.5 text-xs text-[#8E95A9]">
              Individual device or topic attempts with error classification and retry lineage.
            </p>
          </div>
          <select
            aria-label="Filter delivery status"
            value={delStatusFilter}
            onChange={(e) => {
              setDelStatusFilter(e.target.value);
              setDelPage(1);
            }}
            className="h-9 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
          >
            <option value="">All Delivery Statuses</option>
            <option value="FCM_ACCEPTED">Accepted by Firebase</option>
            <option value="FAILED_TRANSIENT">Retryable Error</option>
            <option value="FAILED_PERMANENT">Permanent Error</option>
            <option value="QUEUED">Queued</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>

        {deliveries.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Send className="h-5 w-5" />}
              title="No delivery rows recorded"
              description="Delivery rows are created once this campaign runs against eligible installations or topics."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                  <tr>
                    <th className="px-6 py-3.5">Game &amp; Target</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5">Attempt</th>
                    <th className="px-4 py-3.5">Diagnostics</th>
                    <th className="px-6 py-3.5 text-right">Time (IST)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F9]">
                  {deliveries.map((d) => (
                    <tr key={d.id} className="transition-colors hover:bg-[#F8F9FC]">
                      <td className="px-6 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-[#0E1117]">{d.game.name}</p>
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
                            <p className="max-w-md truncate text-[#8E95A9] xl:max-w-lg">{d.errorMessage}</p>
                          </div>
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
        title="Run Safe Retry for Failed Deliveries?"
        description="Only eligible temporary failures on active devices will be retried. Already accepted messages and permanently invalid tokens will never be duplicated."
        confirmLabel="Retry Eligible Failures"
        loading={acting}
      />

      <ConfirmDialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => void handleCancel()}
        title="Cancel Campaign?"
        description="Pending queued batches or upcoming schedules for this campaign will be stopped immediately."
        confirmLabel="Cancel Campaign"
        danger
        loading={acting}
      />
    </div>
  );
}

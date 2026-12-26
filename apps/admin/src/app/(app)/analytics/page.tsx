'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart3, Info } from 'lucide-react';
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
import {
  Button,
  Card,
  CircleActionIcon,
  EmptyState,
  ErrorState,
  PageHeader,
  StatusBadge,
  TableSkeleton,
} from '@/components/ui/Primitives';
import { apiFetch } from '@/lib/api-client';
import { formatIstDateTime, formatNumber, formatPercent } from '@/lib/format';
import type { GameAnalyticsRow, GameListItem } from '@/lib/types';

interface DeliveryAnalyticsResponse {
  dailySeries: Array<{
    day: string;
    submitted: number;
    fcmAccepted: number;
    failed: number;
    received: number;
    displayed: number;
    opened: number;
  }>;
  errorBreakdown: Array<{ errorCode: string; status: string; count: number }>;
  metricDefinitions: Record<string, string>;
}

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
];

export default function AnalyticsPage() {
  const [preset, setPreset] = useState('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [gameId, setGameId] = useState('');
  const [gamesList, setGamesList] = useState<GameListItem[]>([]);

  const [gameStats, setGameStats] = useState<GameAnalyticsRow[]>([]);
  const [campaignStats, setCampaignStats] = useState<CampaignAnalyticsRow[]>([]);
  const [deliveryStats, setDeliveryStats] = useState<DeliveryAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ items: GameListItem[] }>('/games?limit=100')
      .then((res) => setGamesList(res.items))
      .catch(() => undefined);
  }, []);

  const loadAnalytics = useCallback(async () => {
    if (preset === 'custom' && (!customFrom || !customTo)) return;
    setLoading(true);
    setError(null);
    try {
      const baseQs = new URLSearchParams({ preset });
      if (preset === 'custom') {
        baseQs.set('from', new Date(`${customFrom}T00:00:00+05:30`).toISOString());
        baseQs.set('to', new Date(`${customTo}T23:59:59+05:30`).toISOString());
      }
      const scopedQs = new URLSearchParams(baseQs);
      if (gameId) scopedQs.set('gameId', gameId);

      const [gRes, cRes, dRes] = await Promise.all([
        apiFetch<{ items: GameAnalyticsRow[] }>(`/analytics/games?${baseQs.toString()}`),
        apiFetch<{ items: CampaignAnalyticsRow[] }>(
          `/analytics/campaigns?${scopedQs.toString()}&limit=25`,
        ),
        apiFetch<DeliveryAnalyticsResponse>(`/analytics/deliveries?${scopedQs.toString()}`),
      ]);
      setGameStats(gRes.items);
      setCampaignStats(cRes.items);
      setDeliveryStats(dRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [preset, customFrom, customTo, gameId]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  return (
    <div>
      <PageHeader
        title="Analytics"
        subtitle="Honest campaign-wise, game-wise, and date-wise notification metrics with explicit denominators."
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Analytics' }]}
      />

      {/* Filter Bar */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[#ECEEF5] bg-white p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPreset(p.key)}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                preset === p.key
                  ? 'bg-[#111318] text-white shadow-xs'
                  : 'text-[#5D657A] hover:bg-[#F4F5FA] hover:text-[#0E1117]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {preset === 'custom' && (
            <>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="h-9 rounded-full border border-[#E2E5F0] bg-white px-3 text-xs text-[#0E1117]"
              />
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-9 rounded-full border border-[#E2E5F0] bg-white px-3 text-xs text-[#0E1117]"
              />
              <Button size="sm" onClick={() => void loadAnalytics()}>
                Apply
              </Button>
            </>
          )}
          <select
            aria-label="Filter analytics by game"
            value={gameId}
            onChange={(e) => setGameId(e.target.value)}
            className="h-10 rounded-full border border-[#ECEEF5] bg-white px-4 text-xs font-medium text-[#0E1117] shadow-[0_2px_8px_rgba(15,23,42,0.03)] focus:border-[#8B92F6]"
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

      {/* Transparent Denominator Banner */}
      <div className="mb-6 flex items-start gap-3 rounded-[22px] border border-[#DCE0FE] bg-[#F6F7FF] p-4 text-xs text-[#5D657A]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" />
        <div className="space-y-1">
          <p className="font-semibold text-[#0E1117]">Transparent Engagement Definitions</p>
          <p className="leading-relaxed">
            <strong className="text-[#0E1117]">Accepted by Firebase</strong> counts messages accepted
            by Google servers (not guaranteed handset delivery).{' '}
            <strong className="text-[#0E1117]">Acceptance Rate</strong> = Accepted ÷ Submitted.{' '}
            <strong className="text-[#0E1117]">Open Rate (vs Accepted)</strong> = Confirmed Opens ÷
            Accepted. <strong className="text-[#0E1117]">Open Rate (vs Displayed)</strong> =
            Confirmed Opens ÷ Confirmed Displays.
          </p>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={8} cols={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadAnalytics()} />
      ) : (
        <div className="space-y-6">
          {/* Date-Wise Trend & Error Breakdown */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8">
              <h2 className="font-display text-base font-bold text-[#0E1117]">
                Date-Wise Delivery &amp; Opens (IST)
              </h2>
              <p className="mt-0.5 mb-5 text-xs text-[#8E95A9]">
                Daily counts across submitted, Firebase accepted, failed, displayed, and opened events.
              </p>
              {!deliveryStats || deliveryStats.dailySeries.length === 0 ? (
                <EmptyState
                  icon={<BarChart3 className="h-5 w-5" />}
                  title="No date-wise events yet"
                  description="Send a campaign to populate real daily delivery and engagement charts."
                />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={deliveryStats.dailySeries}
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
                      <Bar dataKey="opened" name="Opened" fill="#16A34A" radius={[6, 6, 0, 0]} />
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
              {!deliveryStats || deliveryStats.errorBreakdown.length === 0 ? (
                <div className="rounded-[18px] border border-dashed border-[#DDE1EE] bg-[#FAFBFD] p-8 text-center text-xs text-[#8E95A9]">
                  Zero failed sends recorded in this range.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {deliveryStats.errorBreakdown.map((errRow) => (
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

          {/* Game-Wise Statistics */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="border-b border-[#F1F3F9] px-6 py-5">
              <h2 className="font-display text-base font-bold text-[#0E1117]">
                Game-Wise Statistics
              </h2>
              <p className="mt-0.5 text-xs text-[#8E95A9]">
                Active device base, Firebase acceptance, failures, and app-confirmed opens per title.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                  <tr>
                    <th className="px-6 py-3.5">Game</th>
                    <th className="px-4 py-3.5 text-right">Active Devices</th>
                    <th className="px-4 py-3.5 text-right">Submitted</th>
                    <th className="px-4 py-3.5 text-right">Accepted</th>
                    <th className="px-4 py-3.5 text-right">Failed</th>
                    <th className="px-4 py-3.5 text-right">Displayed / Opened</th>
                    <th className="px-4 py-3.5 text-right">Open Rate</th>
                    <th className="px-6 py-3.5 text-right" aria-label="Open" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F9]">
                  {gameStats.map((row) => (
                    <tr key={row.id} className="group transition-colors hover:bg-[#F8F9FC]">
                      <td className="px-6 py-3.5">
                        <Link
                          href={`/games/${row.id}`}
                          className="font-semibold text-[#0E1117] transition-colors hover:text-[#4F46E5]"
                        >
                          {row.name}
                        </Link>
                        <p className="mt-0.5 font-mono text-[11px] text-[#8E95A9]">{row.packageId}</p>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#0E1117]">
                        {formatNumber(row.activeValidTokens)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#5D657A]">
                        {formatNumber(row.messagesSubmitted)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                        {formatNumber(row.fcmAccepted)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-[#DC2626] tabular-nums">
                        {formatNumber(row.failedSends)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#5D657A]">
                        {formatNumber(row.notificationsDisplayed)} / {formatNumber(row.notificationsOpened)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                        {formatPercent(row.rates.openRateVsFcmAcceptedPct)}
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

          {/* Campaign-Wise Statistics */}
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
                      <th className="px-4 py-3.5 text-right">Opened</th>
                      <th className="px-4 py-3.5 text-right">Open / Accepted</th>
                      <th className="px-4 py-3.5 text-right">Date (IST)</th>
                      <th className="px-6 py-3.5 text-right" aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {campaignStats.map((c) => (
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
                        <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                          {formatNumber(c.notificationsOpened)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#5D657A]">
                          {formatPercent(c.rates.openRateVsFcmAcceptedPct)}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs text-[#8E95A9] tabular-nums">
                          {formatIstDateTime(c.submittedAt || c.createdAt)}
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <Link href={`/campaigns/${c.id}`} className="inline-flex">
                            <CircleActionIcon className="h-7 w-7" />
                          </Link>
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
    </div>
  );
}

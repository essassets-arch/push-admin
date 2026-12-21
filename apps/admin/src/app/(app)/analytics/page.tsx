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
      <Card padding="p-3.5" className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPreset(p.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  preset === p.key
                    ? 'bg-[#0B1528] text-white'
                    : 'text-[#475569] hover:bg-[#F1F5F9]'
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
                  className="h-8 rounded-lg border border-[#CBD5E1] px-2 text-xs"
                />
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-8 rounded-lg border border-[#CBD5E1] px-2 text-xs"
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
              className="h-8 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs"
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
      </Card>

      {/* Transparent Denominator Banner */}
      <div className="mb-6 flex items-start gap-3 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] p-4 text-xs text-[#1E3A8A]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1D4ED8]" />
        <div className="space-y-1">
          <p className="font-semibold">Transparent Engagement Definitions</p>
          <p className="text-[#1E40AF]">
            <strong>Accepted by Firebase</strong> counts messages accepted by Google servers (not
            guaranteed handset delivery). <strong>Acceptance Rate</strong> = Accepted ÷ Submitted.{' '}
            <strong>Open Rate (vs Accepted)</strong> = Confirmed Opens ÷ Accepted.{' '}
            <strong>Open Rate (vs Displayed)</strong> = Confirmed Opens ÷ Confirmed Displays.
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
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                Date-Wise Delivery & Opens (IST)
              </h2>
              <p className="mb-4 text-xs text-[#64748B]">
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
                    <BarChart data={deliveryStats.dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E4E8F0" />
                      <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="fcmAccepted" name="Accepted by Firebase" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="failed" name="Failed" fill="#DC2626" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="displayed" name="Displayed" fill="#0284C7" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="opened" name="Opened" fill="#15803D" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-4">
              <h2 className="font-display text-base font-bold text-[#0F172A]">Failure Diagnostics</h2>
              <p className="mb-4 text-xs text-[#64748B]">
                Grouped Firebase send failure reasons in selected date range.
              </p>
              {!deliveryStats || deliveryStats.errorBreakdown.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#E2E8F0] p-6 text-center text-xs text-[#64748B]">
                  Zero failed sends recorded in this range.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {deliveryStats.errorBreakdown.map((errRow) => (
                    <div
                      key={`${errRow.errorCode}-${errRow.status}`}
                      className="flex items-center justify-between rounded-lg border border-[#E4E8F0] p-3 text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate font-mono font-semibold text-[#0F172A]">
                          {errRow.errorCode}
                        </p>
                        <div className="mt-1">
                          <StatusBadge status={errRow.status} />
                        </div>
                      </div>
                      <span className="font-mono text-base font-bold text-[#B91C1C] tabular-nums">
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
            <div className="border-b border-[#E4E8F0] px-5 py-4">
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                Game-Wise Statistics
              </h2>
              <p className="text-xs text-[#64748B]">
                Active device base, Firebase acceptance, failures, and app-confirmed opens per title.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E4E8F0] bg-[#FAFBFD] text-xs font-semibold text-[#64748B]">
                  <tr>
                    <th className="px-5 py-3">Game</th>
                    <th className="px-4 py-3 text-right">Active Devices</th>
                    <th className="px-4 py-3 text-right">Submitted</th>
                    <th className="px-4 py-3 text-right">Accepted</th>
                    <th className="px-4 py-3 text-right">Failed</th>
                    <th className="px-4 py-3 text-right">Displayed / Opened</th>
                    <th className="px-5 py-3 text-right">Open Rate (vs Accepted)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E8F0]">
                  {gameStats.map((row) => (
                    <tr key={row.id} className="hover:bg-[#FAFBFD]">
                      <td className="px-5 py-3">
                        <Link
                          href={`/games/${row.id}`}
                          className="font-semibold text-[#0F172A] hover:text-[#1D4ED8]"
                        >
                          {row.name}
                        </Link>
                        <p className="font-mono text-[11px] text-[#64748B]">{row.packageId}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {formatNumber(row.activeValidTokens)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {formatNumber(row.messagesSubmitted)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                        {formatNumber(row.fcmAccepted)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#B91C1C] tabular-nums">
                        {formatNumber(row.failedSends)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {formatNumber(row.notificationsDisplayed)} / {formatNumber(row.notificationsOpened)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                        {formatPercent(row.rates.openRateVsFcmAcceptedPct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Campaign-Wise Statistics */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="border-b border-[#E4E8F0] px-5 py-4">
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                Campaign-Wise Performance
              </h2>
              <p className="text-xs text-[#64748B]">
                Recent campaigns in the selected date window with full funnel rates.
              </p>
            </div>
            {campaignStats.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748B]">
                No campaigns recorded in this window yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#E4E8F0] bg-[#FAFBFD] text-xs font-semibold text-[#64748B]">
                    <tr>
                      <th className="px-5 py-3">Campaign</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Submitted</th>
                      <th className="px-4 py-3 text-right">Accepted (%)</th>
                      <th className="px-4 py-3 text-right">Opened</th>
                      <th className="px-4 py-3 text-right">Open / Accepted</th>
                      <th className="px-5 py-3 text-right">Date (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E8F0]">
                    {campaignStats.map((c) => (
                      <tr key={c.id} className="hover:bg-[#FAFBFD]">
                        <td className="px-5 py-3">
                          <Link
                            href={`/campaigns/${c.id}`}
                            className="font-semibold text-[#0F172A] hover:text-[#1D4ED8]"
                          >
                            {c.name}
                          </Link>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={c.status} />
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {formatNumber(c.messagesSubmitted)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {formatNumber(c.fcmAccepted)} ({formatPercent(c.rates.fcmAcceptanceRatePct)})
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                          {formatNumber(c.notificationsOpened)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {formatPercent(c.rates.openRateVsFcmAcceptedPct)}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs text-[#64748B] tabular-nums">
                          {formatIstDateTime(c.submittedAt || c.createdAt)}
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

'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Gamepad2,
  Info,
  MousePointerClick,
  Plus,
  Send,
  Smartphone,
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
  PageHeader,
  StatCard,
  StatusBadge,
  TableSkeleton,
} from '@/components/ui/Primitives';
import { apiFetch } from '@/lib/api-client';
import { formatIstDateTime, formatNumber, formatPercent, humanStatusLabel } from '@/lib/format';
import type { OverviewAnalyticsResponse } from '@/lib/types';

const PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'custom', label: 'Custom Range' },
] as const;

export default function OverviewPage() {
  const { hasPermission } = useAuth();
  const [preset, setPreset] = useState<string>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<OverviewAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (preset === 'custom' && (!customFrom || !customTo)) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ preset });
      if (preset === 'custom') {
        qs.set('from', new Date(`${customFrom}T00:00:00+05:30`).toISOString());
        qs.set('to', new Date(`${customTo}T23:59:59+05:30`).toISOString());
      }
      const res = await apiFetch<OverviewAnalyticsResponse>(`/analytics/overview?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard overview.');
    } finally {
      setLoading(false);
    }
  }, [preset, customFrom, customTo]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const s = data?.summary;
  const r = data?.rates;
  const targetableRatio =
    s && s.totalGames > 0 ? Math.round((s.targetingEnabledGames / s.totalGames) * 100) : 0;

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="Live multi-game notification activity across all registered mobile titles."
        actions={
          hasPermission('campaigns:write') ? (
            <Link href="/send">
              <Button>
                <Plus className="h-4 w-4" /> Send Notification
              </Button>
            </Link>
          ) : undefined
        }
      />

      {/* Segmented Date Range Filter Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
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

        {preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 rounded-full border border-[#ECEEF5] bg-white px-3 py-1.5 shadow-2xs">
            <input
              type="date"
              aria-label="Start date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="h-8 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3 text-xs text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
            />
            <span className="text-xs text-[#8E95A9]">to</span>
            <input
              type="date"
              aria-label="End date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="h-8 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3 text-xs text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
            />
            <Button size="sm" onClick={() => void loadOverview()} disabled={!customFrom || !customTo}>
              Apply
            </Button>
          </div>
        )}
      </div>

      {loading && !data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-32 animate-pulse rounded-[22px] border border-[#ECEEF5] bg-white"
              />
            ))}
          </div>
          <TableSkeleton rows={5} cols={5} />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadOverview()} />
      ) : s && r ? (
        <div className="space-y-6">
          {/* Top 6 Clickable Pillio-Style KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <StatCard
              label="Registered Games"
              value={formatNumber(s.totalGames)}
              meta={`${formatNumber(s.activeGames)} active · ${formatNumber(s.targetingEnabledGames)} targetable`}
              href="/games"
              accent="brand"
              icon={<Gamepad2 className="h-4 w-4" />}
            />
            <StatCard
              label="Active Devices"
              value={formatNumber(s.activeInstallations)}
              meta={`${formatNumber(s.totalInstallations)} total registered`}
              href="/devices?status=ACTIVE"
              accent="success"
              icon={<Smartphone className="h-4 w-4" />}
            />
            <StatCard
              label="Campaigns"
              value={formatNumber(s.totalCampaigns)}
              meta={`${formatNumber(s.messagesSubmitted)} messages submitted`}
              href="/campaigns"
              icon={<BellRing className="h-4 w-4" />}
            />
            <StatCard
              label="Accepted"
              value={formatNumber(s.fcmAccepted)}
              meta={`Acceptance: ${formatPercent(r.fcmAcceptanceRatePct)}`}
              href="/analytics"
              accent="success"
              icon={<CheckCircle2 className="h-4 w-4" />}
            />
            <StatCard
              label="Failed Sends"
              value={formatNumber(s.failedSends)}
              meta={`${formatNumber(s.failedTransient)} retryable · ${formatNumber(s.failedPermanent)} permanent`}
              href="/campaigns?status=PARTIALLY_FAILED"
              accent={s.failedSends > 0 ? 'danger' : 'default'}
              icon={<AlertTriangle className="h-4 w-4" />}
            />
            <StatCard
              label="Confirmed Opens"
              value={formatNumber(s.notificationsOpened)}
              meta={`${formatNumber(s.scheduledCampaigns)} scheduled upcoming`}
              href="/scheduled"
              accent="warning"
              icon={<MousePointerClick className="h-4 w-4" />}
            />
          </div>

          {/* Middle Bento Row: Funnel Chart + Attention Queue */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8">
              <div className="mb-5 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0E1117]">
                    Daily Delivery &amp; Engagement Trend
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8E95A9]">
                    Separates Firebase acceptance from confirmed device display and opens (IST days).
                  </p>
                </div>
                <Link
                  href="/analytics"
                  className="inline-flex items-center gap-1 rounded-full border border-[#ECEEF5] bg-[#FAFBFD] px-3.5 py-1.5 text-xs font-medium text-[#0E1117] transition-colors hover:border-[#111318] hover:bg-[#111318] hover:text-white"
                >
                  Full Analytics <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {data.dailySeries.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center rounded-[20px] border border-dashed border-[#DDE1EE] bg-[#FAFBFD] text-center">
                  <p className="text-sm font-medium text-[#0E1117]">
                    No delivery activity recorded in this date range yet.
                  </p>
                  <p className="mt-1 text-xs text-[#8E95A9]">
                    Real statistics appear automatically once campaigns are sent.
                  </p>
                </div>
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
                      <Bar dataKey="submitted" name="Submitted" fill="#CBD1E6" radius={[6, 6, 0, 0]} />
                      <Bar
                        dataKey="fcmAccepted"
                        name="Accepted by Firebase"
                        fill="#7C83F7"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar dataKey="displayed" name="Displayed" fill="#38BDF8" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="opened" name="Opened" fill="#16A34A" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              <div className="mt-5 flex items-start gap-2.5 rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3.5 text-xs text-[#5D657A]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#6366F1]" />
                <span>
                  <strong className="font-semibold text-[#0E1117]">Honest Metric Definition:</strong>{' '}
                  Accepted by Firebase means Firebase received the message request, not confirmed
                  display on a player&apos;s phone. Received ({formatNumber(s.deliveryTelemetryReceived)}),
                  Displayed ({formatNumber(s.notificationsDisplayed)}), and Opened (
                  {formatNumber(s.notificationsOpened)}) are counted strictly from app events.
                </span>
              </div>
            </Card>

            <Card className="flex flex-col justify-between lg:col-span-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#0E1117]">Attention Queue</h2>
                <p className="mt-0.5 text-xs text-[#8E95A9]">
                  Operational items requiring quick review or follow-up.
                </p>

                <div className="mt-4 space-y-2.5">
                  <Link
                    href="/scheduled"
                    className="group flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3.5 transition-all hover:border-[#D7DCF4] hover:bg-white hover:shadow-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFF8EB] text-[#B45309]">
                        <CalendarClock className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#0E1117]">Upcoming Scheduled</p>
                        <p className="text-xs text-[#8E95A9]">Queued for IST / UTC delivery</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-lg font-semibold text-[#0E1117] tabular-nums">
                        {formatNumber(s.scheduledCampaigns)}
                      </span>
                      <CircleActionIcon className="h-7 w-7" />
                    </div>
                  </Link>

                  <Link
                    href="/campaigns?status=PARTIALLY_FAILED"
                    className="group flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3.5 transition-all hover:border-[#FAD6D6] hover:bg-white hover:shadow-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FEF2F2] text-[#DC2626]">
                        <AlertTriangle className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#0E1117]">Retryable Failures</p>
                        <p className="text-xs text-[#8E95A9]">Eligible for Safe Retry</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-lg font-semibold text-[#DC2626] tabular-nums">
                        {formatNumber(s.failedTransient)}
                      </span>
                      <CircleActionIcon className="h-7 w-7" />
                    </div>
                  </Link>

                  <Link
                    href="/devices?onlyStale=true"
                    className="group flex items-center justify-between rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3.5 transition-all hover:border-[#D7DCF4] hover:bg-white hover:shadow-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4F46E5]">
                        <Smartphone className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#0E1117]">Device Token Hygiene</p>
                        <p className="text-xs text-[#8E95A9]">Inspect stale or duplicate tokens</p>
                      </div>
                    </div>
                    <CircleActionIcon className="h-7 w-7" />
                  </Link>
                </div>
              </div>

              {/* Pillio-style Hatched Progress Catalog Coverage Box */}
              <div className="mt-5 rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#0E1117]">Targeting Coverage</span>
                  <span className="font-mono font-semibold text-[#4F46E5] tabular-nums">
                    {s.targetingEnabledGames} / {s.totalGames} games
                  </span>
                </div>
                <div className="ess-hatched-track mt-2.5 h-2.5 w-full overflow-hidden rounded-full">
                  <div
                    className="h-full rounded-full bg-[#9BA0F9] transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(4, targetableRatio))}%` }}
                  />
                </div>
                <p className="mt-2.5 text-[11.5px] leading-relaxed text-[#5D657A]">
                  {formatNumber(s.totalGames - s.targetingEnabledGames)} games currently have
                  targeting paused to protect draft or staged builds.
                </p>
              </div>
            </Card>
          </div>

          {/* Bottom Row: Spacious Pillio-Style Recent Campaign Activity */}
          <Card padding="p-0" className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#F1F3F9] px-6 py-5">
              <div>
                <h2 className="font-display text-base font-bold text-[#0E1117]">
                  Recent Campaign Activity
                </h2>
                <p className="mt-0.5 text-xs text-[#8E95A9]">
                  Latest campaigns created or sent across your catalog.
                </p>
              </div>
              <Link
                href="/campaigns"
                className="inline-flex items-center gap-1 rounded-full border border-[#ECEEF5] bg-[#FAFBFD] px-3.5 py-1.5 text-xs font-medium text-[#0E1117] transition-colors hover:border-[#111318] hover:bg-[#111318] hover:text-white"
              >
                View All <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {data.recentCampaigns.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<BellRing className="h-5 w-5" />}
                  title="No campaigns created yet"
                  description="Start by composing a targeted notification for one game, selected titles, or all eligible games."
                  action={
                    hasPermission('campaigns:write') ? (
                      <Link href="/send">
                        <Button size="sm">
                          <Send className="h-3.5 w-3.5" /> Compose First Campaign
                        </Button>
                      </Link>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                    <tr>
                      <th className="px-6 py-3.5">Campaign</th>
                      <th className="px-4 py-3.5">Target</th>
                      <th className="px-4 py-3.5">Status</th>
                      <th className="px-4 py-3.5 text-right">Accepted / Failed</th>
                      <th className="px-4 py-3.5 text-right">Time (IST)</th>
                      <th className="px-6 py-3.5 text-right" aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {data.recentCampaigns.slice(0, 6).map((c) => (
                      <tr key={c.id} className="group transition-colors hover:bg-[#F8F9FC]">
                        <td className="px-6 py-4">
                          <Link
                            href={`/campaigns/${c.id}`}
                            className="font-semibold text-[#0E1117] transition-colors hover:text-[#4F46E5]"
                          >
                            {c.name}
                          </Link>
                          <p className="mt-0.5 max-w-md truncate text-xs text-[#8E95A9] xl:max-w-lg">{c.title}</p>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap gap-1.5">
                            {c.targets.slice(0, 2).map((t) => (
                              <span
                                key={t.game.id}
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
                            {c.targets.length === 0 && (
                              <span className="text-xs text-[#8E95A9]">
                                {humanStatusLabel(c.targetMode)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <StatusBadge status={c.status} />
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
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}

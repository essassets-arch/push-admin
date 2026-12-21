'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Gamepad2,
  Info,
  MousePointerClick,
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

  return (
    <div>
      <PageHeader
        title="Overview"
        subtitle="Live multi-game notification activity across all registered Android titles."
        actions={
          hasPermission('campaigns:write') ? (
            <Link href="/send">
              <Button>
                <Send className="h-4 w-4" /> Send Notification
              </Button>
            </Link>
          ) : undefined
        }
      />

      {/* Date Range Filter Bar */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E8F0] bg-white p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPreset(p.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                preset === p.key
                  ? 'bg-[#0B1528] text-white'
                  : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              aria-label="Start date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="h-8 rounded-lg border border-[#CBD5E1] px-2.5 text-xs text-[#0F172A]"
            />
            <span className="text-xs text-[#64748B]">to</span>
            <input
              type="date"
              aria-label="End date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="h-8 rounded-lg border border-[#CBD5E1] px-2.5 text-xs text-[#0F172A]"
            />
            <Button size="sm" onClick={() => void loadOverview()} disabled={!customFrom || !customTo}>
              Apply
            </Button>
          </div>
        )}
      </div>

      {loading && !data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-28 animate-pulse rounded-xl border border-[#E4E8F0] bg-white" />
            ))}
          </div>
          <TableSkeleton rows={5} cols={5} />
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadOverview()} />
      ) : s && r ? (
        <div className="space-y-6">
          {/* Top 6 Clickable Command-Center KPI Cards */}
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
              label="Accepted by Firebase"
              value={formatNumber(s.fcmAccepted)}
              meta={`Acceptance rate: ${formatPercent(r.fcmAcceptanceRatePct)}`}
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

          {/* Middle Row: 65% Funnel Trend Chart + 35% Attention Queue */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8">
              <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <h2 className="font-display text-base font-bold text-[#0F172A]">
                    Daily Delivery & Engagement Trend
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Separates Firebase acceptance from confirmed device display and opens (IST days).
                  </p>
                </div>
                <Link
                  href="/analytics"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
                >
                  Full Analytics <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {data.dailySeries.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-[#E2E8F0] bg-[#FAFBFD] text-center">
                  <p className="text-sm font-medium text-[#334155]">
                    No delivery activity recorded in this date range yet.
                  </p>
                  <p className="mt-1 text-xs text-[#64748B]">
                    Real statistics appear automatically once campaigns are sent.
                  </p>
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E4E8F0" />
                      <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '10px',
                          border: '1px solid #E4E8F0',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="submitted" name="Submitted" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="fcmAccepted" name="Accepted by Firebase" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="displayed" name="Displayed" fill="#0EA5E9" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="opened" name="Opened" fill="#15803D" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}

              <div className="mt-4 flex items-start gap-2 rounded-lg bg-[#F8FAFC] p-3 text-xs text-[#475569]">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
                <span>
                  <strong>Honest Metric Definition:</strong> Accepted by Firebase means Firebase
                  received the message request, not confirmed display on a player&apos;s phone.
                  Received ({formatNumber(s.deliveryTelemetryReceived)}), Displayed (
                  {formatNumber(s.notificationsDisplayed)}), and Opened (
                  {formatNumber(s.notificationsOpened)}) are counted strictly from app events.
                </span>
              </div>
            </Card>

            <Card className="flex flex-col justify-between lg:col-span-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#0F172A]">Attention Queue</h2>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  Operational items requiring quick review or follow-up.
                </p>

                <div className="mt-4 space-y-3">
                  <Link
                    href="/scheduled"
                    className="flex items-center justify-between rounded-xl border border-[#E4E8F0] p-3.5 transition-colors hover:border-[#BFDBFE] hover:bg-[#FAFBFD]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FEF3C7] text-[#B45309]">
                        <CalendarClock className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#0F172A]">Upcoming Scheduled</p>
                        <p className="text-xs text-[#64748B]">Queued for IST / UTC delivery</p>
                      </div>
                    </div>
                    <span className="font-mono text-base font-bold text-[#0F172A] tabular-nums">
                      {formatNumber(s.scheduledCampaigns)}
                    </span>
                  </Link>

                  <Link
                    href="/campaigns?status=PARTIALLY_FAILED"
                    className="flex items-center justify-between rounded-xl border border-[#E4E8F0] p-3.5 transition-colors hover:border-[#FECACA] hover:bg-[#FEF2F2]/40"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FEE2E2] text-[#B91C1C]">
                        <AlertTriangle className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#0F172A]">Retryable Failures</p>
                        <p className="text-xs text-[#64748B]">Eligible for Safe Retry</p>
                      </div>
                    </div>
                    <span className="font-mono text-base font-bold text-[#B91C1C] tabular-nums">
                      {formatNumber(s.failedTransient)}
                    </span>
                  </Link>

                  <Link
                    href="/devices?onlyStale=true"
                    className="flex items-center justify-between rounded-xl border border-[#E4E8F0] p-3.5 transition-colors hover:border-[#BFDBFE] hover:bg-[#FAFBFD]"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1D4ED8]">
                        <Smartphone className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#0F172A]">Device Token Hygiene</p>
                        <p className="text-xs text-[#64748B]">Inspect stale or duplicate tokens</p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[#64748B]" />
                  </Link>
                </div>
              </div>

              <div className="mt-5 rounded-xl border border-[#E4E8F0] bg-[#FAFBFD] p-3.5">
                <p className="text-xs font-semibold text-[#0F172A]">Targeting Guardrail Active</p>
                <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                  {formatNumber(s.totalGames - s.targetingEnabledGames)} games (including Carrom
                  Clash and draft titles) currently have targeting paused to protect live configs.
                </p>
              </div>
            </Card>
          </div>

          {/* Bottom Row: Compact Recent Campaign Activity */}
          <Card padding="p-0">
            <div className="flex items-center justify-between border-b border-[#E4E8F0] px-5 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  Recent Campaign Activity
                </h2>
                <p className="text-xs text-[#64748B]">Latest campaigns created or sent across your catalog.</p>
              </div>
              <Link
                href="/campaigns"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                View All Campaigns <ArrowRight className="h-3.5 w-3.5" />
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
                  <thead className="border-b border-[#E4E8F0] bg-[#FAFBFD] text-xs font-semibold text-[#64748B]">
                    <tr>
                      <th className="px-5 py-3">Campaign</th>
                      <th className="px-4 py-3">Target</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Accepted / Failed</th>
                      <th className="px-5 py-3 text-right">Time (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E8F0]">
                    {data.recentCampaigns.slice(0, 6).map((c) => (
                      <tr key={c.id} className="hover:bg-[#FAFBFD]">
                        <td className="px-5 py-3.5">
                          <Link
                            href={`/campaigns/${c.id}`}
                            className="font-semibold text-[#0F172A] hover:text-[#1D4ED8]"
                          >
                            {c.name}
                          </Link>
                          <p className="max-w-xs truncate text-xs text-[#64748B]">{c.title}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap gap-1">
                            {c.targets.slice(0, 2).map((t) => (
                              <span
                                key={t.game.id}
                                className="rounded-md bg-[#F1F5F9] px-2 py-0.5 text-xs text-[#334155]"
                              >
                                {t.game.name}
                              </span>
                            ))}
                            {c.targets.length > 2 && (
                              <span className="rounded-md bg-[#EFF6FF] px-2 py-0.5 text-xs font-medium text-[#1D4ED8]">
                                +{c.targets.length - 2} more
                              </span>
                            )}
                            {c.targets.length === 0 && (
                              <span className="text-xs text-[#64748B]">{humanStatusLabel(c.targetMode)}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={c.status} />
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                          <span className="font-semibold text-[#15803D]">
                            {formatNumber(c.fcmAcceptedCount)}
                          </span>
                          <span className="mx-1 text-[#94A3B8]">/</span>
                          <span className={c.failedCount > 0 ? 'font-semibold text-[#B91C1C]' : 'text-[#64748B]'}>
                            {formatNumber(c.failedCount)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs text-[#475569] tabular-nums">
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
      ) : null}
    </div>
  );
}

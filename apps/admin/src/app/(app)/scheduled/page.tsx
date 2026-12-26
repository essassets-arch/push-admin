'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Ban, CalendarClock, Edit3, Plus } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  CircleActionIcon,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  PaginationBar,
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
import { formatIstDateTime, formatNumber, formatUtcDateTime } from '@/lib/format';
import type { PaginationMeta, ScheduleListItem } from '@/lib/types';

export default function ScheduledPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const canWrite = hasPermission('schedules:write');

  const [items, setItems] = useState<ScheduleListItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [dateRange, setDateRange] = useState<DateRangeValue>(() => createDateRangeState('30d'));
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editItem, setEditItem] = useState<ScheduleListItem | null>(null);
  const [newDateIst, setNewDateIst] = useState('');
  const [newTimeIst, setNewTimeIst] = useState('18:00');
  const [cancelItem, setCancelItem] = useState<ScheduleListItem | null>(null);
  const [saving, setSaving] = useState(false);

  const loadSchedules = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = appendDateRangeParams(
        new URLSearchParams({ page: String(page), limit: '25' }),
        dateRange,
      );
      if (statusFilter) qs.set('status', statusFilter);
      const res = await apiFetch<{ items: ScheduleListItem[]; pagination: PaginationMeta }>(
        `/schedules?${qs.toString()}`,
      );
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load scheduled notifications.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, dateRange]);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem || !newDateIst || !newTimeIst) return;
    const isoUtc = new Date(`${newDateIst}T${newTimeIst}:00+05:30`).toISOString();
    setSaving(true);
    try {
      await apiFetch(`/schedules/${editItem.id}`, {
        method: 'PATCH',
        body: { scheduledForUtc: isoUtc, displayTimezone: 'Asia/Kolkata' },
      });
      setEditItem(null);
      pushToast({
        type: 'success',
        title: 'Schedule updated',
        message: `New send time: ${formatIstDateTime(isoUtc)}.`,
      });
      await loadSchedules();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Reschedule failed',
        message: err instanceof ApiError ? err.message : 'Choose a future date and time.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelItem) return;
    setSaving(true);
    try {
      await apiFetch(`/schedules/${cancelItem.id}/cancel`, { method: 'POST' });
      setCancelItem(null);
      pushToast({ type: 'success', title: 'Scheduled campaign cancelled' });
      await loadSchedules();
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        setCancelItem(null);
        await loadSchedules();
        pushToast({
          type: 'info',
          title: 'Schedule already executed',
          message: 'This scheduled campaign has already run. The list has been refreshed.',
        });
      } else {
        pushToast({
          type: 'error',
          title: 'Cancel failed',
          message: err instanceof ApiError ? err.message : 'Could not cancel schedule.',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Scheduled Notifications"
        subtitle="All times displayed in India Standard Time (Asia/Kolkata) and stored safely in UTC."
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Scheduled' }]}
        actions={
          hasPermission('campaigns:write') ? (
            <Link href="/send">
              <Button>
                <Plus className="h-4 w-4" /> Schedule New Campaign
              </Button>
            </Link>
          ) : undefined
        }
      />

      <DateRangeFilterBar
        value={dateRange}
        onChange={(next) => {
          setDateRange(next);
          setPage(1);
        }}
        allowFuture
        idPrefix="scheduled-date"
        className="mb-4"
        rightSlot={
          <span className="rounded-full border border-[#DCE0FE] bg-[#EEF0FF] px-3.5 py-1.5 font-mono text-xs font-medium text-[#4F46E5]">
            Display Timezone: Asia/Kolkata (IST)
          </span>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[#ECEEF5] bg-white p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          {(['', 'SCHEDULED', 'EXECUTED', 'CANCELLED'] as const).map((st) => (
            <button
              key={st || 'all'}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                statusFilter === st
                  ? 'bg-[#111318] text-white shadow-xs'
                  : 'text-[#5D657A] hover:bg-[#F4F5FA] hover:text-[#0E1117]'
              }`}
            >
              {st === '' ? 'All' : st === 'SCHEDULED' ? 'Upcoming' : st === 'EXECUTED' ? 'Sent' : 'Cancelled'}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadSchedules()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-5 w-5" />}
          title={`No scheduled campaigns (${formatDateRangeLabel(dateRange)})`}
          description="No scheduled notifications match this date range. Try another date range or schedule a new campaign."
          action={
            hasPermission('campaigns:write') ? (
              <Link href="/send">
                <Button size="sm">
                  <CalendarClock className="h-3.5 w-3.5" /> Schedule Campaign
                </Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Card padding="p-0" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                <tr>
                  <th className="px-6 py-3.5">Campaign</th>
                  <th className="px-4 py-3.5">Target Games</th>
                  <th className="px-4 py-3.5">Scheduled Send Time</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-6 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F9]">
                {items.map((item) => (
                  <tr key={item.id} className="group transition-colors hover:bg-[#F8F9FC]">
                    <td className="px-6 py-4">
                      <Link
                        href={`/campaigns/${item.campaign.id}`}
                        className="font-semibold text-[#0E1117] transition-colors hover:text-[#4F46E5]"
                      >
                        {item.campaign.name}
                      </Link>
                      <p className="mt-0.5 max-w-md truncate text-xs text-[#8E95A9] xl:max-w-lg">
                        {item.campaign.title} · Est. {formatNumber(item.campaign.estimatedTargetCount)}
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-1.5">
                        {item.campaign.targets.slice(0, 2).map((t) => (
                          <span
                            key={t.game.id}
                            className="rounded-full bg-[#F4F5FA] px-2.5 py-0.5 text-xs font-medium text-[#5D657A]"
                          >
                            {t.game.name}
                          </span>
                        ))}
                        {item.campaign.targets.length > 2 && (
                          <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-xs font-semibold text-[#4F46E5]">
                            +{item.campaign.targets.length - 2} more
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                        {formatIstDateTime(item.scheduledForUtc, item.displayTimezone)}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#8E95A9]">
                        {formatUtcDateTime(item.scheduledForUtc)} ({item.displayTimezone})
                      </p>
                    </td>
                    <td className="px-4 py-4">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="px-6 py-4 text-right">
                      {canWrite && item.status === 'SCHEDULED' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setEditItem(item);
                              const istDate = new Date(
                                new Date(item.scheduledForUtc).getTime() + 5.5 * 3600_000,
                              );
                              setNewDateIst(istDate.toISOString().slice(0, 10));
                              setNewTimeIst(istDate.toISOString().slice(11, 16));
                            }}
                          >
                            <Edit3 className="h-3.5 w-3.5" /> Reschedule
                          </Button>
                          <button
                            type="button"
                            onClick={() => setCancelItem(item)}
                            aria-label={`Cancel ${item.campaign.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#FAD6D6] bg-[#FEF2F2] text-[#DC2626] transition-colors hover:bg-[#FEE2E2] cursor-pointer"
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <Link
                          href={`/campaigns/${item.campaign.id}`}
                          aria-label={`Inspect ${item.campaign.name}`}
                          className="inline-flex"
                        >
                          <CircleActionIcon />
                        </Link>
                      )}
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

      <Modal
        open={Boolean(editItem)}
        onClose={() => setEditItem(null)}
        title="Reschedule Campaign"
        description={editItem?.campaign.name}
      >
        <form onSubmit={handleReschedule} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                New Date (IST)
              </label>
              <input
                type="date"
                required
                value={newDateIst}
                onChange={(e) => setNewDateIst(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-sm text-[#0E1117] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                New Time (IST)
              </label>
              <input
                type="time"
                required
                value={newTimeIst}
                onChange={(e) => setNewTimeIst(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-sm text-[#0E1117] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditItem(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Update Schedule
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelItem)}
        onClose={() => setCancelItem(null)}
        onConfirm={() => void handleCancel()}
        title="Cancel Scheduled Campaign?"
        description={`"${cancelItem?.campaign.name || ''}" will not be sent at its scheduled time.`}
        confirmLabel="Cancel Schedule"
        danger
        loading={saving}
      />
    </div>
  );
}

'use client';

import React, { useEffect, useState } from 'react';
import { Button } from './Primitives';

export type DateRangePreset = 'today' | 'yesterday' | '7d' | '30d' | '90d' | 'all' | 'custom';

export interface DateRangeValue {
  preset: DateRangePreset;
  from: string; // YYYY-MM-DD (Asia/Kolkata)
  to: string; // YYYY-MM-DD (Asia/Kolkata)
}

export const DATE_RANGE_PRESETS: ReadonlyArray<{ key: DateRangePreset; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'custom', label: 'Custom Range' },
] as const;

export const EXTENDED_DATE_RANGE_PRESETS: ReadonlyArray<{ key: DateRangePreset; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: '90d', label: 'Last 90 Days' },
  { key: 'all', label: 'All Time' },
  { key: 'custom', label: 'Custom Range' },
] as const;

export function getIstDateString(offsetDays = 0): string {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000 + offsetDays * 86_400_000;
  return new Date(istMs).toISOString().slice(0, 10);
}

export function shiftIstDateString(dateStr: string, deltaDays: number): string {
  const base = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) return getIstDateString(deltaDays);
  return new Date(base.getTime() + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

export function createDateRangeState(
  defaultPreset: DateRangePreset = '30d',
): DateRangeValue {
  return {
    preset: defaultPreset,
    from: getIstDateString(-6),
    to: getIstDateString(0),
  };
}

/**
 * Appends exact IST date-range query params (`preset`, and `from`/`to` in YYYY-MM-DD when `custom`)
 * onto a URLSearchParams object.
 */
export function appendDateRangeParams(
  qs: URLSearchParams,
  range: DateRangeValue,
): URLSearchParams {
  qs.set('preset', range.preset);
  if (range.preset === 'custom' && range.from && range.to) {
    qs.set('from', range.from);
    qs.set('to', range.to);
  }
  return qs;
}

export function formatDateRangeLabel(range: DateRangeValue): string {
  switch (range.preset) {
    case 'today':
      return 'Today';
    case 'yesterday':
      return 'Yesterday';
    case '7d':
      return 'Last 7 Days';
    case '30d':
      return 'Last 30 Days';
    case '90d':
      return 'Last 90 Days';
    case 'all':
      return 'All Time';
    case 'custom':
      return range.from && range.to
        ? range.from === range.to
          ? range.from
          : `${range.from} to ${range.to}`
        : 'Custom Range';
  }
}

export function DateRangeFilterBar({
  value,
  onChange,
  defaultCustomEndDate,
  allowFuture = false,
  extendedPresets = false,
  idPrefix = 'date-range',
  rightSlot,
  className = 'mb-5',
}: {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  defaultCustomEndDate?: string | null;
  allowFuture?: boolean;
  extendedPresets?: boolean;
  idPrefix?: string;
  rightSlot?: React.ReactNode;
  className?: string;
}) {
  const presetsList = extendedPresets ? EXTENDED_DATE_RANGE_PRESETS : DATE_RANGE_PRESETS;
  const [draftFrom, setDraftFrom] = useState(value.from);
  const [draftTo, setDraftTo] = useState(value.to);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraftFrom(value.from);
    setDraftTo(value.to);
    setError(null);
  }, [value.from, value.to, value.preset]);

  const maxDate = allowFuture ? undefined : getIstDateString(0);

  const handlePresetClick = (nextPreset: DateRangePreset) => {
    setError(null);
    if (nextPreset === 'custom') {
      const anchor = defaultCustomEndDate || getIstDateString(0);
      const nextFrom = shiftIstDateString(anchor, -6);
      const nextTo = anchor;
      setDraftFrom(nextFrom);
      setDraftTo(nextTo);
      onChange({ preset: 'custom', from: nextFrom, to: nextTo });
      return;
    }
    onChange({ ...value, preset: nextPreset });
  };

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftFrom || !draftTo) {
      setError('Choose both a start date and an end date.');
      return;
    }
    if (draftFrom > draftTo) {
      setError('Start date must be on or before end date.');
      return;
    }
    const diffDays =
      (new Date(`${draftTo}T00:00:00Z`).getTime() -
        new Date(`${draftFrom}T00:00:00Z`).getTime()) /
      86_400_000;
    if (diffDays > 366) {
      setError('Custom range cannot exceed 366 days.');
      return;
    }
    setError(null);
    onChange({ preset: 'custom', from: draftFrom, to: draftTo });
  };

  return (
    <div className={`${className} flex flex-wrap items-center justify-between gap-3`}>
      <div className="flex flex-wrap items-center gap-2.5">
        <div
          role="group"
          aria-label="Date range filter"
          className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-[#ECEEF5] bg-white p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)] sm:rounded-full"
        >
          {presetsList.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => handlePresetClick(p.key)}
              aria-pressed={value.preset === p.key}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                value.preset === p.key
                  ? 'bg-[#111318] text-white shadow-xs'
                  : 'text-[#5D657A] hover:bg-[#F4F5FA] hover:text-[#0E1117]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {value.preset === 'custom' && (
          <div className="flex flex-col gap-1">
            <form
              onSubmit={handleApplyCustom}
              className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#ECEEF5] bg-white px-3 py-1 shadow-2xs sm:rounded-full"
            >
              <input
                id={`${idPrefix}-from`}
                name={`${idPrefix}From`}
                type="date"
                aria-label="Start date"
                value={draftFrom}
                max={maxDate}
                onChange={(e) => {
                  setDraftFrom(e.target.value);
                  setError(null);
                }}
                className="h-8 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3 text-xs text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
              />
              <span className="text-xs text-[#8E95A9]">to</span>
              <input
                id={`${idPrefix}-to`}
                name={`${idPrefix}To`}
                type="date"
                aria-label="End date"
                value={draftTo}
                max={maxDate}
                onChange={(e) => {
                  setDraftTo(e.target.value);
                  setError(null);
                }}
                className="h-8 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3 text-xs text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
              />
              <Button size="sm" type="submit">
                Apply
              </Button>
            </form>
            {error && <p className="px-2 text-[11px] font-medium text-[#DC2626]">{error}</p>}
          </div>
        )}
      </div>

      {rightSlot && <div className="flex flex-wrap items-center gap-2">{rightSlot}</div>}
    </div>
  );
}

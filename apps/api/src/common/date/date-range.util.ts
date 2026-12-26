import { BadRequestException } from '@nestjs/common';

export interface OptionalDateRangeQuery {
  preset?: string;
  from?: string;
  to?: string;
}

export interface ResolvedIstDateRange {
  preset: string;
  from: Date;
  to: Date;
  fromDate: string;
  toDate: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function toIstCalendarDate(d: Date): string {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Single-source IST (Asia/Kolkata, UTC+05:30) date-range resolver for all admin list & analytics endpoints.
 * Returns `null` when no date filter is supplied (or `preset=all`), preserving full backward compatibility.
 */
export function resolveOptionalIstDateRange(
  query: OptionalDateRangeQuery,
  options?: { includeFullEndDay?: boolean },
): ResolvedIstDateRange | null {
  const rawPreset = query.preset?.trim().toLowerCase();
  const rawFrom = query.from?.trim();
  const rawTo = query.to?.trim();

  if (!rawPreset && !rawFrom && !rawTo) {
    return null;
  }
  if (rawPreset === 'all') {
    return null;
  }

  const now = new Date();
  const istNowMs = now.getTime() + IST_OFFSET_MS;
  const istDate = new Date(istNowMs);
  const startOfIstTodayUtc = new Date(
    Date.UTC(istDate.getUTCFullYear(), istDate.getUTCMonth(), istDate.getUTCDate()) -
      IST_OFFSET_MS,
  );
  const endOfIstTodayUtc = new Date(startOfIstTodayUtc.getTime() + 86_400_000 - 1);
  const endNow = options?.includeFullEndDay ? endOfIstTodayUtc : now;

  if (rawPreset === 'today') {
    return {
      preset: 'today',
      from: startOfIstTodayUtc,
      to: endNow,
      fromDate: toIstCalendarDate(startOfIstTodayUtc),
      toDate: toIstCalendarDate(endNow),
    };
  }

  if (rawPreset === 'yesterday') {
    const start = new Date(startOfIstTodayUtc.getTime() - 86_400_000);
    const end = new Date(startOfIstTodayUtc.getTime() - 1);
    return {
      preset: 'yesterday',
      from: start,
      to: end,
      fromDate: toIstCalendarDate(start),
      toDate: toIstCalendarDate(end),
    };
  }

  if (rawPreset === '7d') {
    const start = new Date(startOfIstTodayUtc.getTime() - 6 * 86_400_000);
    return {
      preset: '7d',
      from: start,
      to: endNow,
      fromDate: toIstCalendarDate(start),
      toDate: toIstCalendarDate(endNow),
    };
  }

  if (rawPreset === '30d') {
    const start = new Date(startOfIstTodayUtc.getTime() - 29 * 86_400_000);
    return {
      preset: '30d',
      from: start,
      to: endNow,
      fromDate: toIstCalendarDate(start),
      toDate: toIstCalendarDate(endNow),
    };
  }

  if (rawPreset === '90d') {
    const start = new Date(startOfIstTodayUtc.getTime() - 89 * 86_400_000);
    return {
      preset: '90d',
      from: start,
      to: endNow,
      fromDate: toIstCalendarDate(start),
      toDate: toIstCalendarDate(endNow),
    };
  }

  if (rawPreset === 'custom' || rawFrom || rawTo) {
    if (!rawFrom || !rawTo) {
      throw new BadRequestException({
        code: 'CUSTOM_DATE_REQUIRED',
        message: 'Custom date range requires both from and to dates.',
      });
    }
    const from = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom)
      ? new Date(`${rawFrom}T00:00:00.000+05:30`)
      : new Date(rawFrom);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(rawTo)
      ? new Date(`${rawTo}T23:59:59.999+05:30`)
      : new Date(rawTo);

    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: 'Invalid from/to date range. Start date must be on or before end date.',
      });
    }
    if (to.getTime() - from.getTime() > 366 * 86_400_000) {
      throw new BadRequestException({
        code: 'DATE_RANGE_TOO_WIDE',
        message: 'Custom date range cannot exceed 366 days.',
      });
    }
    return {
      preset: 'custom',
      from,
      to,
      fromDate: toIstCalendarDate(from),
      toDate: toIstCalendarDate(to),
    };
  }

  throw new BadRequestException({
    code: 'INVALID_DATE_PRESET',
    message: `Unsupported date preset '${rawPreset}'. Use today, yesterday, 7d, 30d, custom, or all.`,
  });
}

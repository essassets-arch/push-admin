export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '0';
  return new Intl.NumberFormat('en-IN').format(n);
}

export function formatPercent(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${n.toFixed(1)}%`;
}

export function formatIstDateTime(iso: string | null | undefined, tz = 'Asia/Kolkata'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatUtcDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function humanRoleLabel(role: string): string {
  switch (role) {
    case 'SUPER_ADMIN':
      return 'Super Admin';
    case 'ADMIN':
      return 'Admin';
    case 'CAMPAIGN_MANAGER':
      return 'Campaign Manager';
    case 'VIEWER':
      return 'Viewer';
    default:
      return role;
  }
}

export function humanStatusLabel(status: string): string {
  const map: Record<string, string> = {
    ACTIVE: 'Active',
    PAUSED: 'Paused',
    DRAFT: 'Draft',
    ARCHIVED: 'Archived',
    DISABLED: 'Disabled',
    LOCKED: 'Locked',
    REVOKED: 'Revoked',
    VALID: 'Valid',
    STALE: 'Stale',
    INVALID: 'Invalid',
    UNREGISTERED: 'Unregistered',
    GRANTED: 'Granted',
    PROVISIONAL: 'Provisional',
    DENIED: 'Denied',
    NOT_DETERMINED: 'Not Asked',
    UNKNOWN: 'Unknown',
    GOOGLE_PLAY_API: 'Google Play',
    APP_STORE_CONNECT_API: 'App Store Connect',
    MANUAL_IMPORT: 'Manual Import',
    notification_opened: 'Opened',
    notification_action_clicked: 'Action Clicked',
    SCHEDULED: 'Scheduled',
    ENQUEUED: 'Queued',
    EXECUTED: 'Sent',
    QUEUED: 'Queued',
    PROCESSING: 'Sending',
    COMPLETED: 'Completed',
    PARTIALLY_FAILED: 'Partially Failed',
    FAILED: 'Failed',
    CANCELLED: 'Cancelled',
    SUBMITTED: 'Submitted',
    FCM_ACCEPTED: 'Accepted by Firebase',
    FAILED_TRANSIENT: 'Retryable Error',
    FAILED_PERMANENT: 'Permanent Error',
    ALL_GAMES: 'All Eligible Games',
    SINGLE_GAME: 'Single Game',
    SELECTED_GAMES: 'Selected Games',
    SPECIFIC_DEVICES: 'Specific Users',
    TOPIC: 'Topic Subscribers',
    SEGMENT: 'Audience Segment',
    TEXT: 'Normal Text',
    IMAGE: 'Image Notification',
    IMAGE_URL: 'Image + Clickable URL',
  };
  return map[status] || status.replace(/_/g, ' ');
}

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export function statusBadgeTone(status: string): BadgeTone {
  switch (status) {
    case 'ACTIVE':
    case 'COMPLETED':
    case 'VALID':
    case 'GRANTED':
    case 'FCM_ACCEPTED':
    case 'EXECUTED':
      return 'success';
    case 'SCHEDULED':
    case 'PARTIALLY_FAILED':
    case 'STALE':
    case 'DRAFT':
    case 'PAUSED':
    case 'NOT_DETERMINED':
    case 'FAILED_TRANSIENT':
    case 'ROTATING':
      return 'warning';
    case 'FAILED':
    case 'FAILED_PERMANENT':
    case 'REVOKED':
    case 'INVALID':
    case 'UNREGISTERED':
    case 'DENIED':
    case 'LOCKED':
    case 'DISABLED':
      return 'danger';
    case 'QUEUED':
    case 'ENQUEUED':
    case 'PROCESSING':
    case 'SUBMITTED':
    case 'IMAGE':
    case 'IMAGE_URL':
    case 'PROVISIONAL':
      return 'info';
    default:
      return 'neutral';
  }
}

export function languageLabel(code: string): string {
  switch (code.toLowerCase()) {
    case 'en':
      return 'English';
    case 'hi':
      return 'Hindi';
    case 'gu':
      return 'Gujarati';
    default:
      return code.toUpperCase();
  }
}

export interface HumanFailureReason {
  title: string;
  description: string;
  badgeLabel: string;
  badgeStatus: string;
  isAutoCleaned: boolean;
}

export function humanFailureReason(
  errorCode: string | null | undefined,
  status: string,
): HumanFailureReason {
  const code = (errorCode || '').toLowerCase();

  if (
    code.includes('installation-id-not-registered') ||
    code.includes('registration-token-not-registered') ||
    code.includes('not-registered') ||
    code.includes('unregistered') ||
    code.includes('not-found')
  ) {
    return {
      title: 'App Uninstalled or Subscription Expired',
      description: 'Device no longer accepts push alerts. Auto-cleaned so future sends skip it.',
      badgeLabel: 'Auto-Cleaned',
      badgeStatus: 'PAUSED',
      isAutoCleaned: true,
    };
  }

  if (code.includes('invalid-registration-token') || code.includes('invalid-fid')) {
    return {
      title: 'Invalid Device Subscription',
      description: 'Push subscription was rejected as invalid and excluded from future sends.',
      badgeLabel: 'Auto-Cleaned',
      badgeStatus: 'PAUSED',
      isAutoCleaned: true,
    };
  }

  if (
    code.includes('mismatched-credential') ||
    code.includes('sender-id-mismatch') ||
    code.includes('third-party-auth-error') ||
    code.includes('invalid-package-name')
  ) {
    return {
      title: 'App Configuration Mismatch',
      description: 'Verify this app’s push setup and credentials in Games.',
      badgeLabel: 'Action Needed',
      badgeStatus: 'FAILED_PERMANENT',
      isAutoCleaned: false,
    };
  }

  if (code.includes('payload-size-limit-exceeded') || code.includes('invalid-argument')) {
    return {
      title: 'Notification Content Rejected',
      description: 'Message payload exceeded size limits or contained an unsupported field.',
      badgeLabel: 'Content Issue',
      badgeStatus: 'FAILED_PERMANENT',
      isAutoCleaned: false,
    };
  }

  if (
    status === 'FAILED_TRANSIENT' ||
    code.includes('unavailable') ||
    code.includes('internal-error') ||
    code.includes('quota-exceeded') ||
    code.includes('timeout')
  ) {
    return {
      title: 'Temporary Service Delay',
      description: 'Push service was temporarily busy. Eligible for safe retry.',
      badgeLabel: 'Retryable',
      badgeStatus: 'FAILED_TRANSIENT',
      isAutoCleaned: false,
    };
  }

  return {
    title: 'Delivery Rejected',
    description: 'The push service could not accept this message for delivery.',
    badgeLabel: humanStatusLabel(status),
    badgeStatus: status,
    isAutoCleaned: false,
  };
}

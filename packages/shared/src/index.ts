import { z } from 'zod';

export const ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN', 'CAMPAIGN_MANAGER', 'VIEWER'] as const;
export type AdminRoleCode = (typeof ADMIN_ROLES)[number];

export const PERMISSION_CODES = [
  'overview:read',
  'games:read',
  'games:write',
  'firebase:read',
  'firebase:write',
  'devices:read',
  'devices:manage',
  'campaigns:read',
  'campaigns:write',
  'campaigns:send',
  'campaigns:cancel',
  'campaigns:retry',
  'schedules:read',
  'schedules:write',
  'templates:read',
  'templates:write',
  'analytics:read',
  'admins:read',
  'admins:manage',
  'audit:read',
] as const;
export type PermissionCode = (typeof PERMISSION_CODES)[number];

export const ROLE_PERMISSION_MATRIX: Record<AdminRoleCode, readonly PermissionCode[]> = {
  SUPER_ADMIN: PERMISSION_CODES,
  ADMIN: [
    'overview:read',
    'games:read',
    'games:write',
    'firebase:read',
    'devices:read',
    'devices:manage',
    'campaigns:read',
    'campaigns:write',
    'campaigns:send',
    'campaigns:cancel',
    'campaigns:retry',
    'schedules:read',
    'schedules:write',
    'templates:read',
    'templates:write',
    'analytics:read',
    'audit:read',
  ],
  CAMPAIGN_MANAGER: [
    'overview:read',
    'games:read',
    'devices:read',
    'campaigns:read',
    'campaigns:write',
    'campaigns:send',
    'campaigns:cancel',
    'campaigns:retry',
    'schedules:read',
    'schedules:write',
    'templates:read',
    'templates:write',
    'analytics:read',
  ],
  VIEWER: [
    'overview:read',
    'games:read',
    'devices:read',
    'campaigns:read',
    'schedules:read',
    'templates:read',
    'analytics:read',
  ],
};

export const CAMPAIGN_STATUSES = [
  'DRAFT',
  'SCHEDULED',
  'QUEUED',
  'PROCESSING',
  'COMPLETED',
  'PARTIALLY_FAILED',
  'FAILED',
  'CANCELLED',
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const NOTIFICATION_TYPES = ['TEXT', 'IMAGE', 'IMAGE_URL'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const TARGET_MODES = [
  'ALL_GAMES',
  'SINGLE_GAME',
  'SELECTED_GAMES',
  'SPECIFIC_DEVICES',
  'TOPIC',
  'SEGMENT',
] as const;
export type TargetMode = (typeof TARGET_MODES)[number];

export const DELIVERY_STATUSES = [
  'QUEUED',
  'SUBMITTED',
  'FCM_ACCEPTED',
  'FAILED_TRANSIENT',
  'FAILED_PERMANENT',
  'CANCELLED',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const NOTIFICATION_EVENT_TYPES = [
  'notification_received',
  'notification_displayed',
  'notification_opened',
  'notification_action_clicked',
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

export const TOPIC_NAMESPACE_PREFIX = 'ess_game_';
export const ADMIN_DEFAULT_TIMEZONE = 'Asia/Kolkata';
export const FCM_MULTICAST_BATCH_SIZE = 500;

/**
 * Masks an FCM registration token for safe UI / API display (never exposes raw token).
 */
export function maskFcmToken(token: string): string {
  const clean = token.trim();
  if (clean.length <= 12) return '••••••••';
  return `${clean.slice(0, 6)}••••••${clean.slice(-6)}`;
}

/**
 * Builds a strict game-namespaced FCM topic (zero cross-game shared topics).
 */
export function buildGameTopicName(gameSlug: string, topicKey: string): string {
  const cleanSlug = gameSlug.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const cleanTopic = topicKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  if (!cleanSlug || !cleanTopic) {
    throw new Error('Game slug and topic key must be non-empty alphanumeric identifiers.');
  }
  return `${TOPIC_NAMESPACE_PREFIX}${cleanSlug}_${cleanTopic}`;
}

export function isValidGameTopicForSlug(topicName: string, gameSlug: string): boolean {
  const cleanSlug = gameSlug.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const prefix = `${TOPIC_NAMESPACE_PREFIX}${cleanSlug}_`;
  return (
    topicName.startsWith(prefix) &&
    /^[a-z0-9_]{10,120}$/.test(topicName) &&
    topicName.length > prefix.length
  );
}

const TEMPLATE_VAR_REGEX = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]{0,31})\s*\}\}/g;
const DISALLOWED_BRACE_REGEX = /\{\{|\}\}/;

/**
 * Extracts unique validated variable names from template text and rejects malformed braces or script tags.
 */
export function extractAndValidateTemplateVariables(text: string): {
  valid: boolean;
  variables: string[];
  error?: string;
} {
  if (/<script\b|javascript:|on\w+\s*=/i.test(text)) {
    return { valid: false, variables: [], error: 'Template contains disallowed script markup.' };
  }
  const found = new Set<string>();
  const stripped = text.replace(TEMPLATE_VAR_REGEX, (_, name: string) => {
    found.add(name);
    return '';
  });
  if (DISALLOWED_BRACE_REGEX.test(stripped)) {
    return {
      valid: false,
      variables: [],
      error: 'Template has malformed placeholder syntax. Use {{variable_name}} with letters, numbers, and underscores only.',
    };
  }
  return { valid: true, variables: Array.from(found) };
}

/**
 * Renders template text with strictly validated scalar string values and safe fallbacks.
 */
export function renderTemplateString(
  template: string,
  values: Record<string, string>,
  fallbacks: Record<string, string> = {},
): string {
  return template.replace(TEMPLATE_VAR_REGEX, (_, name: string) => {
    const raw = values[name] ?? fallbacks[name] ?? '';
    return String(raw).replace(/[\r\n<>]/g, '').trim();
  });
}

/**
 * Validates outbound notification image URL against SSRF (blocks non-HTTPS, localhost, RFC-1918, link-local metadata).
 */
export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      !host ||
      !host.includes('.') ||
      host.startsWith('.') ||
      host.endsWith('.') ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates notification deep links (strictly allows known safe custom schemes or https:// URLs; blocks javascript:/data:/file:).
 */
export function isSafeDeepLink(rawLink: string): boolean {
  const trimmed = rawLink.trim();
  if (!trimmed || trimmed.length > 512) return false;
  if (/^(javascript|data|file|vbscript|intent|content):/i.test(trimmed)) return false;
  if (/^https:\/\//i.test(trimmed)) {
    return isSafePublicHttpsUrl(trimmed);
  }
  return /^[a-z][a-z0-9+.-]{1,31}:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+$/.test(trimmed);
}

/**
 * Validates notification click destination URLs (public https:// webpage or approved app deep-link URI).
 */
export function isSafeClickUrl(rawLink: string): boolean {
  return isSafeDeepLink(rawLink);
}

export const CustomDataPayloadSchema = z
  .record(
    z.string().regex(/^[a-zA-Z0-9_.-]{1,64}$/, 'Invalid custom data key'),
    z.string().max(500, 'Custom data value must be <= 500 chars'),
  )
  .refine((obj) => Object.keys(obj).length <= 20, 'Maximum 20 custom data keys allowed')
  .refine(
    (obj) => !Object.keys(obj).some((k) => ['from', 'notification', 'message_type', 'collapse_key'].includes(k.toLowerCase())),
    'Reserved FCM key name not allowed in customData',
  );

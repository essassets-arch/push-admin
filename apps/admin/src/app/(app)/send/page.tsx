'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  FlaskConical,
  Globe2,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  MessageSquareText,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  isSafeClickUrl,
  isSafePublicHttpsUrl,
} from '@ess-push/shared';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  Modal,
  PageHeader,
  StatusBadge,
  useToast,
} from '@/components/ui/Primitives';
import {
  appendDateRangeParams,
  createDateRangeState,
  DateRangeFilterBar,
  formatDateRangeLabel,
  type DateRangeValue,
} from '@/components/ui/DateRangeFilterBar';
import { ApiError, apiFetch, apiUploadNotificationImage } from '@/lib/api-client';
import { optimizeNotificationImageForMobile } from '@/lib/image-optimize';
import {
  formatIstDateTime,
  formatNumber,
  formatPercent,
  formatUtcDateTime,
  humanStatusLabel,
  languageLabel,
} from '@/lib/format';
import type {
  CampaignDetailResponse,
  GameListItem,
  InstallationItem,
  NotificationHistoryItem,
  NotificationHistoryResponse,
  NotificationType,
  TargetEstimateResponse,
  TemplateItem,
} from '@/lib/types';

type AudienceMode = 'SINGLE_GAME' | 'SELECTED_GAMES' | 'ALL_GAMES';
type DevicePlatformFilter = '' | 'ANDROID' | 'IOS';

interface KvPair {
  key: string;
  value: string;
}

const APP_BADGE_TONES = [
  'bg-[#EEF0FF] text-[#4F46E5]',
  'bg-[#EDFBF3] text-[#15803D]',
  'bg-[#FFF8EB] text-[#B45309]',
  'bg-[#F0F9FF] text-[#0369A1]',
  'bg-[#FDF2F8] text-[#BE185D]',
  'bg-[#F4F5FA] text-[#374151]',
] as const;

function appInitials(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'AP';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function appBadgeTone(slug: string): string {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return APP_BADGE_TONES[hash % APP_BADGE_TONES.length];
}

const NOTIFICATION_TYPE_OPTIONS: Array<{
  key: NotificationType;
  label: string;
  shortLabel: string;
  description: string;
  icon: 'text' | 'image' | 'image_url';
}> = [
  {
    key: 'TEXT',
    label: 'Normal Text',
    shortLabel: 'Text',
    description: 'Title, message & app icon. Opens the game when tapped.',
    icon: 'text',
  },
  {
    key: 'IMAGE',
    label: 'Image Notification',
    shortLabel: 'Image',
    description: 'Large promotional banner image displayed in the expanded notification.',
    icon: 'image',
  },
  {
    key: 'IMAGE_URL',
    label: 'Image + Clickable URL',
    shortLabel: 'Image + URL',
    description: 'Large promotional image plus a webpage or in-game screen tap redirect.',
    icon: 'image_url',
  },
];

function inferTemplateNotificationType(tpl: TemplateItem): NotificationType {
  if (tpl.notificationType) return tpl.notificationType;
  const hasImg = Boolean(tpl.imageUrl?.trim());
  const hasClick = Boolean((tpl.clickUrl || tpl.deepLink)?.trim());
  if (hasImg && hasClick) return 'IMAGE_URL';
  if (hasImg) return 'IMAGE';
  return 'TEXT';
}

const PLACEHOLDER_TOKEN_RE = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]{0,31})\s*\}\}/g;

function extractPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER_TOKEN_RE)) {
    if (match[1]) found.add(match[1]);
  }
  return Array.from(found);
}

function humanPlaceholderLabel(varName: string): string {
  return varName
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function getSuggestedPlaceholderValue(varName: string, lang: string): string {
  const key = varName.trim().toLowerCase();
  const normalizedLang = (lang || 'en').trim().toLowerCase();
  if (key === 'player_name' || key === 'user_name' || key === 'name') {
    if (normalizedLang === 'hi') return 'चैंपियन';
    if (normalizedLang === 'gu') return 'ચેમ્પિયન';
    return 'Champion';
  }
  if (key === 'reward_coins' || key === 'coins' || key === 'bonus_coins' || key === 'bonus_amount') {
    return '500';
  }
  if (key === 'tournament_name' || key === 'event_name') {
    if (normalizedLang === 'hi') return 'वीकेंड क्लैश';
    if (normalizedLang === 'gu') return 'વીકેન્ડ ક્લેશ';
    return 'Weekend Clash';
  }
  if (key === 'end_time' || key === 'deadline') {
    if (normalizedLang === 'hi') return 'रात 11:59 बजे';
    if (normalizedLang === 'gu') return 'રાત્રે 11:59 વાગ્યે';
    return '11:59 PM IST';
  }
  if (key === 'discount' || key === 'offer') {
    return '50% OFF';
  }
  return '';
}

function buildDefaultTemplateVars(vars: string[], lang: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of vars) {
    const suggested = getSuggestedPlaceholderValue(v, lang);
    if (suggested) out[v] = suggested;
  }
  return out;
}

function renderTemplateKeepingUnfilled(
  templateStr: string,
  values: Record<string, string>,
): string {
  return templateStr.replace(PLACEHOLDER_TOKEN_RE, (fullMatch, name: string) => {
    const clean = String(values[name] ?? '').replace(/[\r\n<>]/g, '').trim();
    return clean || fullMatch;
  });
}

const INPUT_CLS =
  'h-10 w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]';

const INPUT_SM_CLS =
  'h-9 w-full rounded-xl border border-[#E2E5F0] bg-white px-3 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:border-[#8B92F6] focus:ring-2 focus:ring-[#EEF0FF]';

function SendComposerContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();

  const preselectedGameId = searchParams.get('gameId');
  const preselectedTemplateId = searchParams.get('templateId');
  const duplicateFromId = searchParams.get('duplicateFrom');

  // Catalog data (loaded dynamically from PostgreSQL)
  const [games, setGames] = useState<GameListItem[]>([]);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [recentHistory, setRecentHistory] = useState<NotificationHistoryItem[]>([]);
  const [recentHistoryTotal, setRecentHistoryTotal] = useState(0);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);

  // Audience & Application Selection state (defaults to Single Application)
  const [audienceMode, setAudienceMode] = useState<AudienceMode>('SINGLE_GAME');
  const [selectedGameIds, setSelectedGameIds] = useState<string[]>([]);
  const [appSearch, setAppSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState<DevicePlatformFilter>('');
  const [showOptionalFilters, setShowOptionalFilters] = useState(false);
  const [filterCountry, setFilterCountry] = useState('');
  const [filterAppVersion, setFilterAppVersion] = useState('');
  const [filterActiveDays, setFilterActiveDays] = useState('');
  const [filterPermission, setFilterPermission] = useState('');
  const [estimateTick, setEstimateTick] = useState(0);

  // Live backend-calculated audience estimate
  const [estimate, setEstimate] = useState<TargetEstimateResponse | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);

  // Template selector
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateVars, setTemplateVars] = useState<Record<string, string>>({});
  const [inlinePlaceholderBase, setInlinePlaceholderBase] = useState<{
    title: string;
    body: string;
  } | null>(null);
  const [inlinePlaceholderVars, setInlinePlaceholderVars] = useState<Record<string, string>>({});
  const [pinnedInlineVars, setPinnedInlineVars] = useState<string[]>([]);

  // Notification content
  const [notificationType, setNotificationType] = useState<NotificationType>('TEXT');
  const [campaignName, setCampaignName] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [debouncedPreviewImageUrl, setDebouncedPreviewImageUrl] = useState('');
  const [imagePreviewStatus, setImagePreviewStatus] = useState<'idle' | 'loaded' | 'error'>('idle');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [dragActiveImage, setDragActiveImage] = useState(false);
  const [uploadedImageMeta, setUploadedImageMeta] = useState<{
    name: string;
    originalBytes: number;
    sizeBytes: number;
    width: number;
    height: number;
    wasOptimized: boolean;
  } | null>(null);
  const imageFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [category, setCategory] = useState('general');
  const [clickUrl, setClickUrl] = useState('');
  const [language, setLanguage] = useState('en');
  const [priority, setPriority] = useState<'HIGH' | 'NORMAL'>('HIGH');
  const [customDataPairs, setCustomDataPairs] = useState<KvPair[]>([]);

  // Delivery timing
  const [deliveryTiming, setDeliveryTiming] = useState<'now' | 'schedule'>('now');
  const [scheduleDateIst, setScheduleDateIst] = useState('');
  const [scheduleTimeIst, setScheduleTimeIst] = useState('18:00');

  // Action states & confirmation modals
  const [submitting, setSubmitting] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'send' | 'schedule'>('send');
  const [globalConfirmChecked, setGlobalConfirmChecked] = useState(false);

  // Test push modal
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testDevices, setTestDevices] = useState<InstallationItem[]>([]);
  const [loadingTestDevices, setLoadingTestDevices] = useState(false);
  const [selectedTestDeviceId, setSelectedTestDeviceId] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  // Recent history date range filter
  const [historyDateRange, setHistoryDateRange] = useState<DateRangeValue>(() =>
    createDateRangeState('30d'),
  );
  const [loadingRecentHistory, setLoadingRecentHistory] = useState(false);

  const loadRecentHistory = useCallback(() => {
    setLoadingRecentHistory(true);
    const qs = appendDateRangeParams(
      new URLSearchParams({ page: '1', limit: '8' }),
      historyDateRange,
    );
    apiFetch<NotificationHistoryResponse>(`/analytics/history?${qs.toString()}`)
      .then((res) => {
        setRecentHistory(res.items || []);
        setRecentHistoryTotal(res.pagination?.total ?? 0);
      })
      .catch(() => undefined)
      .finally(() => setLoadingRecentHistory(false));
  }, [historyDateRange]);

  useEffect(() => {
    loadRecentHistory();
  }, [loadRecentHistory]);

  const applyDuplicateCampaign = useCallback(
    async (campaignId: string, availableGames?: GameListItem[]) => {
      try {
        const src = await apiFetch<CampaignDetailResponse>(`/campaigns/${campaignId}`);
        const nextType: NotificationType =
          src.notificationType ||
          (src.imageUrl && (src.clickUrl || src.deepLink)
            ? 'IMAGE_URL'
            : src.imageUrl
              ? 'IMAGE'
              : 'TEXT');
        setNotificationType(nextType);
        setCampaignName(`${src.name} (Copy)`);
        setTitle(src.title || '');
        setBody(src.body || '');
        setImageUrl(src.imageUrl || '');
        setClickUrl(src.clickUrl || src.deepLink || '');
        setCategory(src.category || 'general');
        setLanguage(src.language || 'en');
        setPriority(src.priority === 'NORMAL' ? 'NORMAL' : 'HIGH');
        if (src.customDataJson && typeof src.customDataJson === 'object') {
          setCustomDataPairs(
            Object.entries(src.customDataJson).map(([k, v]) => ({ key: k, value: String(v) })),
          );
        }
        const eligibleSet = new Set(
          (availableGames || games).filter((g) => g.targetingEnabled).map((g) => g.id),
        );
        const srcGameIds = src.targets
          .map((t) => t.game.id)
          .filter((id) => eligibleSet.size === 0 || eligibleSet.has(id));
        if (src.targetMode === 'ALL_GAMES') {
          setAudienceMode('ALL_GAMES');
          setSelectedGameIds([]);
        } else if (srcGameIds.length > 1) {
          setAudienceMode('SELECTED_GAMES');
          setSelectedGameIds(srcGameIds);
        } else if (srcGameIds.length === 1) {
          setAudienceMode('SINGLE_GAME');
          setSelectedGameIds(srcGameIds);
        }
        pushToast({
          type: 'info',
          title: 'Campaign duplicated',
          message: `Loaded content and audience from "${src.name}". Review before sending.`,
        });
      } catch {
        pushToast({
          type: 'error',
          title: 'Could not duplicate campaign',
          message: 'Unable to load the selected campaign.',
        });
      }
    },
    [games, pushToast],
  );

  const loadCatalog = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshingCatalog(true);
      } else {
        setLoadingCatalog(true);
      }
      try {
        const [gRes, tRes] = await Promise.all([
          apiFetch<{ items: GameListItem[] }>('/games?limit=100'),
          apiFetch<{ items: TemplateItem[] }>('/templates?limit=100'),
        ]);
        setGames(gRes.items);
        setTemplates(tRes.items);

        if (!isRefresh) {
          const eligible = gRes.items.filter((g) => g.targetingEnabled);
          if (duplicateFromId) {
            void applyDuplicateCampaign(duplicateFromId, gRes.items);
          } else if (preselectedGameId && eligible.some((g) => g.id === preselectedGameId)) {
            setAudienceMode('SINGLE_GAME');
            setSelectedGameIds([preselectedGameId]);
          }
          if (preselectedTemplateId) {
            const tpl = tRes.items.find((t) => t.id === preselectedTemplateId);
            if (tpl) {
              const initialVars = buildDefaultTemplateVars(tpl.variablesSchemaJson, tpl.language);
              setSelectedTemplateId(tpl.id);
              setTemplateVars(initialVars);
              setInlinePlaceholderBase(null);
              setInlinePlaceholderVars({});
              setPinnedInlineVars([]);
              setNotificationType(inferTemplateNotificationType(tpl));
              setTitle(renderTemplateKeepingUnfilled(tpl.title, initialVars));
              setBody(renderTemplateKeepingUnfilled(tpl.body, initialVars));
              setLanguage(tpl.language);
              setImageUrl(tpl.imageUrl || '');
              setClickUrl(tpl.clickUrl || tpl.deepLink || '');
              setCampaignName(`${tpl.name} Campaign`);
              if (
                !preselectedGameId &&
                tpl.gameId &&
                eligible.some((g) => g.id === tpl.gameId)
              ) {
                setAudienceMode('SINGLE_GAME');
                setSelectedGameIds([tpl.gameId]);
              }
            }
          }
        } else {
          setEstimateTick((n) => n + 1);
        }
      } catch {
        pushToast({
          type: 'error',
          title: 'Load error',
          message: 'Could not load registered applications or templates.',
        });
      } finally {
        setLoadingCatalog(false);
        setRefreshingCatalog(false);
      }
    },
    [preselectedGameId, preselectedTemplateId, duplicateFromId, applyDuplicateCampaign, pushToast],
  );

  useEffect(() => {
    void loadCatalog(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const eligibleGames = useMemo(
    () => games.filter((g) => g.targetingEnabled && g.status !== 'ARCHIVED'),
    [games],
  );

  const filteredGames = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    if (!q) return eligibleGames;
    return eligibleGames.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.packageId.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q),
    );
  }, [eligibleGames, appSearch]);

  const computedAudienceFilter = useMemo(() => {
    const out: Record<string, string | number> = {};
    if (platformFilter) out.platform = platformFilter;
    if (filterCountry.trim().length === 2) out.countryCode = filterCountry.trim().toUpperCase();
    if (filterAppVersion.trim()) out.appVersion = filterAppVersion.trim();
    if (filterPermission) out.permissionStatus = filterPermission;
    if (filterActiveDays && Number(filterActiveDays) > 0) {
      out.activeWithinDays = Number(filterActiveDays);
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }, [platformFilter, filterCountry, filterAppVersion, filterPermission, filterActiveDays]);

  const optionalFilterCount = useMemo(() => {
    let n = 0;
    if (filterCountry.trim().length === 2) n += 1;
    if (filterAppVersion.trim()) n += 1;
    if (filterPermission) n += 1;
    if (filterActiveDays && Number(filterActiveDays) > 0) n += 1;
    return n;
  }, [filterCountry, filterAppVersion, filterPermission, filterActiveDays]);

  const scheduledIsoUtc = useMemo(() => {
    if (!scheduleDateIst || !scheduleTimeIst) return null;
    const d = new Date(`${scheduleDateIst}T${scheduleTimeIst}:00+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }, [scheduleDateIst, scheduleTimeIst]);

  useEffect(() => {
    setImagePreviewStatus('idle');
    const trimmed = imageUrl.trim();
    if (!trimmed) {
      setDebouncedPreviewImageUrl('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedPreviewImageUrl(trimmed);
    }, 350);
    return () => clearTimeout(timer);
  }, [imageUrl, notificationType]);

  const handleNotificationImageFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      setUploadingImage(true);
      try {
        const optimized = await optimizeNotificationImageForMobile(file);
        const res = await apiUploadNotificationImage(optimized.file);
        setImageUrl(res.url);
        setDebouncedPreviewImageUrl(res.url);
        setUploadedImageMeta({
          name: file.name,
          originalBytes: optimized.originalBytes,
          sizeBytes: res.sizeBytes,
          width: optimized.width,
          height: optimized.height,
          wasOptimized: optimized.wasOptimized,
        });
        setImagePreviewStatus('idle');
        const origKb = Math.round(optimized.originalBytes / 1024);
        const finalKb = Math.round(res.sizeBytes / 1024);
        pushToast({
          type: 'success',
          title: 'Image uploaded & ready for mobile',
          message: optimized.wasOptimized
            ? `Auto-optimized ${origKb} KB → ${finalKb} KB (${optimized.width}×${optimized.height}) so Android & iOS display the full banner.`
            : `Uploaded ${finalKb} KB (${optimized.width}×${optimized.height}) and added to the live preview.`,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Image upload failed',
          message:
            err instanceof ApiError || err instanceof Error
              ? err.message
              : 'Could not upload promotional image.',
        });
      } finally {
        setUploadingImage(false);
        if (imageFileInputRef.current) {
          imageFileInputRef.current.value = '';
        }
      }
    },
    [pushToast],
  );

  useEffect(() => {
    if (loadingCatalog) return;
    if (audienceMode !== 'ALL_GAMES' && selectedGameIds.length === 0) {
      setEstimate(null);
      setEstimateError(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setEstimating(true);
      setEstimateError(null);
      try {
        const res = await apiFetch<TargetEstimateResponse>('/campaigns/estimate', {
          method: 'POST',
          signal: controller.signal,
          body: {
            targetMode: audienceMode,
            gameIds: audienceMode === 'ALL_GAMES' ? undefined : selectedGameIds,
            segmentFilter: computedAudienceFilter,
          },
        });
        setEstimate(res);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setEstimate(null);
          setEstimateError(
            err instanceof ApiError ? err.message : 'Unable to calculate eligible subscribers.',
          );
        }
      } finally {
        setEstimating(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadingCatalog, audienceMode, selectedGameIds, computedAudienceFilter, estimateTick]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId],
  );

  const unresolvedPlaceholders = useMemo(
    () => Array.from(new Set([...extractPlaceholders(title), ...extractPlaceholders(body)])),
    [title, body],
  );

  const visibleInlinePlaceholders = useMemo(
    () => Array.from(new Set([...pinnedInlineVars, ...unresolvedPlaceholders])),
    [pinnedInlineVars, unresolvedPlaceholders],
  );

  const hasSuggestedUnresolvedDefaults = useMemo(
    () => unresolvedPlaceholders.some((v) => Boolean(getSuggestedPlaceholderValue(v, language))),
    [unresolvedPlaceholders, language],
  );

  const scrollToUnresolvedPlaceholders = useCallback(() => {
    const el = document.getElementById('send-unresolved-placeholders');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const firstInput = el.querySelector('input');
      if (firstInput instanceof HTMLInputElement) {
        setTimeout(() => firstInput.focus(), 220);
      }
    }
  }, []);

  const fillSuggestedPlaceholders = useCallback(() => {
    if (selectedTemplate) {
      const nextVars = { ...templateVars };
      for (const v of selectedTemplate.variablesSchemaJson) {
        if (!nextVars[v]?.trim()) {
          const suggested = getSuggestedPlaceholderValue(v, selectedTemplate.language);
          if (suggested) nextVars[v] = suggested;
        }
      }
      setTemplateVars(nextVars);
      setPinnedInlineVars([]);
      setTitle(renderTemplateKeepingUnfilled(selectedTemplate.title, nextVars));
      setBody(renderTemplateKeepingUnfilled(selectedTemplate.body, nextVars));
      return;
    }

    const baseTitle = inlinePlaceholderBase?.title ?? title;
    const baseBody = inlinePlaceholderBase?.body ?? body;
    const allVars = Array.from(
      new Set([...extractPlaceholders(baseTitle), ...extractPlaceholders(baseBody)]),
    );
    const nextVars = { ...inlinePlaceholderVars };
    for (const v of allVars) {
      if (!nextVars[v]?.trim()) {
        const suggested = getSuggestedPlaceholderValue(v, language);
        if (suggested) nextVars[v] = suggested;
      }
    }
    setInlinePlaceholderBase({ title: baseTitle, body: baseBody });
    setInlinePlaceholderVars(nextVars);
    setPinnedInlineVars([]);
    setTitle(renderTemplateKeepingUnfilled(baseTitle, nextVars));
    setBody(renderTemplateKeepingUnfilled(baseBody, nextVars));
  }, [
    selectedTemplate,
    templateVars,
    inlinePlaceholderBase,
    inlinePlaceholderVars,
    title,
    body,
    language,
  ]);

  const handleInlinePlaceholderChange = useCallback(
    (varName: string, nextVal: string) => {
      setPinnedInlineVars((prev) =>
        Array.from(new Set([...prev, ...unresolvedPlaceholders, varName])),
      );
      if (selectedTemplate && selectedTemplate.variablesSchemaJson.includes(varName)) {
        const nextVars = { ...templateVars, [varName]: nextVal };
        setTemplateVars(nextVars);
        setTitle(renderTemplateKeepingUnfilled(selectedTemplate.title, nextVars));
        setBody(renderTemplateKeepingUnfilled(selectedTemplate.body, nextVars));
        return;
      }
      const base = inlinePlaceholderBase ?? { title, body };
      const nextVars = { ...inlinePlaceholderVars, [varName]: nextVal };
      setInlinePlaceholderBase(base);
      setInlinePlaceholderVars(nextVars);
      setTitle(renderTemplateKeepingUnfilled(base.title, nextVars));
      setBody(renderTemplateKeepingUnfilled(base.body, nextVars));
    },
    [
      unresolvedPlaceholders,
      selectedTemplate,
      templateVars,
      inlinePlaceholderBase,
      inlinePlaceholderVars,
      title,
      body,
    ],
  );

  const applyTemplateValues = useCallback(
    (tpl: TemplateItem, vars: Record<string, string>, showToast = false) => {
      const inferredType = inferTemplateNotificationType(tpl);
      setInlinePlaceholderBase(null);
      setInlinePlaceholderVars({});
      setPinnedInlineVars([]);
      setNotificationType(inferredType);
      setTitle(renderTemplateKeepingUnfilled(tpl.title, vars));
      setBody(renderTemplateKeepingUnfilled(tpl.body, vars));
      setLanguage(tpl.language);
      setImageUrl(tpl.imageUrl || '');
      setClickUrl(tpl.clickUrl || tpl.deepLink || '');
      if (!campaignName.trim() || campaignName.endsWith(' Campaign')) {
        setCampaignName(`${tpl.name} Campaign`);
      }
      const payloadEntries = Object.entries(tpl.customPayloadJson || {}).map(([k, v]) => ({
        key: k,
        value: String(v),
      }));
      if (payloadEntries.length > 0) setCustomDataPairs(payloadEntries);
      if (showToast) {
        pushToast({
          type: 'info',
          title: 'Template reset',
          message:
            tpl.variablesSchemaJson.length > 0
              ? 'Default placeholder values restored — customize any field before sending.'
              : 'Template copy restored.',
        });
      }
    },
    [campaignName, pushToast],
  );

  const applyTemplate = () => {
    if (!selectedTemplate) return;
    const defaults = buildDefaultTemplateVars(
      selectedTemplate.variablesSchemaJson,
      selectedTemplate.language,
    );
    setTemplateVars(defaults);
    applyTemplateValues(selectedTemplate, defaults, true);
  };

  const buildCustomDataObject = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const pair of customDataPairs) {
      const k = pair.key.trim();
      if (k) out[k] = pair.value.trim();
    }
    return out;
  };

  const imageUrlTrimmed = imageUrl.trim();
  const clickUrlTrimmed = clickUrl.trim();
  const imageUrlIsValidHttps = imageUrlTrimmed ? isSafePublicHttpsUrl(imageUrlTrimmed) : false;
  const clickUrlIsValid = clickUrlTrimmed ? isSafeClickUrl(clickUrlTrimmed) : false;
  const clickUrlIsWebpage = /^https:\/\//i.test(clickUrlTrimmed);

  const hasSelectedTarget =
    audienceMode === 'ALL_GAMES' || selectedGameIds.length > 0;
  const estimatedRecipients = estimate?.totalEstimatedInstallations ?? 0;
  const hasEligibleRecipients = hasSelectedTarget && estimatedRecipients > 0 && !estimateError;

  const validateComposer = useCallback(
    (requireRecipients = true): string | null => {
      if (audienceMode === 'SINGLE_GAME' && selectedGameIds.length !== 1) {
        return 'Select an application before continuing.';
      }
      if (audienceMode === 'SELECTED_GAMES' && selectedGameIds.length === 0) {
        return 'Select at least one application before continuing.';
      }
      if (estimateError) return estimateError;
      if (requireRecipients && estimatedRecipients <= 0) {
        return 'There are no eligible push subscribers for the current selection.';
      }
      if (!campaignName.trim() || campaignName.trim().length < 2) {
        return 'Enter a campaign name (at least 2 characters).';
      }
      if (!title.trim()) return 'Enter a notification title.';
      if (!body.trim()) return 'Enter a notification message body.';
      if (unresolvedPlaceholders.length > 0) {
        const list = unresolvedPlaceholders.map((v) => `{{${v}}}`).join(', ');
        return `Fill in ${list} before sending (or edit directly in the title/body).`;
      }

      if (notificationType === 'IMAGE' || notificationType === 'IMAGE_URL') {
        if (!imageUrlTrimmed) {
          return 'Enter a Promotional Image URL for this notification type.';
        }
        if (!isSafePublicHttpsUrl(imageUrlTrimmed)) {
          return 'Promotional Image URL must be a valid public HTTPS link.';
        }
      }

      if (notificationType === 'IMAGE_URL') {
        if (!clickUrlTrimmed) {
          return 'Enter a Click URL or in-game link for Image + Clickable URL notifications.';
        }
        if (!isSafeClickUrl(clickUrlTrimmed)) {
          return 'Click destination must be a public HTTPS webpage or valid game screen link.';
        }
      }

      return null;
    },
    [
      audienceMode,
      selectedGameIds.length,
      estimateError,
      estimatedRecipients,
      campaignName,
      title,
      body,
      unresolvedPlaceholders,
      notificationType,
      imageUrlTrimmed,
      clickUrlTrimmed,
    ],
  );

  const createDraftCampaign = async (): Promise<{ id: string; name: string }> => {
    const includeImage = notificationType === 'IMAGE' || notificationType === 'IMAGE_URL';
    const includeClick = notificationType === 'IMAGE_URL';
    return apiFetch<{ id: string; name: string }>('/campaigns', {
      method: 'POST',
      body: {
        name: campaignName.trim(),
        templateId: selectedTemplateId || undefined,
        notificationType,
        title: title.trim(),
        body: body.trim(),
        imageUrl: includeImage ? imageUrlTrimmed : undefined,
        category,
        clickUrl: includeClick ? clickUrlTrimmed : clickUrlTrimmed || undefined,
        deepLink: clickUrlTrimmed || undefined,
        customData: buildCustomDataObject(),
        language,
        priority,
        targetMode: audienceMode,
        gameIds: audienceMode === 'ALL_GAMES' ? undefined : selectedGameIds,
        segmentFilter: computedAudienceFilter,
      },
    });
  };

  const handleSaveDraft = async () => {
    const errMsg = validateComposer(false);
    if (errMsg) {
      pushToast({ type: 'error', title: 'Missing or invalid fields', message: errMsg });
      return;
    }
    setSubmitting(true);
    try {
      const created = await createDraftCampaign();
      pushToast({
        type: 'success',
        title: 'Draft saved',
        message: `${created.name} saved to Notification History.`,
      });
      router.push(`/history/${created.id}`);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not save draft',
        message: err instanceof ApiError ? err.message : 'Please check your input.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const executeSendOrSchedule = async (action: 'send' | 'schedule') => {
    if (action === 'schedule' && !scheduledIsoUtc) {
      pushToast({ type: 'error', title: 'Schedule time required', message: 'Pick a future date and time in IST.' });
      return;
    }
    setSubmitting(true);
    try {
      const created = await createDraftCampaign();
      const isGlobal = audienceMode === 'ALL_GAMES';
      if (action === 'send') {
        await apiFetch(`/campaigns/${created.id}/send`, {
          method: 'POST',
          body: { confirmAllGames: isGlobal },
        });
        pushToast({
          type: 'success',
          title: 'Notification sent',
          message: isGlobal
            ? `Delivery started across all ${estimate?.affectedGames.length ?? eligibleGames.length} applications.`
            : `Delivery started for ${selectedAppsLabel}.`,
        });
        setConfirmModalOpen(false);
        router.push(`/history/${created.id}`);
      } else {
        await apiFetch('/schedules', {
          method: 'POST',
          body: {
            campaignId: created.id,
            scheduledForUtc: scheduledIsoUtc,
            displayTimezone: 'Asia/Kolkata',
            confirmAllGames: isGlobal,
          },
        });
        pushToast({
          type: 'success',
          title: 'Campaign scheduled',
          message: `Scheduled for ${formatIstDateTime(scheduledIsoUtc)}.`,
        });
        setConfirmModalOpen(false);
        router.push('/scheduled');
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: action === 'send' ? 'Send failed' : 'Scheduling failed',
        message: err instanceof ApiError ? err.message : 'Please review your campaign settings.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrimarySubmit = (action: 'send' | 'schedule') => {
    const errMsg = validateComposer(true);
    if (errMsg) {
      if (unresolvedPlaceholders.length > 0) {
        scrollToUnresolvedPlaceholders();
      }
      pushToast({ type: 'error', title: 'Cannot continue', message: errMsg });
      return;
    }
    if (action === 'schedule' && !scheduledIsoUtc) {
      pushToast({ type: 'error', title: 'Schedule time required', message: 'Select a future date and time.' });
      return;
    }
    setConfirmAction(action);
    setGlobalConfirmChecked(false);
    setConfirmModalOpen(true);
  };

  const openTestModal = useCallback(async () => {
    const errMsg = validateComposer(false);
    if (errMsg) {
      pushToast({ type: 'error', title: 'Complete content first', message: errMsg });
      return;
    }
    setTestModalOpen(true);
    setLoadingTestDevices(true);
    try {
      const qs = new URLSearchParams({ limit: '25', status: 'ACTIVE', tokenStatus: 'VALID' });
      if (audienceMode === 'SINGLE_GAME' && selectedGameIds.length === 1) {
        qs.set('gameId', selectedGameIds[0]);
      }
      if (platformFilter) {
        qs.set('platform', platformFilter);
      }
      const res = await apiFetch<{ items: InstallationItem[] }>(`/installations?${qs.toString()}`);
      setTestDevices(res.items);
      if (res.items.length > 0) {
        setSelectedTestDeviceId(res.items[0].id);
      }
    } catch {
      setTestDevices([]);
    } finally {
      setLoadingTestDevices(false);
    }
  }, [validateComposer, audienceMode, selectedGameIds, platformFilter, pushToast]);

  const handleSendTest = async () => {
    if (!selectedTestDeviceId) return;
    setSendingTest(true);
    try {
      const draft = await createDraftCampaign();
      const res = await apiFetch<{ acceptedByFcm: boolean; gameName: string; errorMessage: string | null }>(
        `/campaigns/${draft.id}/test`,
        {
          method: 'POST',
          body: { installationId: selectedTestDeviceId },
        },
      );
      setTestModalOpen(false);
      if (res.acceptedByFcm) {
        pushToast({
          type: 'success',
          title: 'Test notification sent',
          message: `Accepted by Firebase for ${res.gameName} (campaign kept as Draft).`,
        });
      } else {
        pushToast({
          type: 'error',
          title: 'Test send rejected',
          message: res.errorMessage || 'Firebase rejected the test device.',
        });
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Test send failed',
        message: err instanceof ApiError ? err.message : 'Unable to send test notification.',
      });
    } finally {
      setSendingTest(false);
    }
  };

  const handleModeSwitch = (nextMode: AudienceMode) => {
    setAudienceMode(nextMode);
    if (nextMode === 'SINGLE_GAME' && selectedGameIds.length > 1) {
      setSelectedGameIds([selectedGameIds[0]]);
    }
    if (nextMode === 'ALL_GAMES') {
      setAppSearch('');
    }
  };

  const toggleAppSelection = (gameId: string) => {
    if (audienceMode === 'SINGLE_GAME') {
      setSelectedGameIds([gameId]);
    } else if (audienceMode === 'SELECTED_GAMES') {
      setSelectedGameIds((prev) =>
        prev.includes(gameId) ? prev.filter((id) => id !== gameId) : [...prev, gameId],
      );
    }
  };

  const selectedGamesList = useMemo(() => {
    if (audienceMode === 'ALL_GAMES') return eligibleGames;
    const set = new Set(selectedGameIds);
    return eligibleGames.filter((g) => set.has(g.id));
  }, [audienceMode, eligibleGames, selectedGameIds]);

  const selectedAppsLabel = useMemo(() => {
    if (audienceMode === 'ALL_GAMES') {
      return `All ${eligibleGames.length} applications`;
    }
    if (selectedGamesList.length === 0) return 'No application selected';
    if (selectedGamesList.length === 1) return selectedGamesList[0].name;
    return `${selectedGamesList.length} selected applications`;
  }, [audienceMode, eligibleGames.length, selectedGamesList]);

  const previewGameName =
    audienceMode === 'ALL_GAMES'
      ? `All Applications (${eligibleGames.length})`
      : selectedGamesList.length === 1
        ? selectedGamesList[0].name
        : selectedGamesList.length > 1
          ? `${selectedGamesList[0].name} +${selectedGamesList.length - 1}`
          : 'Select an application';

  const summaryData = estimate?.audienceSummary;
  const platformSummaryLabel =
    platformFilter === 'ANDROID'
      ? 'Android only'
      : platformFilter === 'IOS'
        ? 'iOS only'
        : 'Android & iOS';

  const activeTypeMeta =
    NOTIFICATION_TYPE_OPTIONS.find((opt) => opt.key === notificationType) ||
    NOTIFICATION_TYPE_OPTIONS[0];

  const showImageField = notificationType === 'IMAGE' || notificationType === 'IMAGE_URL';
  const showClickUrlField = notificationType === 'IMAGE_URL';

  return (
    <div>
      <PageHeader
        title="Send Notification"
        subtitle="Select one application, multiple applications, or your global audience with live backend subscriber verification."
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Send Notification' }]}
        actions={
          <Link href="/history">
            <Button variant="secondary" size="sm">
              <History className="h-3.5 w-3.5" />
              Notification History
              {recentHistoryTotal > 0 && (
                <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#4F46E5]">
                  {formatNumber(recentHistoryTotal)}
                </span>
              )}
            </Button>
          </Link>
        }
      />

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* LEFT PANE (8 cols): Composer Form */}
        <div className="space-y-5 xl:col-span-8">
          {/* 1. Audience & Application Selection */}
          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4F46E5]">
                  <Globe2 className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-base font-bold text-[#0E1117]">
                    1. Audience &amp; Application Selection
                  </h2>
                  <p className="text-xs text-[#8E95A9]">
                    Sends to all devices that allowed notifications for the selected game — no player login required.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={refreshingCatalog}
                onClick={() => void loadCatalog(true)}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh Counts
              </Button>
            </div>

            {/* Three Audience Modes */}
            <div
              className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
              role="radiogroup"
              aria-label="Audience mode"
            >
              {(
                [
                  {
                    key: 'SINGLE_GAME' as const,
                    title: 'Single Application',
                    desc: 'Send notifications exclusively to one specific game.',
                  },
                  {
                    key: 'SELECTED_GAMES' as const,
                    title: 'Multiple Applications',
                    desc: 'Choose two or more games or applications.',
                  },
                  {
                    key: 'ALL_GAMES' as const,
                    title: 'Global Audience',
                    desc: `Send to all ${eligibleGames.length} registered applications.`,
                  },
                ]
              ).map((mode) => {
                const active = audienceMode === mode.key;
                return (
                  <button
                    key={mode.key}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleModeSwitch(mode.key)}
                    className={`flex flex-col items-start rounded-[20px] border p-3.5 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[#8B92F6] bg-[#F6F7FF] ring-2 ring-[#E4E6FE]'
                        : 'border-[#ECEEF5] bg-white hover:border-[#D5DAE8] hover:bg-[#FAFBFD]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-[13px] font-bold text-[#0E1117]">{mode.title}</span>
                      {active && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4F46E5]" />}
                    </div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-[#5D657A]">{mode.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Dynamic Application Selection List */}
            {audienceMode !== 'ALL_GAMES' ? (
              <div className="mt-4 rounded-[20px] border border-[#ECEEF5] bg-[#FAFBFD] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#0E1117]">
                      Select {audienceMode === 'SINGLE_GAME' ? 'application' : 'applications'}
                    </span>
                    <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#4F46E5]">
                      {selectedGameIds.length} of {eligibleGames.length} selected
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {audienceMode === 'SELECTED_GAMES' && (
                      <button
                        type="button"
                        onClick={() => setSelectedGameIds(eligibleGames.map((g) => g.id))}
                        className="text-xs font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                      >
                        Select All
                      </button>
                    )}
                    {selectedGameIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedGameIds([])}
                        className="text-xs font-medium text-[#8E95A9] hover:text-[#0E1117] cursor-pointer"
                      >
                        Deselect All
                      </button>
                    )}
                  </div>
                </div>

                {/* Application Search */}
                <div className="relative mb-3">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8E95A9]" />
                  <input
                    id="send-app-search"
                    name="applicationSearch"
                    value={appSearch}
                    onChange={(e) => setAppSearch(e.target.value)}
                    placeholder="Search applications by name or package ID..."
                    className="h-9 w-full rounded-full border border-[#E2E5F0] bg-white pr-3.5 pl-9 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:ring-2 focus:ring-[#EEF0FF]"
                  />
                </div>

                {loadingCatalog ? (
                  <div className="space-y-2 py-2">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <div key={i} className="h-14 animate-pulse rounded-2xl bg-white" />
                    ))}
                  </div>
                ) : filteredGames.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#8E95A9]">
                    No registered applications match &ldquo;{appSearch}&rdquo;.
                  </p>
                ) : (
                  <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {filteredGames.map((g) => {
                      const checked = selectedGameIds.includes(g.id);
                      const eligibleTotal = g.activeTokens ?? g.activeTokenCount ?? 0;
                      const androidCount = g.androidEligibleCount ?? eligibleTotal;
                      const iosCount = g.iosEligibleCount ?? 0;
                      const syncAt = g.lastSubscriberSyncAt || g.lastActivityAt;
                      return (
                        <label
                          key={g.id}
                          className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 transition-all ${
                            checked
                              ? 'border-[#8B92F6] bg-[#F6F7FF] ring-1 ring-[#E4E6FE]'
                              : 'border-[#ECEEF5] bg-white hover:border-[#D5DAE8]'
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <input
                              type={audienceMode === 'SINGLE_GAME' ? 'radio' : 'checkbox'}
                              name="selected-application"
                              checked={checked}
                              onChange={() => toggleAppSelection(g.id)}
                              className="h-4 w-4 shrink-0 accent-[#111318]"
                            />
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-display text-xs font-bold ${appBadgeTone(g.slug)}`}
                            >
                              {appInitials(g.name)}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-bold text-[#0E1117]">
                                  {g.name}
                                </span>
                                <StatusBadge status={g.status} />
                              </div>
                              <p className="mt-0.5 truncate font-mono text-[11px] text-[#8E95A9]">
                                {g.packageId}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-[#5D657A]">
                                <span>
                                  Android:{' '}
                                  <strong className="font-mono text-[#0E1117]">
                                    {formatNumber(androidCount)}
                                  </strong>
                                </span>
                                <span>
                                  iOS:{' '}
                                  <strong className="font-mono text-[#0E1117]">
                                    {formatNumber(iosCount)}
                                  </strong>
                                </span>
                                <span className="text-[#8E95A9]">
                                  Sync:{' '}
                                  {syncAt ? formatIstDateTime(syncAt) : 'No sync yet'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <p
                              className={`font-display text-base leading-none font-bold tabular-nums ${
                                eligibleTotal > 0 ? 'text-[#0E1117]' : 'text-[#9DA4B8]'
                              }`}
                            >
                              {formatNumber(eligibleTotal)}
                            </p>
                            <p className="mt-1 text-[10.5px] text-[#8E95A9]">
                              {eligibleTotal > 0
                                ? 'Eligible subscribers'
                                : 'No active subscribers'}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 rounded-[20px] border border-[#FDE8C0] bg-[#FFF8EB] p-4 text-xs text-[#92400E]">
                <p className="font-semibold">
                  Global Audience covers all {eligibleGames.length} registered applications worldwide.
                </p>
                <p className="mt-1 leading-relaxed">
                  You will review the full application breakdown and check an explicit confirmation box before sending so accidental studio-wide broadcasts are prevented.
                </p>
              </div>
            )}

            {/* Device Platform + Optional Audience Filters */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ECEEF5] bg-white px-4 py-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-semibold text-[#5D657A]">Device platform</span>
                <div
                  className="inline-flex items-center gap-1 rounded-full bg-[#F4F5FA] p-1"
                  role="group"
                  aria-label="Device platform filter"
                >
                  {(
                    [
                      { key: '' as const, label: 'All devices' },
                      { key: 'ANDROID' as const, label: 'Android' },
                      { key: 'IOS' as const, label: 'iOS' },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.key || 'all'}
                      type="button"
                      onClick={() => setPlatformFilter(opt.key)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition-all cursor-pointer ${
                        platformFilter === opt.key
                          ? 'bg-[#111318] text-white shadow-2xs'
                          : 'text-[#5D657A] hover:text-[#0E1117]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowOptionalFilters((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#ECEEF5] bg-[#FAFBFD] px-3 py-1.5 text-xs font-semibold text-[#5D657A] transition-colors hover:border-[#8B92F6] hover:text-[#0E1117] cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Optional Filters
                {optionalFilterCount > 0 && (
                  <span className="rounded-full bg-[#EEF0FF] px-1.5 py-0.5 font-mono text-[10px] text-[#4F46E5]">
                    {optionalFilterCount}
                  </span>
                )}
              </button>
            </div>

            {showOptionalFilters && (
              <div className="mt-3 rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0E1117]">
                    Additional Audience Filters (Optional)
                  </span>
                  {optionalFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilterCountry('');
                        setFilterAppVersion('');
                        setFilterActiveDays('');
                        setFilterPermission('');
                      }}
                      className="text-xs font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                    >
                      Clear filters
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label htmlFor="send-filter-country" className="mb-1 block text-[11px] font-semibold text-[#5D657A]">
                      Country (2-letter)
                    </label>
                    <input
                      id="send-filter-country"
                      maxLength={2}
                      value={filterCountry}
                      onChange={(e) => setFilterCountry(e.target.value)}
                      placeholder="Worldwide (e.g. IN)"
                      className={`${INPUT_SM_CLS} uppercase`}
                    />
                  </div>
                  <div>
                    <label htmlFor="send-filter-active" className="mb-1 block text-[11px] font-semibold text-[#5D657A]">
                      Active Within (Days)
                    </label>
                    <input
                      id="send-filter-active"
                      type="number"
                      min={1}
                      max={365}
                      value={filterActiveDays}
                      onChange={(e) => setFilterActiveDays(e.target.value)}
                      placeholder="Any"
                      className={INPUT_SM_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="send-filter-version" className="mb-1 block text-[11px] font-semibold text-[#5D657A]">
                      App Version
                    </label>
                    <input
                      id="send-filter-version"
                      value={filterAppVersion}
                      onChange={(e) => setFilterAppVersion(e.target.value)}
                      placeholder="Any (e.g. 1.0.26)"
                      className={INPUT_SM_CLS}
                    />
                  </div>
                  <div>
                    <label htmlFor="send-filter-permission" className="mb-1 block text-[11px] font-semibold text-[#5D657A]">
                      Notification Permission
                    </label>
                    <select
                      id="send-filter-permission"
                      value={filterPermission}
                      onChange={(e) => setFilterPermission(e.target.value)}
                      className={INPUT_SM_CLS}
                    >
                      <option value="">All eligible (non-denied)</option>
                      <option value="GRANTED">Allowed only</option>
                      <option value="PROVISIONAL">Provisional only</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* Dynamic Real-Time Backend Audience Summary */}
            <div className="mt-4 rounded-[20px] border border-[#DCE0FE] bg-[#F6F7FF] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#0E1117]">
                    Estimated eligible push subscribers
                  </p>
                  {!hasSelectedTarget ? (
                    <p className="mt-1 text-xs text-[#5D657A]">
                      Choose an application above to calculate live eligible subscribers.
                    </p>
                  ) : estimateError ? (
                    <p className="mt-1 text-xs text-[#DC2626]">{estimateError}</p>
                  ) : (
                    <p className="mt-1 text-xs text-[#4F46E5]">
                      {estimating
                        ? 'Calculating live eligible subscriptions on server...'
                        : `${selectedAppsLabel} · ${platformSummaryLabel} · ${summaryData?.geographicCoverage || 'Worldwide'}`}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="font-display text-3xl leading-none font-bold text-[#0E1117] tabular-nums">
                    {!hasSelectedTarget
                      ? '—'
                      : estimating
                        ? '…'
                        : formatNumber(estimatedRecipients)}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-[#5D657A]">
                    estimated recipients
                  </p>
                </div>
              </div>

              {hasSelectedTarget && summaryData && (
                <>
                  <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                    {[
                      {
                        label: 'Selected Apps',
                        value: formatNumber(summaryData.selectedApplications),
                      },
                      {
                        label: 'Registered Devices',
                        value: formatNumber(summaryData.totalRegisteredDevices),
                      },
                      {
                        label: 'Eligible Subscribers',
                        value: formatNumber(summaryData.eligibleSubscribers),
                      },
                      {
                        label: 'Android / iOS',
                        value: `${formatNumber(summaryData.androidSubscribers)} / ${formatNumber(summaryData.iosSubscribers)}`,
                      },
                      {
                        label: 'Excluded / Invalid',
                        value: `${formatNumber(summaryData.excludedSubscribers)} / ${formatNumber(summaryData.invalidSubscriptions)}`,
                      },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-2xl border border-[#E4E7FB] bg-white px-3 py-2"
                      >
                        <p className="text-[10.5px] font-medium text-[#8E95A9]">{stat.label}</p>
                        <p className="mt-0.5 font-mono text-xs font-bold text-[#0E1117] tabular-nums">
                          {stat.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E7FB] pt-2.5 text-[11px] text-[#5D657A]">
                    <span>
                      <strong>Coverage:</strong> {summaryData.geographicCoverage} ·{' '}
                      <strong>Filters:</strong>{' '}
                      {summaryData.appliedFilters.length > 0
                        ? summaryData.appliedFilters.join(', ')
                        : 'None'}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#8E95A9]">
                      Updated {formatIstDateTime(summaryData.calculatedAt)}
                    </span>
                  </div>
                </>
              )}
            </div>

            <p className="mt-3 text-[11.5px] leading-relaxed text-[#5D657A]">
              Sends automatically to every installed Android and iOS device that allowed notifications for the selected game — <strong>no game login or player account is required</strong>. Devices that tapped Don&apos;t Allow, uninstalled the game, or have expired subscriptions are excluded automatically. App store downloads are tracked separately in{' '}
              <Link href="/analytics" className="font-semibold text-[#4F46E5] hover:underline">
                Analytics
              </Link>{' '}
              and are never counted as push subscribers.
            </p>
          </Card>

          {/* 2. Optional Template Picker */}
          <Card>
            <div className="mb-3.5 flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F4F5FA] text-[#5D657A]">
                <FileText className="h-4 w-4" />
              </span>
              <h2 className="font-display text-base font-bold text-[#0E1117]">
                2. Start from a Template (Optional)
              </h2>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <select
                id="send-template-select"
                name="templateId"
                aria-label="Start from a notification template"
                value={selectedTemplateId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedTemplateId(nextId);
                  const tpl = templates.find((t) => t.id === nextId);
                  if (tpl) {
                    const initialVars = buildDefaultTemplateVars(
                      tpl.variablesSchemaJson,
                      tpl.language,
                    );
                    setTemplateVars(initialVars);
                    applyTemplateValues(tpl, initialVars, false);
                    if (
                      tpl.gameId &&
                      selectedGameIds.length === 0 &&
                      eligibleGames.some((g) => g.id === tpl.gameId)
                    ) {
                      setAudienceMode('SINGLE_GAME');
                      setSelectedGameIds([tpl.gameId]);
                    }
                  } else {
                    setTemplateVars({});
                  }
                }}
                className={`${INPUT_CLS} flex-1`}
              >
                <option value="">Write custom copy (no template)</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{languageLabel(t.language)} · {humanStatusLabel(inferTemplateNotificationType(t))}] {t.name}
                  </option>
                ))}
              </select>
              {selectedTemplate && (
                <Button variant="secondary" size="sm" className="h-10 shrink-0" onClick={applyTemplate}>
                  Reset to Template
                </Button>
              )}
            </div>

            {selectedTemplate && selectedTemplate.variablesSchemaJson.length > 0 && (
              <div className="mt-3.5 space-y-3 rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#0E1117]">
                      Template Placeholders
                    </p>
                    <p className="text-[11px] text-[#5D657A]">
                      Pre-filled with ready-to-send broadcast values — edit any field to customize your message live.
                    </p>
                  </div>
                  {selectedTemplate.variablesSchemaJson.some(
                    (v) =>
                      !templateVars[v]?.trim() &&
                      Boolean(getSuggestedPlaceholderValue(v, selectedTemplate.language)),
                  ) && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={fillSuggestedPlaceholders}
                    >
                      Fill Defaults
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {selectedTemplate.variablesSchemaJson.map((varName) => {
                    const isEmpty = !(templateVars[varName] || '').trim();
                    const suggested = getSuggestedPlaceholderValue(
                      varName,
                      selectedTemplate.language,
                    );
                    return (
                      <div key={varName}>
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <label className="text-[11px] font-semibold text-[#0E1117]">
                            {humanPlaceholderLabel(varName)}
                          </label>
                          <span className="font-mono text-[10.5px] text-[#8E95A9]">
                            {`{{${varName}}}`}
                          </span>
                        </div>
                        <input
                          value={templateVars[varName] || ''}
                          onChange={(e) => {
                            const nextVars = { ...templateVars, [varName]: e.target.value };
                            setTemplateVars(nextVars);
                            setTitle(renderTemplateKeepingUnfilled(selectedTemplate.title, nextVars));
                            setBody(renderTemplateKeepingUnfilled(selectedTemplate.body, nextVars));
                          }}
                          placeholder={
                            suggested
                              ? `e.g. ${suggested}`
                              : `Enter value for ${humanPlaceholderLabel(varName)}`
                          }
                          className={`${INPUT_SM_CLS} ${
                            isEmpty
                              ? 'border-[#F59E0B] bg-[#FFFDF7] focus:border-[#D97706] focus:ring-[#FEF3C7]'
                              : ''
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>

          {/* 3. Notification Content */}
          <Card>
            <div className="mb-5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4F46E5]">
                  <Bell className="h-4 w-4" />
                </span>
                <h2 className="font-display text-base font-bold text-[#0E1117]">
                  3. Notification Content
                </h2>
              </div>
              <span className="rounded-full bg-[#EEF0FF] px-3 py-1 text-[11px] font-semibold text-[#4F46E5]">
                {activeTypeMeta.label}
              </span>
            </div>

            {/* Notification Type Selector — Pillio Periwinkle Selected Cards */}
            <div className="mb-5">
              <p className="mb-2 block text-xs font-semibold text-[#5D657A]">
                Notification Type *
              </p>
              <div
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                role="radiogroup"
                aria-label="Notification Type"
              >
                {NOTIFICATION_TYPE_OPTIONS.map((opt) => {
                  const active = notificationType === opt.key;
                  const IconComp =
                    opt.icon === 'text'
                      ? MessageSquareText
                      : opt.icon === 'image'
                        ? ImageIcon
                        : Link2;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setNotificationType(opt.key)}
                      className={`flex flex-col items-start rounded-[20px] border p-4 text-left transition-all cursor-pointer ${
                        active
                          ? 'border-[#8B92F6] bg-[#F6F7FF] ring-2 ring-[#E4E6FE]'
                          : 'border-[#ECEEF5] bg-white hover:border-[#D5DAE8] hover:bg-[#FAFBFD]'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span
                          className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                            active
                              ? 'bg-[#111318] text-white'
                              : 'bg-[#F4F5FA] text-[#5D657A]'
                          }`}
                        >
                          <IconComp className="h-4 w-4" />
                        </span>
                        {active && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4F46E5]" />
                        )}
                      </div>
                      <p className="mt-3 text-[13px] font-bold text-[#0E1117]">{opt.label}</p>
                      <p className="mt-1 text-[11.5px] leading-relaxed text-[#5D657A]">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4">
              {/* Dynamic Image Upload + Image URL & Click Destination Fields */}
              {showImageField && (
                <div className="space-y-4 rounded-[22px] border border-[#DCE0FE] bg-[#F8F9FF] p-5">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <label
                        htmlFor="send-image-upload-input"
                        className="text-xs font-semibold text-[#0E1117]"
                      >
                        Upload Promotional Image
                      </label>
                      <span className="text-[11px] text-[#5D657A]">
                        JPG, PNG, WebP · Auto-optimized for Android &amp; iOS
                      </span>
                    </div>

                    <input
                      id="send-image-upload-input"
                      name="promotionalImageFile"
                      ref={imageFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => void handleNotificationImageFile(e.target.files?.[0])}
                    />

                    <div
                      role="button"
                      tabIndex={0}
                      aria-label="Upload promotional banner image"
                      onClick={() => {
                        if (!uploadingImage) imageFileInputRef.current?.click();
                      }}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && !uploadingImage) {
                          e.preventDefault();
                          imageFileInputRef.current?.click();
                        }
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragActiveImage(true);
                      }}
                      onDragLeave={() => setDragActiveImage(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragActiveImage(false);
                        void handleNotificationImageFile(e.dataTransfer.files?.[0]);
                      }}
                      className={`flex cursor-pointer flex-col items-center justify-center rounded-[18px] border-2 border-dashed px-4 py-5 text-center transition-all ${
                        dragActiveImage
                          ? 'border-[#8B92F6] bg-[#EEF0FF]'
                          : 'border-[#D5DAE8] bg-white hover:border-[#8B92F6] hover:bg-[#FAFBFD]'
                      }`}
                    >
                      {imageUrlTrimmed && imageUrlIsValidHttps && imagePreviewStatus !== 'error' ? (
                        <div className="mb-3 w-full max-w-sm overflow-hidden rounded-2xl border border-[#ECEEF5] bg-[#F4F5FA]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={debouncedPreviewImageUrl || imageUrlTrimmed}
                            alt="Uploaded promotional banner"
                            referrerPolicy="no-referrer"
                            className="aspect-[2/1] max-h-32 w-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#4F46E5]">
                          <Upload className="h-4 w-4" />
                        </div>
                      )}
                      <p className="mt-2 text-xs font-semibold text-[#0E1117]">
                        {uploadingImage
                          ? 'Optimizing & uploading image for mobile...'
                          : imageUrlTrimmed
                            ? 'Click anywhere here or drop a new file to replace the banner'
                            : 'Click here or drag & drop a banner image from your device'}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#8E95A9]">
                        Any size up to 15 MB is automatically resized to crisp 1024 × 512 px (&lt; 450 KB) so phones always display the image.
                      </p>
                      <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={uploadingImage}
                          onClick={(e) => {
                            e.stopPropagation();
                            imageFileInputRef.current?.click();
                          }}
                        >
                          <Upload className="h-3.5 w-3.5" />{' '}
                          {imageUrlTrimmed ? 'Replace Image' : 'Upload Image'}
                        </Button>
                        {imageUrlTrimmed && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={uploadingImage}
                            onClick={(e) => {
                              e.stopPropagation();
                              setImageUrl('');
                              setDebouncedPreviewImageUrl('');
                              setUploadedImageMeta(null);
                              setImagePreviewStatus('idle');
                            }}
                          >
                            <X className="h-3.5 w-3.5" /> Remove
                          </Button>
                        )}
                      </div>
                      {uploadedImageMeta && imageUrlTrimmed && (
                        <p className="mt-2.5 text-[11px] font-medium text-[#15803D]">
                          {uploadedImageMeta.wasOptimized
                            ? `Ready for Android & iOS · Optimized ${Math.round(uploadedImageMeta.originalBytes / 1024)} KB → ${Math.round(uploadedImageMeta.sizeBytes / 1024)} KB (${uploadedImageMeta.width}×${uploadedImageMeta.height})`
                            : `Ready for Android & iOS · ${uploadedImageMeta.name} (${Math.round(uploadedImageMeta.sizeBytes / 1024)} KB)`}
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label htmlFor="send-image-url" className="text-xs font-semibold text-[#0E1117]">
                        Promotional Image URL *{' '}
                        <span className="font-normal text-[#8E95A9]">
                          (auto-filled on upload, or paste any public HTTPS link)
                        </span>
                      </label>
                      {imageUrlTrimmed && (
                        <span
                          className={`text-[11px] font-medium ${
                            imageUrlIsValidHttps ? 'text-[#15803D]' : 'text-[#DC2626]'
                          }`}
                        >
                          {imageUrlIsValidHttps ? 'Valid HTTPS link' : 'Must be a public HTTPS URL'}
                        </span>
                      )}
                    </div>
                    <input
                      id="send-image-url"
                      name="imageUrl"
                      type="url"
                      value={imageUrl}
                      onChange={(e) => {
                        setImageUrl(e.target.value);
                        setUploadedImageMeta(null);
                      }}
                      placeholder="https://cdn.emperorsmartsolutions.com/banners/weekend-offer.jpg"
                      className={`h-10 w-full rounded-xl border bg-white px-3.5 text-sm text-[#0E1117] focus:ring-2 ${
                        imageUrlTrimmed && !imageUrlIsValidHttps
                          ? 'border-[#DC2626] focus:ring-[#FEE2E2]'
                          : 'border-[#E2E5F0] focus:border-[#8B92F6] focus:ring-[#EEF0FF]'
                      }`}
                    />
                  </div>

                  {showClickUrlField && (
                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label htmlFor="send-click-url" className="text-xs font-semibold text-[#0E1117]">
                          Click URL or In-Game Destination *
                        </label>
                        {clickUrlTrimmed && (
                          <span
                            className={`text-[11px] font-medium ${
                              clickUrlIsValid ? 'text-[#15803D]' : 'text-[#DC2626]'
                            }`}
                          >
                            {clickUrlIsValid
                              ? clickUrlIsWebpage
                                ? 'Opens webpage in browser'
                                : 'Opens in-game screen'
                              : 'Enter a valid HTTPS URL or app link'}
                          </span>
                        )}
                      </div>
                      <input
                        id="send-click-url"
                        name="clickUrl"
                        value={clickUrl}
                        onChange={(e) => setClickUrl(e.target.value)}
                        placeholder="https://emperorsmartsolutions.com/offer  or  essgame://rewards"
                        className={`h-10 w-full rounded-xl border bg-white px-3.5 font-mono text-sm text-[#0E1117] focus:ring-2 ${
                          clickUrlTrimmed && !clickUrlIsValid
                            ? 'border-[#DC2626] focus:ring-[#FEE2E2]'
                            : 'border-[#E2E5F0] focus:border-[#8B92F6] focus:ring-[#EEF0FF]'
                        }`}
                      />
                      <p className="mt-1.5 text-[11px] text-[#5D657A]">
                        Players who tap the notification will be taken straight to this webpage or in-game screen.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="send-campaign-name"
                  className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
                >
                  Campaign Name * <span className="font-normal text-[#8E95A9]">(internal studio label)</span>
                </label>
                <input
                  id="send-campaign-name"
                  name="campaignName"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  maxLength={140}
                  placeholder="e.g. Weekend Bonus Drop - InkClash"
                  className={INPUT_CLS}
                />
              </div>

              {visibleInlinePlaceholders.length > 0 && (
                <div
                  id="send-unresolved-placeholders"
                  className={`space-y-3 rounded-[18px] border p-4 ${
                    unresolvedPlaceholders.length > 0
                      ? 'border-[#F59E0B]/60 bg-[#FFFBEB]'
                      : 'border-[#BBF7D0] bg-[#F0FDF4]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      {unresolvedPlaceholders.length > 0 ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                      )}
                      <div>
                        <p
                          className={`text-xs font-bold ${
                            unresolvedPlaceholders.length > 0
                              ? 'text-[#92400E]'
                              : 'text-[#166534]'
                          }`}
                        >
                          {unresolvedPlaceholders.length > 0
                            ? `Fill ${unresolvedPlaceholders.length} placeholder${
                                unresolvedPlaceholders.length === 1 ? '' : 's'
                              } before sending`
                            : 'All placeholders filled — ready to send'}
                        </p>
                        <p
                          className={`mt-0.5 text-[11px] ${
                            unresolvedPlaceholders.length > 0
                              ? 'text-[#B45309]'
                              : 'text-[#15803D]'
                          }`}
                        >
                          {unresolvedPlaceholders.length > 0 ? (
                            <>
                              Enter values below so players see real text instead of raw{' '}
                              <span className="font-mono">{'{{brackets}}'}</span> on their phones.
                            </>
                          ) : (
                            'You can keep refining the values below or send your notification.'
                          )}
                        </p>
                      </div>
                    </div>
                    {unresolvedPlaceholders.length > 0 && hasSuggestedUnresolvedDefaults && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={fillSuggestedPlaceholders}
                      >
                        Auto-Fill Defaults
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {visibleInlinePlaceholders.map((varName) => {
                      const val =
                        selectedTemplate && selectedTemplate.variablesSchemaJson.includes(varName)
                          ? templateVars[varName] || ''
                          : inlinePlaceholderVars[varName] || '';
                      const isStillEmpty = unresolvedPlaceholders.includes(varName);
                      const suggested = getSuggestedPlaceholderValue(varName, language);
                      return (
                        <div key={varName}>
                          <label
                            className={`mb-1 flex items-center justify-between text-[11px] font-semibold ${
                              isStillEmpty ? 'text-[#92400E]' : 'text-[#166534]'
                            }`}
                          >
                            <span>{humanPlaceholderLabel(varName)}</span>
                            <span className="font-mono text-[10.5px] opacity-80">{`{{${varName}}}`}</span>
                          </label>
                          <input
                            value={val}
                            onChange={(e) => handleInlinePlaceholderChange(varName, e.target.value)}
                            placeholder={
                              suggested
                                ? `e.g. ${suggested}`
                                : `Enter ${humanPlaceholderLabel(varName)}`
                            }
                            className={`h-9 w-full rounded-xl border bg-white px-3 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:ring-2 ${
                              isStillEmpty
                                ? 'border-[#F59E0B] focus:border-[#D97706] focus:ring-[#FEF3C7]'
                                : 'border-[#86EFAC] focus:border-[#16A34A] focus:ring-[#DCFCE7]'
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="send-notification-title"
                    className="text-xs font-semibold text-[#5D657A]"
                  >
                    Notification Title *
                  </label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      title.length > 45 ? 'text-[#B45309]' : 'text-[#8E95A9]'
                    }`}
                  >
                    {title.length} / 120 (ideal ≤ 45)
                  </span>
                </div>
                <input
                  id="send-notification-title"
                  name="notificationTitle"
                  value={title}
                  onChange={(e) => {
                    setInlinePlaceholderBase(null);
                    setInlinePlaceholderVars({});
                    setPinnedInlineVars([]);
                    setTitle(e.target.value);
                  }}
                  maxLength={120}
                  placeholder="Your daily bonus coins are waiting!"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="send-notification-body"
                    className="text-xs font-semibold text-[#5D657A]"
                  >
                    Notification Body *
                  </label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      body.length > 140 ? 'text-[#B45309]' : 'text-[#8E95A9]'
                    }`}
                  >
                    {body.length} / 500 (ideal ≤ 120)
                  </span>
                </div>
                <textarea
                  id="send-notification-body"
                  name="notificationBody"
                  rows={3}
                  value={body}
                  onChange={(e) => {
                    setInlinePlaceholderBase(null);
                    setInlinePlaceholderVars({});
                    setPinnedInlineVars([]);
                    setBody(e.target.value);
                  }}
                  maxLength={500}
                  placeholder="Jump back in and claim your streak reward before tonight."
                  className="w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] p-3.5 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="send-category"
                    className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
                  >
                    Category
                  </label>
                  <select
                    id="send-category"
                    name="category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="general">General</option>
                    <option value="rewards">Rewards</option>
                    <option value="tournament">Tournament</option>
                    <option value="update">Game Update</option>
                    <option value="event">Special Event</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="send-language"
                    className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
                  >
                    Language
                  </label>
                  <select
                    id="send-language"
                    name="language"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                    <option value="gu">Gujarati</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="send-priority"
                    className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
                  >
                    Priority
                  </label>
                  <select
                    id="send-priority"
                    name="priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as 'HIGH' | 'NORMAL')}
                    className={INPUT_CLS}
                  >
                    <option value="HIGH">High (Immediate Wake)</option>
                    <option value="NORMAL">Normal (Battery Friendly)</option>
                  </select>
                </div>
              </div>

              {/* Custom Key-Value Data */}
              <div className="border-t border-[#F1F3F9] pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#5D657A]">
                    Custom Data Payload (optional key-value pairs)
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setCustomDataPairs((prev) =>
                        prev.length < 15 ? [...prev, { key: '', value: '' }] : prev,
                      )
                    }
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Field
                  </Button>
                </div>
                {customDataPairs.length === 0 ? (
                  <p className="text-xs text-[#8E95A9]">
                    No custom fields added. Game destination fields can be passed safely here.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {customDataPairs.map((pair, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          value={pair.key}
                          onChange={(e) =>
                            setCustomDataPairs((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, key: e.target.value } : p)),
                            )
                          }
                          placeholder="key (e.g. screen)"
                          className="h-9 w-44 rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3 font-mono text-xs text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
                        />
                        <input
                          value={pair.value}
                          onChange={(e) =>
                            setCustomDataPairs((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, value: e.target.value } : p)),
                            )
                          }
                          placeholder="value (e.g. tournament_lobby)"
                          className="h-9 flex-1 rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3 font-mono text-xs text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCustomDataPairs((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove field"
                          className="rounded-full p-2 text-[#8E95A9] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>

          {/* 4. Delivery Timing */}
          <Card>
            <div className="mb-3.5 flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFF8EB] text-[#B45309]">
                <CalendarClock className="h-4 w-4" />
              </span>
              <h2 className="font-display text-base font-bold text-[#0E1117]">4. Delivery Timing</h2>
            </div>

            <div className="inline-flex rounded-full bg-[#F4F5FA] p-1">
              <button
                type="button"
                onClick={() => setDeliveryTiming('now')}
                className={`rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  deliveryTiming === 'now'
                    ? 'bg-white text-[#0E1117] shadow-xs'
                    : 'text-[#5D657A] hover:text-[#0E1117]'
                }`}
              >
                Send Immediately
              </button>
              <button
                type="button"
                onClick={() => setDeliveryTiming('schedule')}
                className={`rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  deliveryTiming === 'schedule'
                    ? 'bg-white text-[#0E1117] shadow-xs'
                    : 'text-[#5D657A] hover:text-[#0E1117]'
                }`}
              >
                Schedule for Later (IST)
              </button>
            </div>

            {deliveryTiming === 'schedule' && (
              <div className="mt-4 grid grid-cols-1 gap-3.5 rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                    Date (Asia/Kolkata)
                  </label>
                  <input
                    type="date"
                    value={scheduleDateIst}
                    onChange={(e) => setScheduleDateIst(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                    Time (Asia/Kolkata)
                  </label>
                  <input
                    type="time"
                    value={scheduleTimeIst}
                    onChange={(e) => setScheduleTimeIst(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                {scheduledIsoUtc && (
                  <p className="font-mono text-xs text-[#5D657A] sm:col-span-2">
                    Stored in UTC:{' '}
                    <strong className="text-[#0E1117]">{formatUtcDateTime(scheduledIsoUtc)}</strong>
                  </p>
                )}
              </div>
            )}
          </Card>
        </div>

        {/* RIGHT PANE (4 cols): Sticky Live Mobile Preview & Obsidian Action Controls */}
        <div className="space-y-4 xl:sticky xl:top-[88px] xl:col-span-4">
          <Card>
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-[#0E1117]">Live Mobile Preview</h2>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4F46E5]">
                  {activeTypeMeta.shortLabel}
                </span>
                <span className="rounded-full bg-[#F4F5FA] px-2.5 py-0.5 text-[11px] font-medium text-[#5D657A]">
                  {languageLabel(language)}
                </span>
              </div>
            </div>

            {/* Simulated Mobile Lock-Screen Notification */}
            <div className="rounded-[22px] bg-[#111318] p-4 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
              <div className="mb-3 flex items-center justify-between text-[11px] text-[#9DA4B8]">
                <span className="font-mono">12:30 PM</span>
                <span className="flex items-center gap-1.5">
                  <span>5G</span>
                  <span>92%</span>
                </span>
              </div>

              <div className="rounded-[18px] bg-white p-3.5 text-[#0E1117] shadow-lg">
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#8E95A9]">
                  <span className="flex items-center gap-1.5 font-semibold text-[#0E1117]">
                    <span className="flex h-4.5 w-4.5 items-center justify-center rounded-md bg-[#111318] text-white">
                      <Bell className="h-2.5 w-2.5" />
                    </span>
                    <span className="max-w-[160px] truncate">{previewGameName}</span>
                  </span>
                  <span>now</span>
                </div>
                <p className="mt-2 text-sm font-bold leading-snug text-[#0E1117]">
                  {title.trim() || 'Notification title appears here'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#5D657A]">
                  {body.trim() ||
                    'Write your player message to preview how it wraps on Android & iOS lock screens.'}
                </p>

                {/* Expanded Promotional Image Preview */}
                {showImageField && (
                  <div className="mt-2.5 overflow-hidden rounded-xl border border-[#ECEEF5] bg-[#FAFBFD]">
                    {!imageUrlTrimmed ? (
                      <div className="flex flex-col items-center justify-center gap-1 px-3 py-6 text-center text-[11px] text-[#8E95A9]">
                        <ImageIcon className="h-5 w-5 text-[#9DA4B8]" />
                        <span>Promotional banner image preview</span>
                      </div>
                    ) : !imageUrlIsValidHttps ? (
                      <div className="flex items-center gap-2 bg-[#FEF2F2] px-3 py-2.5 text-[11px] text-[#B91C1C]">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>Enter a valid public HTTPS image URL to preview.</span>
                      </div>
                    ) : imagePreviewStatus === 'error' ? (
                      <div className="flex items-center gap-2 bg-[#FFF8EB] px-3 py-2.5 text-[11px] text-[#92400E]">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Could not load image preview. Confirm the URL points directly to an image.
                        </span>
                      </div>
                    ) : debouncedPreviewImageUrl && isSafePublicHttpsUrl(debouncedPreviewImageUrl) ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={debouncedPreviewImageUrl}
                        alt="Expanded notification banner preview"
                        referrerPolicy="no-referrer"
                        onLoad={() => setImagePreviewStatus('loaded')}
                        onError={() => setImagePreviewStatus('error')}
                        className="aspect-[2/1] w-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1 px-3 py-6 text-center text-[11px] text-[#8E95A9]">
                        <ImageIcon className="h-5 w-5 text-[#9DA4B8]" />
                        <span>Loading banner preview...</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Clickable URL / Deep Link Indicator */}
                {showClickUrlField && (
                  <div className="mt-2.5 flex items-center gap-1.5 rounded-xl border border-[#DCE0FE] bg-[#F6F7FF] px-3 py-1.5 text-[11px] text-[#4F46E5]">
                    {clickUrlIsWebpage ? (
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Layers className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate font-medium">
                      {clickUrlTrimmed
                        ? `${clickUrlIsWebpage ? 'Opens webpage:' : 'Opens screen:'} ${clickUrlTrimmed}`
                        : 'Tap destination URL appears here'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <p className="mt-3 text-[11.5px] text-[#8E95A9]">
              {notificationType === 'TEXT' && 'On tap: opens the game directly.'}
              {notificationType === 'IMAGE' && 'On tap: displays expanded banner and opens the game.'}
              {notificationType === 'IMAGE_URL' &&
                'On tap: displays expanded banner and redirects to the click destination.'}
            </p>

            {/* Pillio Summary Strip */}
            <div className="mt-4 flex items-center justify-between border-t border-[#F1F3F9] pt-4 text-xs">
              <div className="min-w-0 pr-2">
                <span className="block truncate font-semibold text-[#0E1117]">
                  {selectedAppsLabel}
                </span>
                <span className="text-[11px] text-[#8E95A9]">
                  {platformSummaryLabel} · {summaryData?.geographicCoverage || 'Worldwide'}
                </span>
              </div>
              <span className="font-display text-lg font-bold text-[#0E1117] tabular-nums">
                {!hasSelectedTarget
                  ? '—'
                  : estimating
                    ? '…'
                    : formatNumber(estimatedRecipients)}
              </span>
            </div>

            {!hasEligibleRecipients && !estimating && (
              <p className="mt-2.5 rounded-xl border border-[#FDE8C0] bg-[#FFF8EB] px-3 py-2 text-[11px] font-medium text-[#92400E]">
                {!hasSelectedTarget
                  ? 'Select an application to enable sending.'
                  : 'No eligible push subscribers match this selection.'}
              </p>
            )}

            {unresolvedPlaceholders.length > 0 && (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#F59E0B]/60 bg-[#FFFBEB] px-3 py-2 text-[11px] font-medium text-[#92400E]">
                <span className="min-w-0 truncate">
                  Unfilled:{' '}
                  <strong className="font-mono">
                    {unresolvedPlaceholders.map((v) => `{{${v}}}`).join(', ')}
                  </strong>
                </span>
                {hasSuggestedUnresolvedDefaults ? (
                  <button
                    type="button"
                    onClick={fillSuggestedPlaceholders}
                    className="shrink-0 rounded-full bg-[#111318] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#272A34] cursor-pointer"
                  >
                    Auto-fill
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={scrollToUnresolvedPlaceholders}
                    className="shrink-0 font-semibold text-[#B45309] underline cursor-pointer"
                  >
                    Fill now
                  </button>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="mt-4 space-y-2.5">
              {deliveryTiming === 'now' ? (
                <Button
                  className="h-11 w-full"
                  loading={submitting}
                  disabled={
                    !hasPermission('campaigns:send') || estimating || !hasEligibleRecipients
                  }
                  onClick={() => handlePrimarySubmit('send')}
                >
                  <Send className="h-4 w-4" /> Send Notification <ArrowUpRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  className="h-11 w-full"
                  loading={submitting}
                  disabled={
                    !hasPermission('schedules:write') || estimating || !hasEligibleRecipients
                  }
                  onClick={() => handlePrimarySubmit('schedule')}
                >
                  <CalendarClock className="h-4 w-4" /> Schedule Notification{' '}
                  <ArrowUpRight className="h-4 w-4" />
                </Button>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  variant="secondary"
                  onClick={handleSaveDraft}
                  disabled={submitting || !hasSelectedTarget}
                >
                  <Save className="h-3.5 w-3.5" /> Save Draft
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void openTestModal()}
                  disabled={submitting || !hasPermission('campaigns:send') || !hasSelectedTarget}
                >
                  <FlaskConical className="h-3.5 w-3.5" /> Send Test
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Final Audience Confirmation Modal */}
      <Modal
        open={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        title={
          audienceMode === 'ALL_GAMES'
            ? 'Confirm Global Broadcast'
            : 'Confirm Notification Audience'
        }
        description="Verify the exact applications and backend-calculated eligible subscribers before delivery."
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div
            className={`flex items-start gap-2.5 rounded-2xl border p-4 text-xs ${
              audienceMode === 'ALL_GAMES'
                ? 'border-[#FDE8C0] bg-[#FFF8EB] text-[#92400E]'
                : 'border-[#DCE0FE] bg-[#F6F7FF] text-[#1E1B4B]'
            }`}
          >
            {audienceMode === 'ALL_GAMES' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" />
            )}
            <span>
              Sending <strong>{activeTypeMeta.label}</strong> (&ldquo;{title.trim()}&rdquo;) to{' '}
              <strong>{selectedAppsLabel}</strong> — estimated{' '}
              <strong>{formatNumber(estimatedRecipients)} eligible subscriber(s)</strong> (
              {platformSummaryLabel} · {summaryData?.geographicCoverage || 'Worldwide'}). Eligible
              recipients are revalidated on the server right before dispatch.
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl border border-[#ECEEF5] bg-[#FAFBFD] p-3">
              <p className="text-[11px] text-[#8E95A9]">Android</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#0E1117]">
                {formatNumber(summaryData?.androidSubscribers ?? 0)}
              </p>
            </div>
            <div className="rounded-2xl border border-[#ECEEF5] bg-[#FAFBFD] p-3">
              <p className="text-[11px] text-[#8E95A9]">iOS</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#0E1117]">
                {formatNumber(summaryData?.iosSubscribers ?? 0)}
              </p>
            </div>
            <div className="rounded-2xl border border-[#ECEEF5] bg-[#FAFBFD] p-3">
              <p className="text-[11px] text-[#8E95A9]">Excluded / Invalid</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#5D657A]">
                {formatNumber(
                  (summaryData?.excludedSubscribers ?? 0) +
                    (summaryData?.invalidSubscriptions ?? 0),
                )}
              </p>
            </div>
          </div>

          {estimate && estimate.affectedGames.length > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3.5">
              <div className="flex flex-wrap gap-1.5">
                {estimate.affectedGames.map((g) => (
                  <span
                    key={g.gameId}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#ECEEF5] bg-white px-3 py-1 text-xs text-[#0E1117]"
                  >
                    <CheckCircle2 className="h-3 w-3 text-[#15803D]" />
                    <span>{g.name}</span>
                    <span className="font-mono text-[11px] text-[#8E95A9]">
                      ({formatNumber(g.estimatedInstallations)})
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {audienceMode === 'ALL_GAMES' && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#E2E5F0] bg-white p-3.5 text-xs text-[#0E1117]">
              <input
                type="checkbox"
                checked={globalConfirmChecked}
                onChange={(e) => setGlobalConfirmChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#111318]"
              />
              <span>
                I explicitly confirm sending this notification to all{' '}
                <strong>{estimate?.affectedGames.length ?? eligibleGames.length} applications</strong>{' '}
                (global audience).
              </span>
            </label>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={audienceMode === 'ALL_GAMES' && !globalConfirmChecked}
              loading={submitting}
              onClick={() => void executeSendOrSchedule(confirmAction)}
            >
              {confirmAction === 'send'
                ? audienceMode === 'ALL_GAMES'
                  ? 'Confirm & Send Globally'
                  : 'Confirm & Send Now'
                : 'Confirm & Schedule'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Recent Notification History Snapshot directly on /send with Unified Date Filter */}
      <Card padding="p-0" className="mt-8 overflow-hidden">
        <div className="border-b border-[#F1F3F9] px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4F46E5]">
                <History className="h-4 w-4" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-[#0E1117]">
                  Recent Notification History ({formatNumber(recentHistoryTotal)})
                </h2>
                <p className="text-xs text-[#8E95A9]">
                  Campaigns sent in {formatDateRangeLabel(historyDateRange)} — click Details for full analytics or Duplicate to reuse.
                </p>
              </div>
            </div>
            <Link
              href={`/history?preset=${historyDateRange.preset}`}
              className="inline-flex items-center gap-1 rounded-full border border-[#ECEEF5] bg-[#FAFBFD] px-3.5 py-1.5 text-xs font-semibold text-[#0E1117] transition-colors hover:border-[#111318] hover:bg-[#111318] hover:text-white"
            >
              View Full History ({formatNumber(recentHistoryTotal)})
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <DateRangeFilterBar
            value={historyDateRange}
            onChange={setHistoryDateRange}
            idPrefix="send-history-date"
            className="mt-4 mb-0"
          />
        </div>
        {loadingRecentHistory && recentHistory.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-[#8E95A9]">
            Loading notification history...
          </div>
        ) : recentHistory.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-[#8E95A9]">
            No campaigns sent in {formatDateRangeLabel(historyDateRange)}. Select another date range to view past sends.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                <tr>
                  <th className="px-6 py-3">Campaign</th>
                  <th className="px-3 py-3">Application</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Sent</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Clicked</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Not Clicked</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Failed</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">CTR</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Sent At (IST)</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F9]">
                {recentHistory.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-[#F8F9FC]">
                    <td className="px-6 py-3">
                      <Link
                        href={`/history/${row.id}`}
                        className="font-semibold text-[#0E1117] hover:text-[#4F46E5]"
                      >
                        {row.name}
                      </Link>
                      <p className="max-w-xs truncate text-xs text-[#8E95A9]">{row.title}</p>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {row.targetGames.slice(0, 2).map((g) => (
                          <span
                            key={g.id}
                            className="rounded-full bg-[#F4F5FA] px-2.5 py-0.5 text-[11px] font-medium text-[#5D657A]"
                          >
                            {g.name}
                          </span>
                        ))}
                        {row.targetGames.length > 2 && (
                          <span className="rounded-full bg-[#EEF0FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#4F46E5]">
                            +{row.targetGames.length - 2}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                      {formatNumber(row.acceptedCount)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-[#15803D] tabular-nums">
                      {formatNumber(row.uniqueClickedCount)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-[#5D657A] tabular-nums">
                      {formatNumber(row.notClickedCount)}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                      <span className={row.failedCount > 0 ? 'font-semibold text-[#DC2626]' : 'text-[#9DA4B8]'}>
                        {formatNumber(row.failedCount)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-[#0E1117] tabular-nums">
                      {formatPercent(row.ctrPct)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-xs whitespace-nowrap text-[#5D657A] tabular-nums">
                      {formatIstDateTime(row.submittedAt || row.createdAt)}
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          href={`/history/${row.id}`}
                          className="inline-flex items-center gap-1 rounded-full border border-[#ECEEF5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0E1117] transition-colors hover:border-[#111318] hover:bg-[#111318] hover:text-white"
                        >
                          <Eye className="h-3 w-3" /> Details
                        </Link>
                        <button
                          type="button"
                          title="Duplicate into composer"
                          onClick={() => void applyDuplicateCampaign(row.id)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#ECEEF5] bg-white text-[#5D657A] transition-colors hover:border-[#8B92F6] hover:bg-[#EEF0FF] hover:text-[#4F46E5] cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Send Test Device Picker Modal */}
      <Modal
        open={testModalOpen}
        onClose={() => setTestModalOpen(false)}
        title="Send Test Notification"
        description="Choose a registered active device to verify notification formatting before sending to all players."
      >
        {loadingTestDevices ? (
          <p className="py-6 text-center text-sm text-[#8E95A9]">Loading registered devices...</p>
        ) : testDevices.length === 0 ? (
          <div className="space-y-3 py-4 text-center">
            <Smartphone className="mx-auto h-8 w-8 text-[#9DA4B8]" />
            <p className="text-sm font-semibold text-[#0E1117]">No registered test devices yet</p>
            <p className="text-xs text-[#8E95A9]">
              Once a game build registers a physical test device, it will appear here for safe
              one-device previews.
            </p>
            <Button variant="secondary" size="sm" onClick={() => setTestModalOpen(false)}>
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {testDevices.map((d) => (
                <label
                  key={d.id}
                  className={`flex cursor-pointer items-center justify-between rounded-2xl border p-3.5 text-xs transition-all ${
                    selectedTestDeviceId === d.id
                      ? 'border-[#8B92F6] bg-[#F6F7FF] ring-1 ring-[#E4E6FE]'
                      : 'border-[#ECEEF5] bg-white hover:border-[#D5DAE8]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="radio"
                      name="test-device"
                      checked={selectedTestDeviceId === d.id}
                      onChange={() => setSelectedTestDeviceId(d.id)}
                      className="accent-[#111318]"
                    />
                    <div>
                      <p className="font-semibold text-[#0E1117]">
                        {d.game.name} · {d.deviceModel || 'Mobile Device'}
                      </p>
                      <p className="font-mono text-[11px] text-[#8E95A9]">
                        {d.fcmTokenMasked} · v{d.appVersion}
                      </p>
                    </div>
                  </div>
                  <StatusBadge status={d.tokenStatus} />
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setTestModalOpen(false)}>
                Cancel
              </Button>
              <Button
                loading={sendingTest}
                disabled={!selectedTestDeviceId}
                onClick={() => void handleSendTest()}
              >
                Send Test Now
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function SendNotificationPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[#8E95A9]">Loading composer...</div>}>
      <SendComposerContent />
    </Suspense>
  );
}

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
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  MessageSquareText,
  Plus,
  Save,
  Search,
  Send,
  Smartphone,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  isSafeClickUrl,
  isSafePublicHttpsUrl,
  renderTemplateString,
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

type TargetMode =
  | 'SINGLE_GAME'
  | 'SELECTED_GAMES'
  | 'ALL_GAMES'
  | 'SPECIFIC_DEVICES'
  | 'TOPIC'
  | 'SEGMENT';

interface KvPair {
  key: string;
  value: string;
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

  // Catalog data
  const [games, setGames] = useState<GameListItem[]>([]);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [recentHistory, setRecentHistory] = useState<NotificationHistoryItem[]>([]);
  const [recentHistoryTotal, setRecentHistoryTotal] = useState(0);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  // Target state
  const [targetMode, setTargetMode] = useState<TargetMode>('SINGLE_GAME');
  const [selectedGameIds, setSelectedGameIds] = useState<string[]>([]);
  const [topicSuffix, setTopicSuffix] = useState('announcements');
  const [segPlatform, setSegPlatform] = useState('');
  const [segAppVersion, setSegAppVersion] = useState('');
  const [segLocale, setSegLocale] = useState('');
  const [segCountry, setSegCountry] = useState('');
  const [segPermission, setSegPermission] = useState('');
  const [segActiveDays, setSegActiveDays] = useState('');

  // Specific Users (devices) targeting state
  const [specificDevices, setSpecificDevices] = useState<InstallationItem[]>([]);
  const [loadingSpecificDevices, setLoadingSpecificDevices] = useState(false);
  const [specificGameFilter, setSpecificGameFilter] = useState('');
  const [specificDeviceSearch, setSpecificDeviceSearch] = useState('');
  const [selectedInstallationIds, setSelectedInstallationIds] = useState<string[]>([]);

  // Live audience estimate
  const [estimate, setEstimate] = useState<TargetEstimateResponse | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);

  // Template selector
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateVars, setTemplateVars] = useState<Record<string, string>>({});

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

  // Action states & modals
  const [submitting, setSubmitting] = useState(false);
  const [allGamesModalOpen, setAllGamesModalOpen] = useState(false);
  const [allGamesChecked, setAllGamesChecked] = useState(false);
  const [pendingAction, setPendingAction] = useState<'send' | 'schedule'>('send');

  // Test push modal
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testDevices, setTestDevices] = useState<InstallationItem[]>([]);
  const [loadingTestDevices, setLoadingTestDevices] = useState(false);
  const [selectedTestDeviceId, setSelectedTestDeviceId] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const loadRecentHistory = useCallback(() => {
    apiFetch<NotificationHistoryResponse>('/analytics/history?preset=all&page=1&limit=5')
      .then((res) => {
        setRecentHistory(res.items || []);
        setRecentHistoryTotal(res.pagination?.total ?? 0);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadRecentHistory();
  }, [loadRecentHistory]);

  const applyDuplicateCampaign = useCallback(
    async (campaignId: string, eligibleList: GameListItem[]) => {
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
        const eligibleIds = new Set(eligibleList.map((g) => g.id));
        const targetIds = src.targets.map((t) => t.game.id).filter((id) => eligibleIds.has(id));
        if (src.targetMode === 'ALL_GAMES') {
          setTargetMode('ALL_GAMES');
        } else if (targetIds.length > 1) {
          setTargetMode('SELECTED_GAMES');
          setSelectedGameIds(targetIds);
        } else if (targetIds.length === 1) {
          setTargetMode('SINGLE_GAME');
          setSelectedGameIds(targetIds);
        }
        pushToast({
          type: 'info',
          title: 'Campaign duplicated',
          message: `Loaded content from "${src.name}". Review and send when ready.`,
        });
      } catch {
        pushToast({
          type: 'error',
          title: 'Could not duplicate campaign',
          message: 'Unable to load the selected campaign.',
        });
      }
    },
    [pushToast],
  );

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: GameListItem[] }>('/games?limit=100'),
      apiFetch<{ items: TemplateItem[] }>('/templates?limit=100'),
    ])
      .then(([gRes, tRes]) => {
        setGames(gRes.items);
        setTemplates(tRes.items);
        const eligible = gRes.items.filter((g) => g.targetingEnabled);
        if (duplicateFromId) {
          void applyDuplicateCampaign(duplicateFromId, eligible);
          return;
        }
        if (preselectedGameId && eligible.some((g) => g.id === preselectedGameId)) {
          setTargetMode('SINGLE_GAME');
          setSelectedGameIds([preselectedGameId]);
        } else if (eligible.length > 0) {
          setSelectedGameIds([eligible[0].id]);
        }
        if (preselectedTemplateId) {
          const tpl = tRes.items.find((t) => t.id === preselectedTemplateId);
          if (tpl) {
            setSelectedTemplateId(tpl.id);
            setNotificationType(inferTemplateNotificationType(tpl));
            setTitle(tpl.title);
            setBody(tpl.body);
            setLanguage(tpl.language);
            setImageUrl(tpl.imageUrl || '');
            setClickUrl(tpl.clickUrl || tpl.deepLink || '');
            setCampaignName(`${tpl.name} Campaign`);
          }
        }
      })
      .catch(() => {
        pushToast({ type: 'error', title: 'Load error', message: 'Could not load games or templates.' });
      })
      .finally(() => setLoadingCatalog(false));
  }, [preselectedGameId, preselectedTemplateId, duplicateFromId, applyDuplicateCampaign, pushToast]);

  const eligibleGames = useMemo(() => games.filter((g) => g.targetingEnabled), [games]);
  const eligibleGameIdSet = useMemo(() => new Set(eligibleGames.map((g) => g.id)), [eligibleGames]);
  const disabledGames = useMemo(() => games.filter((g) => !g.targetingEnabled), [games]);
  const activeSingleGame = useMemo(
    () => eligibleGames.find((g) => g.id === selectedGameIds[0]) || null,
    [eligibleGames, selectedGameIds],
  );

  useEffect(() => {
    if (targetMode !== 'SPECIFIC_DEVICES') return;
    let cancelled = false;
    setLoadingSpecificDevices(true);
    const qs = new URLSearchParams({ limit: '100', status: 'ACTIVE', tokenStatus: 'VALID' });
    if (specificGameFilter) qs.set('gameId', specificGameFilter);
    apiFetch<{ items: InstallationItem[] }>(`/installations?${qs.toString()}`)
      .then((res) => {
        if (cancelled) return;
        const eligibleOnly = res.items.filter((d) => eligibleGameIdSet.has(d.gameId));
        setSpecificDevices(eligibleOnly);
      })
      .catch(() => {
        if (!cancelled) setSpecificDevices([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSpecificDevices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [targetMode, specificGameFilter, eligibleGameIdSet]);

  const filteredSpecificDevices = useMemo(() => {
    const q = specificDeviceSearch.trim().toLowerCase();
    if (!q) return specificDevices;
    return specificDevices.filter(
      (d) =>
        d.game.name.toLowerCase().includes(q) ||
        (d.deviceModel || '').toLowerCase().includes(q) ||
        d.appVersion.toLowerCase().includes(q) ||
        d.fcmTokenMasked.toLowerCase().includes(q) ||
        d.installationUuid.toLowerCase().includes(q),
    );
  }, [specificDevices, specificDeviceSearch]);

  const computedTopicName = useMemo(() => {
    if (targetMode !== 'TOPIC' || !activeSingleGame) return undefined;
    const cleanSuffix = topicSuffix
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_');
    return `ess_game_${activeSingleGame.slug}_${cleanSuffix || 'announcements'}`;
  }, [targetMode, activeSingleGame, topicSuffix]);

  const computedSegmentFilter = useMemo(() => {
    if (targetMode !== 'SEGMENT') return undefined;
    const out: Record<string, string | number> = {};
    if (segPlatform) out.platform = segPlatform;
    if (segAppVersion.trim()) out.appVersion = segAppVersion.trim();
    if (segLocale.trim()) out.locale = segLocale.trim();
    if (segCountry.trim().length === 2) out.countryCode = segCountry.trim().toUpperCase();
    if (segPermission) out.permissionStatus = segPermission;
    if (segActiveDays && Number(segActiveDays) > 0) out.activeWithinDays = Number(segActiveDays);
    return Object.keys(out).length > 0 ? out : undefined;
  }, [targetMode, segPlatform, segAppVersion, segLocale, segCountry, segPermission, segActiveDays]);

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
    if (targetMode === 'SPECIFIC_DEVICES') {
      if (selectedInstallationIds.length === 0) {
        setEstimate(null);
        setEstimateError('Select at least one active player device to target.');
        return;
      }
    } else if (targetMode !== 'ALL_GAMES' && selectedGameIds.length === 0) {
      setEstimate(null);
      setEstimateError('Select at least one eligible game to estimate audience.');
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
            targetMode,
            gameIds:
              targetMode === 'ALL_GAMES' || targetMode === 'SPECIFIC_DEVICES'
                ? undefined
                : selectedGameIds,
            targetInstallationIds:
              targetMode === 'SPECIFIC_DEVICES' ? selectedInstallationIds : undefined,
            topicName: computedTopicName,
            segmentFilter: computedSegmentFilter,
          },
        });
        setEstimate(res);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setEstimate(null);
          setEstimateError(err instanceof ApiError ? err.message : 'Unable to estimate audience.');
        }
      } finally {
        setEstimating(false);
      }
    }, 260);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    loadingCatalog,
    targetMode,
    selectedGameIds,
    selectedInstallationIds,
    computedTopicName,
    computedSegmentFilter,
  ]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId],
  );

  const applyTemplate = () => {
    if (!selectedTemplate) return;
    const inferredType = inferTemplateNotificationType(selectedTemplate);
    setNotificationType(inferredType);
    setTitle(renderTemplateString(selectedTemplate.title, templateVars));
    setBody(renderTemplateString(selectedTemplate.body, templateVars));
    setLanguage(selectedTemplate.language);
    setImageUrl(selectedTemplate.imageUrl || '');
    setClickUrl(selectedTemplate.clickUrl || selectedTemplate.deepLink || '');
    if (!campaignName.trim()) setCampaignName(`${selectedTemplate.name} Campaign`);
    const payloadEntries = Object.entries(selectedTemplate.customPayloadJson || {}).map(([k, v]) => ({
      key: k,
      value: String(v),
    }));
    if (payloadEntries.length > 0) setCustomDataPairs(payloadEntries);
    pushToast({ type: 'info', title: 'Template applied', message: 'Review preview before sending.' });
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

  const validateComposer = useCallback((): string | null => {
    if (!campaignName.trim() || campaignName.trim().length < 2) {
      return 'Enter a campaign name (at least 2 characters).';
    }
    if (!title.trim()) return 'Enter a notification title.';
    if (!body.trim()) return 'Enter a notification message body.';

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

    if (targetMode === 'SPECIFIC_DEVICES') {
      if (selectedInstallationIds.length === 0) {
        return 'Select at least one active device in Specific Users targeting.';
      }
    } else if (targetMode !== 'ALL_GAMES' && selectedGameIds.length === 0) {
      return 'Select at least one target game.';
    }

    if (estimateError) return estimateError;
    return null;
  }, [
    campaignName,
    title,
    body,
    notificationType,
    imageUrlTrimmed,
    clickUrlTrimmed,
    targetMode,
    selectedInstallationIds.length,
    selectedGameIds.length,
    estimateError,
  ]);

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
        clickUrl: includeClick ? clickUrlTrimmed : undefined,
        deepLink: includeClick ? clickUrlTrimmed : undefined,
        customData: buildCustomDataObject(),
        language,
        priority,
        targetMode,
        gameIds:
          targetMode === 'ALL_GAMES' || targetMode === 'SPECIFIC_DEVICES'
            ? undefined
            : selectedGameIds,
        targetInstallationIds:
          targetMode === 'SPECIFIC_DEVICES' ? selectedInstallationIds : undefined,
        topicName: computedTopicName,
        segmentFilter: computedSegmentFilter,
      },
    });
  };

  const handleSaveDraft = async () => {
    const errMsg = validateComposer();
    if (errMsg) {
      pushToast({ type: 'error', title: 'Missing or invalid fields', message: errMsg });
      return;
    }
    setSubmitting(true);
    try {
      const created = await createDraftCampaign();
      pushToast({ type: 'success', title: 'Draft saved', message: `${created.name} saved to Campaigns.` });
      router.push(`/campaigns/${created.id}`);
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

  const executeSendOrSchedule = async (action: 'send' | 'schedule', confirmAllGames: boolean) => {
    if (action === 'schedule' && !scheduledIsoUtc) {
      pushToast({ type: 'error', title: 'Schedule time required', message: 'Pick a future date and time in IST.' });
      return;
    }
    setSubmitting(true);
    try {
      const created = await createDraftCampaign();
      if (action === 'send') {
        await apiFetch(`/campaigns/${created.id}/send`, {
          method: 'POST',
          body: { confirmAllGames },
        });
        pushToast({
          type: 'success',
          title: 'Campaign submitted',
          message: 'Delivery has started. Inspect live results in Campaign Detail.',
        });
        router.push(`/campaigns/${created.id}`);
      } else {
        await apiFetch('/schedules', {
          method: 'POST',
          body: {
            campaignId: created.id,
            scheduledForUtc: scheduledIsoUtc,
            displayTimezone: 'Asia/Kolkata',
            confirmAllGames,
          },
        });
        pushToast({
          type: 'success',
          title: 'Campaign scheduled',
          message: `Scheduled for ${formatIstDateTime(scheduledIsoUtc)}.`,
        });
        router.push('/scheduled');
      }
      setAllGamesModalOpen(false);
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
    const errMsg = validateComposer();
    if (errMsg) {
      pushToast({ type: 'error', title: 'Cannot continue', message: errMsg });
      return;
    }
    if (action === 'schedule' && !scheduledIsoUtc) {
      pushToast({ type: 'error', title: 'Schedule time required', message: 'Select a future date and time.' });
      return;
    }
    if (targetMode === 'ALL_GAMES') {
      setPendingAction(action);
      setAllGamesChecked(false);
      setAllGamesModalOpen(true);
      return;
    }
    void executeSendOrSchedule(action, false);
  };

  const openTestModal = useCallback(async () => {
    const errMsg = validateComposer();
    if (errMsg) {
      pushToast({ type: 'error', title: 'Complete content first', message: errMsg });
      return;
    }
    setTestModalOpen(true);
    setLoadingTestDevices(true);
    try {
      const qs = new URLSearchParams({ limit: '25', status: 'ACTIVE', tokenStatus: 'VALID' });
      if (targetMode !== 'ALL_GAMES' && targetMode !== 'SPECIFIC_DEVICES' && selectedGameIds.length === 1) {
        qs.set('gameId', selectedGameIds[0]);
      }
      const res = await apiFetch<{ items: InstallationItem[] }>(`/installations?${qs.toString()}`);
      setTestDevices(res.items);
      if (targetMode === 'SPECIFIC_DEVICES' && selectedInstallationIds.length > 0) {
        setSelectedTestDeviceId(selectedInstallationIds[0]);
      } else if (res.items.length > 0) {
        setSelectedTestDeviceId(res.items[0].id);
      }
    } catch {
      setTestDevices([]);
    } finally {
      setLoadingTestDevices(false);
    }
  }, [validateComposer, targetMode, selectedGameIds, selectedInstallationIds, pushToast]);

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

  const toggleMultiGame = (gameId: string) => {
    setSelectedGameIds((prev) =>
      prev.includes(gameId) ? prev.filter((id) => id !== gameId) : [...prev, gameId],
    );
  };

  const toggleInstallationSelection = (installationId: string) => {
    setSelectedInstallationIds((prev) =>
      prev.includes(installationId)
        ? prev.filter((id) => id !== installationId)
        : prev.length < 500
          ? [...prev, installationId]
          : prev,
    );
  };

  const previewGameName =
    targetMode === 'ALL_GAMES'
      ? `All Eligible Games (${eligibleGames.length})`
      : targetMode === 'SPECIFIC_DEVICES'
        ? selectedInstallationIds.length === 1
          ? specificDevices.find((d) => d.id === selectedInstallationIds[0])?.game.name ||
            'Selected Device'
          : `Specific Players (${selectedInstallationIds.length})`
        : activeSingleGame?.name || 'Selected Game';

  const activeTypeMeta =
    NOTIFICATION_TYPE_OPTIONS.find((opt) => opt.key === notificationType) ||
    NOTIFICATION_TYPE_OPTIONS[0];

  const showImageField = notificationType === 'IMAGE' || notificationType === 'IMAGE_URL';
  const showClickUrlField = notificationType === 'IMAGE_URL';

  return (
    <div>
      <PageHeader
        title="Send Notification"
        subtitle="Send Normal Text, Image, or Image + Clickable URL notifications to one game, multiple games, specific users, or all eligible games."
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
          {/* 1. Target Audience */}
          <Card>
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4F46E5]">
                  <Users className="h-4 w-4" />
                </span>
                <h2 className="font-display text-base font-bold text-[#0E1117]">
                  1. Target Audience
                </h2>
              </div>
              <span className="rounded-full bg-[#F4F5FA] px-3 py-1 text-[11px] font-medium text-[#5D657A]">
                Strict per-game isolation
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#F4F5FA] p-1.5 sm:grid-cols-3 lg:grid-cols-6">
              {(
                [
                  { key: 'SINGLE_GAME', label: 'One Game' },
                  { key: 'SELECTED_GAMES', label: 'Multiple Games' },
                  { key: 'ALL_GAMES', label: 'All Games' },
                  { key: 'SPECIFIC_DEVICES', label: 'Specific Users' },
                  { key: 'TOPIC', label: 'Game Topic' },
                  { key: 'SEGMENT', label: 'Segment' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.key}
                  type="button"
                  onClick={() => {
                    setTargetMode(mode.key);
                    if (
                      (mode.key === 'SINGLE_GAME' || mode.key === 'TOPIC') &&
                      selectedGameIds.length !== 1 &&
                      eligibleGames.length > 0
                    ) {
                      setSelectedGameIds([eligibleGames[0].id]);
                    }
                  }}
                  className={`rounded-xl px-2.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    targetMode === mode.key
                      ? 'bg-white text-[#0E1117] shadow-[0_2px_8px_rgba(15,23,42,0.07)]'
                      : 'text-[#5D657A] hover:text-[#0E1117]'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {/* Target-Specific Controls */}
            <div className="mt-4">
              {(targetMode === 'SINGLE_GAME' || targetMode === 'TOPIC') && (
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="send-select-game"
                      className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
                    >
                      Select Game
                    </label>
                    <select
                      id="send-select-game"
                      name="targetGameId"
                      value={selectedGameIds[0] || ''}
                      onChange={(e) => setSelectedGameIds(e.target.value ? [e.target.value] : [])}
                      className={INPUT_CLS}
                    >
                      {eligibleGames.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({formatNumber(g.activeTokens ?? g.activeTokenCount ?? 0)} active)
                        </option>
                      ))}
                    </select>
                  </div>
                  {targetMode === 'TOPIC' && (
                    <div>
                      <label
                        htmlFor="send-topic-suffix"
                        className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
                      >
                        Game Topic Suffix
                      </label>
                      <div className="flex h-10 overflow-hidden rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] focus-within:border-[#8B92F6] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#EEF0FF]">
                        <span className="flex items-center bg-[#F4F5FA] px-3 font-mono text-[11px] text-[#5D657A]">
                          {`ess_game_${activeSingleGame?.slug || 'game'}_`}
                        </span>
                        <input
                          id="send-topic-suffix"
                          name="topicSuffix"
                          value={topicSuffix}
                          onChange={(e) => setTopicSuffix(e.target.value)}
                          placeholder="announcements"
                          className="w-full bg-transparent px-3 font-mono text-xs text-[#0E1117]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(targetMode === 'SELECTED_GAMES' || targetMode === 'SEGMENT') && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#5D657A]">
                      Choose Eligible Games ({selectedGameIds.length} selected)
                    </span>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedGameIds(eligibleGames.map((g) => g.id))}
                        className="text-xs font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedGameIds([])}
                        className="text-xs font-medium text-[#8E95A9] hover:text-[#0E1117] cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="grid max-h-52 grid-cols-1 gap-2 overflow-y-auto rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3 sm:grid-cols-2">
                    {eligibleGames.map((g) => {
                      const checked = selectedGameIds.includes(g.id);
                      return (
                        <label
                          key={g.id}
                          className={`flex cursor-pointer items-center justify-between rounded-2xl border px-3.5 py-2.5 text-xs transition-all ${
                            checked
                              ? 'border-[#8B92F6] bg-[#F6F7FF] text-[#0E1117] ring-1 ring-[#E4E6FE]'
                              : 'border-[#ECEEF5] bg-white text-[#5D657A] hover:border-[#D5DAE8]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 truncate">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleMultiGame(g.id)}
                              className="h-3.5 w-3.5 accent-[#111318]"
                            />
                            <span className="truncate font-medium">{g.name}</span>
                          </span>
                          <span className="font-mono text-[11px] text-[#8E95A9] tabular-nums">
                            {formatNumber(g.activeTokens ?? g.activeTokenCount ?? 0)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {targetMode === 'SPECIFIC_DEVICES' && (
                <div className="rounded-[20px] border border-[#ECEEF5] bg-[#FAFBFD] p-4">
                  <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-xs font-semibold text-[#0E1117]">
                      Select Specific Registered Devices ({selectedInstallationIds.length} selected)
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedInstallationIds((prev) =>
                            Array.from(
                              new Set([...prev, ...filteredSpecificDevices.map((d) => d.id)]),
                            ).slice(0, 500),
                          )
                        }
                        className="text-xs font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                      >
                        Select Visible
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedInstallationIds([])}
                        className="text-xs font-medium text-[#8E95A9] hover:text-[#0E1117] cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#8E95A9]" />
                      <input
                        value={specificDeviceSearch}
                        onChange={(e) => setSpecificDeviceSearch(e.target.value)}
                        placeholder="Search by device model, game, or version..."
                        className="h-9 w-full rounded-full border border-[#E2E5F0] bg-white pr-3 pl-9 text-xs text-[#0E1117] focus:border-[#8B92F6] focus:ring-2 focus:ring-[#EEF0FF]"
                      />
                    </div>
                    <select
                      aria-label="Filter devices by game"
                      value={specificGameFilter}
                      onChange={(e) => setSpecificGameFilter(e.target.value)}
                      className={INPUT_SM_CLS}
                    >
                      <option value="">All Targeting-Enabled Games</option>
                      {eligibleGames.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({formatNumber(g.activeTokens ?? g.activeTokenCount ?? 0)} active)
                        </option>
                      ))}
                    </select>
                  </div>

                  {loadingSpecificDevices ? (
                    <p className="py-5 text-center text-xs text-[#8E95A9]">
                      Loading active registered player devices...
                    </p>
                  ) : filteredSpecificDevices.length === 0 ? (
                    <p className="py-5 text-center text-xs text-[#8E95A9]">
                      No active devices match this filter yet.
                    </p>
                  ) : (
                    <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                      {filteredSpecificDevices.map((d) => {
                        const checked = selectedInstallationIds.includes(d.id);
                        return (
                          <label
                            key={d.id}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs transition-all ${
                              checked
                                ? 'border-[#8B92F6] bg-[#F6F7FF] text-[#0E1117] ring-1 ring-[#E4E6FE]'
                                : 'border-[#ECEEF5] bg-white text-[#5D657A] hover:border-[#D5DAE8]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleInstallationSelection(d.id)}
                                className="h-3.5 w-3.5 shrink-0 accent-[#111318]"
                              />
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-[#0E1117]">
                                  {d.game.name} · {d.deviceModel || 'Mobile Device'}
                                </p>
                                <p className="truncate font-mono text-[11px] text-[#8E95A9]">
                                  {d.fcmTokenMasked} · v{d.appVersion}
                                </p>
                              </div>
                            </div>
                            <StatusBadge status={d.permissionStatus} />
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {targetMode === 'SEGMENT' && (
                <div className="mt-4 grid grid-cols-1 gap-3.5 rounded-[20px] border border-[#ECEEF5] bg-[#FAFBFD] p-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="send-seg-platform"
                      className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
                    >
                      Platform
                    </label>
                    <select
                      id="send-seg-platform"
                      name="segmentPlatform"
                      value={segPlatform}
                      onChange={(e) => setSegPlatform(e.target.value)}
                      className={INPUT_SM_CLS}
                    >
                      <option value="">All Platforms (Android &amp; iOS)</option>
                      <option value="ANDROID">Android Only</option>
                      <option value="IOS">iOS Only</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="send-seg-appver"
                      className="mb-1.5 block text-xs font-semibold text-[#5D657A]"
                    >
                      App Version
                    </label>
                    <input
                      id="send-seg-appver"
                      name="segmentAppVersion"
                      value={segAppVersion}
                      onChange={(e) => setSegAppVersion(e.target.value)}
                      placeholder="e.g. 2.2.5"
                      className={INPUT_SM_CLS}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Locale</label>
                    <input
                      value={segLocale}
                      onChange={(e) => setSegLocale(e.target.value)}
                      placeholder="e.g. en-IN or hi-IN"
                      className={INPUT_SM_CLS}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                      Country (2-letter)
                    </label>
                    <input
                      maxLength={2}
                      value={segCountry}
                      onChange={(e) => setSegCountry(e.target.value)}
                      placeholder="IN"
                      className={`${INPUT_SM_CLS} uppercase`}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                      Permission Status
                    </label>
                    <select
                      value={segPermission}
                      onChange={(e) => setSegPermission(e.target.value)}
                      className={INPUT_SM_CLS}
                    >
                      <option value="">Any</option>
                      <option value="GRANTED">Granted</option>
                      <option value="DENIED">Denied</option>
                      <option value="UNKNOWN">Unknown</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                      Active Within (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={segActiveDays}
                      onChange={(e) => setSegActiveDays(e.target.value)}
                      placeholder="e.g. 7"
                      className={INPUT_SM_CLS}
                    />
                  </div>
                </div>
              )}

              {targetMode === 'ALL_GAMES' && (
                <div className="rounded-[20px] border border-[#FDE8C0] bg-[#FFF8EB] p-4 text-xs text-[#92400E]">
                  <p className="font-semibold">
                    All-Games Broadcast covers {eligibleGames.length} targeting-enabled titles.
                  </p>
                  <p className="mt-1 leading-relaxed">
                    {disabledGames.length} paused/draft games (
                    {disabledGames.map((d) => d.name).join(', ')}) are automatically excluded. You
                    will review the full affected game list in a confirmation modal before sending.
                  </p>
                </div>
              )}
            </div>

            {/* Live Audience Estimate Banner */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-[#DCE0FE] bg-[#F6F7FF] px-5 py-3.5">
              <div>
                <p className="text-xs font-semibold text-[#0E1117]">Estimated Target Audience</p>
                {estimateError ? (
                  <p className="mt-0.5 text-xs text-[#DC2626]">{estimateError}</p>
                ) : (
                  <p className="mt-0.5 text-xs text-[#4F46E5]">
                    {estimating
                      ? 'Calculating verified eligible installations...'
                      : `${estimate?.affectedGames.length || 0} game(s) verified`}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="font-display text-2xl leading-none font-bold text-[#0E1117] tabular-nums">
                  {estimating ? '…' : formatNumber(estimate?.totalEstimatedInstallations ?? 0)}
                </p>
                <p className="mt-1 text-[11px] font-medium text-[#5D657A]">eligible installations</p>
              </div>
            </div>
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
                  setSelectedTemplateId(e.target.value);
                  setTemplateVars({});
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
                  Apply to Composer
                </Button>
              )}
            </div>

            {selectedTemplate && selectedTemplate.variablesSchemaJson.length > 0 && (
              <div className="mt-3.5 grid grid-cols-1 gap-3 rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-4 sm:grid-cols-2">
                {selectedTemplate.variablesSchemaJson.map((varName) => (
                  <div key={varName}>
                    <label className="mb-1 block font-mono text-[11px] font-semibold text-[#5D657A]">
                      {`{{${varName}}}`}
                    </label>
                    <input
                      value={templateVars[varName] || ''}
                      onChange={(e) =>
                        setTemplateVars((prev) => ({ ...prev, [varName]: e.target.value }))
                      }
                      placeholder={`Value for ${varName}`}
                      className={INPUT_SM_CLS}
                    />
                  </div>
                ))}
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
                  onChange={(e) => setTitle(e.target.value)}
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
                  onChange={(e) => setBody(e.target.value)}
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
              <span className="text-[#8E95A9]">Estimated Reach</span>
              <span className="font-display text-lg font-bold text-[#0E1117] tabular-nums">
                {estimating ? '…' : formatNumber(estimate?.totalEstimatedInstallations ?? 0)}
              </span>
            </div>

            {/* Action Buttons */}
            <div className="mt-4 space-y-2.5">
              {deliveryTiming === 'now' ? (
                <Button
                  className="h-11 w-full"
                  loading={submitting}
                  disabled={!hasPermission('campaigns:send')}
                  onClick={() => handlePrimarySubmit('send')}
                >
                  <Send className="h-4 w-4" /> Send Immediately <ArrowUpRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button
                  className="h-11 w-full"
                  loading={submitting}
                  disabled={!hasPermission('schedules:write')}
                  onClick={() => handlePrimarySubmit('schedule')}
                >
                  <CalendarClock className="h-4 w-4" /> Schedule Campaign{' '}
                  <ArrowUpRight className="h-4 w-4" />
                </Button>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <Button variant="secondary" onClick={handleSaveDraft} disabled={submitting}>
                  <Save className="h-3.5 w-3.5" /> Save Draft
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void openTestModal()}
                  disabled={submitting || !hasPermission('campaigns:send')}
                >
                  <FlaskConical className="h-3.5 w-3.5" /> Send Test
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Mandatory All-Games Confirmation Modal */}
      <Modal
        open={allGamesModalOpen}
        onClose={() => setAllGamesModalOpen(false)}
        title="Confirm All-Games Broadcast"
        description="Review every affected game and estimated installation count before proceeding."
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#FDE8C0] bg-[#FFF8EB] p-4 text-xs text-[#92400E]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              This <strong>{activeTypeMeta.label}</strong> campaign will target{' '}
              <strong>{estimate?.affectedGames.length ?? 0} games</strong> and an estimated{' '}
              <strong>{formatNumber(estimate?.totalEstimatedInstallations ?? 0)} installations</strong>.
            </span>
          </div>

          <div className="max-h-52 overflow-y-auto rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-3.5">
            <div className="flex flex-wrap gap-1.5">
              {estimate?.affectedGames.map((g) => (
                <span
                  key={g.gameId}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#ECEEF5] bg-white px-3 py-1 text-xs text-[#0E1117]"
                >
                  <CheckCircle2 className="h-3 w-3 text-[#15803D]" />
                  {g.name}
                  <span className="font-mono text-[11px] text-[#8E95A9]">
                    ({formatNumber(g.estimatedInstallations)})
                  </span>
                </span>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#E2E5F0] bg-white p-3.5 text-xs text-[#0E1117]">
            <input
              type="checkbox"
              checked={allGamesChecked}
              onChange={(e) => setAllGamesChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#111318]"
            />
            <span>
              I confirm I have reviewed the affected games list and want to{' '}
              {pendingAction === 'send' ? 'send this notification now' : 'schedule this campaign'}.
            </span>
          </label>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAllGamesModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!allGamesChecked}
              loading={submitting}
              onClick={() => void executeSendOrSchedule(pendingAction, true)}
            >
              {pendingAction === 'send' ? 'Confirm & Send to All Games' : 'Confirm & Schedule'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Recent Notification History Snapshot directly on /send */}
      {recentHistory.length > 0 && (
        <Card padding="p-0" className="mt-8 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F1F3F9] px-6 py-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF0FF] text-[#4F46E5]">
                <History className="h-4 w-4" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-[#0E1117]">
                  Recent Notification History
                </h2>
                <p className="text-xs text-[#8E95A9]">
                  Latest campaigns sent across your applications — click Details for full analytics or Duplicate to reuse.
                </p>
              </div>
            </div>
            <Link
              href="/history"
              className="inline-flex items-center gap-1 rounded-full border border-[#ECEEF5] bg-[#FAFBFD] px-3.5 py-1.5 text-xs font-semibold text-[#0E1117] transition-colors hover:border-[#111318] hover:bg-[#111318] hover:text-white"
            >
              View Full History ({formatNumber(recentHistoryTotal)})
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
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
                          onClick={() => void applyDuplicateCampaign(row.id, eligibleGames)}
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
        </Card>
      )}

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

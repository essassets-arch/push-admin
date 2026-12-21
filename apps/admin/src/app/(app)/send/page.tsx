'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Layers,
  Plus,
  Save,
  Send,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { renderTemplateString } from '@ess-push/shared';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  Modal,
  PageHeader,
  StatusBadge,
  useToast,
} from '@/components/ui/Primitives';
import { ApiError, apiFetch } from '@/lib/api-client';
import { formatIstDateTime, formatNumber, formatUtcDateTime, languageLabel } from '@/lib/format';
import type {
  GameListItem,
  InstallationItem,
  TargetEstimateResponse,
  TemplateItem,
} from '@/lib/types';

type TargetMode = 'SINGLE_GAME' | 'SELECTED_GAMES' | 'ALL_GAMES' | 'TOPIC' | 'SEGMENT';

interface KvPair {
  key: string;
  value: string;
}

function SendComposerContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();

  const preselectedGameId = searchParams.get('gameId');
  const preselectedTemplateId = searchParams.get('templateId');

  // Catalog data
  const [games, setGames] = useState<GameListItem[]>([]);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  // Target state
  const [targetMode, setTargetMode] = useState<TargetMode>('SINGLE_GAME');
  const [selectedGameIds, setSelectedGameIds] = useState<string[]>([]);
  const [topicSuffix, setTopicSuffix] = useState('announcements');
  const [segAppVersion, setSegAppVersion] = useState('');
  const [segLocale, setSegLocale] = useState('');
  const [segCountry, setSegCountry] = useState('');
  const [segPermission, setSegPermission] = useState('');
  const [segActiveDays, setSegActiveDays] = useState('');

  // Live audience estimate
  const [estimate, setEstimate] = useState<TargetEstimateResponse | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);

  // Template selector
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateVars, setTemplateVars] = useState<Record<string, string>>({});

  // Notification content
  const [campaignName, setCampaignName] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [category, setCategory] = useState('general');
  const [deepLink, setDeepLink] = useState('');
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

  useEffect(() => {
    Promise.all([
      apiFetch<{ items: GameListItem[] }>('/games?limit=100'),
      apiFetch<{ items: TemplateItem[] }>('/templates?limit=100'),
    ])
      .then(([gRes, tRes]) => {
        setGames(gRes.items);
        setTemplates(tRes.items);
        const eligible = gRes.items.filter((g) => g.targetingEnabled);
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
            setTitle(tpl.title);
            setBody(tpl.body);
            setLanguage(tpl.language);
            setImageUrl(tpl.imageUrl || '');
            setDeepLink(tpl.deepLink || '');
            setCampaignName(`${tpl.name} Campaign`);
          }
        }
      })
      .catch(() => {
        pushToast({ type: 'error', title: 'Load error', message: 'Could not load games or templates.' });
      })
      .finally(() => setLoadingCatalog(false));
  }, [preselectedGameId, preselectedTemplateId, pushToast]);

  const eligibleGames = useMemo(() => games.filter((g) => g.targetingEnabled), [games]);
  const disabledGames = useMemo(() => games.filter((g) => !g.targetingEnabled), [games]);
  const activeSingleGame = useMemo(
    () => eligibleGames.find((g) => g.id === selectedGameIds[0]) || null,
    [eligibleGames, selectedGameIds],
  );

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
    if (segAppVersion.trim()) out.appVersion = segAppVersion.trim();
    if (segLocale.trim()) out.locale = segLocale.trim();
    if (segCountry.trim().length === 2) out.countryCode = segCountry.trim().toUpperCase();
    if (segPermission) out.permissionStatus = segPermission;
    if (segActiveDays && Number(segActiveDays) > 0) out.activeWithinDays = Number(segActiveDays);
    return Object.keys(out).length > 0 ? out : undefined;
  }, [targetMode, segAppVersion, segLocale, segCountry, segPermission, segActiveDays]);

  const scheduledIsoUtc = useMemo(() => {
    if (!scheduleDateIst || !scheduleTimeIst) return null;
    const d = new Date(`${scheduleDateIst}T${scheduleTimeIst}:00+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }, [scheduleDateIst, scheduleTimeIst]);

  // Live debounced audience estimate
  useEffect(() => {
    if (loadingCatalog) return;
    if (targetMode !== 'ALL_GAMES' && selectedGameIds.length === 0) {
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
            gameIds: targetMode === 'ALL_GAMES' ? undefined : selectedGameIds,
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
  }, [loadingCatalog, targetMode, selectedGameIds, computedTopicName, computedSegmentFilter]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId],
  );

  const applyTemplate = () => {
    if (!selectedTemplate) return;
    setTitle(renderTemplateString(selectedTemplate.title, templateVars));
    setBody(renderTemplateString(selectedTemplate.body, templateVars));
    setLanguage(selectedTemplate.language);
    if (selectedTemplate.imageUrl) setImageUrl(selectedTemplate.imageUrl);
    if (selectedTemplate.deepLink) setDeepLink(selectedTemplate.deepLink);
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

  const validateComposer = (): string | null => {
    if (!campaignName.trim() || campaignName.trim().length < 2) {
      return 'Enter a campaign name (at least 2 characters).';
    }
    if (!title.trim()) return 'Enter a notification title.';
    if (!body.trim()) return 'Enter a notification message body.';
    if (targetMode !== 'ALL_GAMES' && selectedGameIds.length === 0) {
      return 'Select at least one target game.';
    }
    if (estimateError) return estimateError;
    return null;
  };

  const createDraftCampaign = async (): Promise<{ id: string; name: string }> => {
    return apiFetch<{ id: string; name: string }>('/campaigns', {
      method: 'POST',
      body: {
        name: campaignName.trim(),
        templateId: selectedTemplateId || undefined,
        title: title.trim(),
        body: body.trim(),
        imageUrl: imageUrl.trim() || undefined,
        category,
        deepLink: deepLink.trim() || undefined,
        customData: buildCustomDataObject(),
        language,
        priority,
        targetMode,
        gameIds: targetMode === 'ALL_GAMES' ? undefined : selectedGameIds,
        topicName: computedTopicName,
        segmentFilter: computedSegmentFilter,
      },
    });
  };

  const handleSaveDraft = async () => {
    const errMsg = validateComposer();
    if (errMsg) {
      pushToast({ type: 'error', title: 'Missing fields', message: errMsg });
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
      if (targetMode !== 'ALL_GAMES' && selectedGameIds.length === 1) {
        qs.set('gameId', selectedGameIds[0]);
      }
      const res = await apiFetch<{ items: InstallationItem[] }>(`/installations?${qs.toString()}`);
      setTestDevices(res.items);
      if (res.items.length > 0) setSelectedTestDeviceId(res.items[0].id);
    } catch {
      setTestDevices([]);
    } finally {
      setLoadingTestDevices(false);
    }
  }, [targetMode, selectedGameIds, campaignName, title, body, estimateError, pushToast]);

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
          message: res.errorMessage || 'Firebase rejected the test device token.',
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

  const previewGameName =
    targetMode === 'ALL_GAMES'
      ? `All Eligible Games (${eligibleGames.length})`
      : activeSingleGame?.name || 'Selected Game';

  return (
    <div>
      <PageHeader
        title="Send Notification"
        subtitle="Target one game, selected titles, or all eligible games with live audience estimation and Android preview."
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Send Notification' }]}
      />

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* LEFT PANE (62% / 8 cols): Composer Form */}
        <div className="space-y-5 xl:col-span-8">
          {/* 1. Target Audience */}
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#1D4ED8]" />
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  1. Target Audience
                </h2>
              </div>
              <span className="text-xs text-[#64748B]">Strict per-game isolation</span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {(
                [
                  { key: 'SINGLE_GAME', label: 'One Game' },
                  { key: 'SELECTED_GAMES', label: 'Multiple Games' },
                  { key: 'ALL_GAMES', label: 'All Games' },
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
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    targetMode === mode.key
                      ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'border-[#E4E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {/* Target-Specific Controls */}
            <div className="mt-4">
              {(targetMode === 'SINGLE_GAME' || targetMode === 'TOPIC') && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">
                      Select Game
                    </label>
                    <select
                      value={selectedGameIds[0] || ''}
                      onChange={(e) => setSelectedGameIds(e.target.value ? [e.target.value] : [])}
                      className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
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
                      <label className="mb-1 block text-xs font-semibold text-[#334155]">
                        Game Topic Suffix
                      </label>
                      <div className="flex h-9 overflow-hidden rounded-lg border border-[#CBD5E1]">
                        <span className="flex items-center bg-[#F1F5F9] px-2.5 font-mono text-[11px] text-[#475569]">
                          {`ess_game_${activeSingleGame?.slug || 'game'}_`}
                        </span>
                        <input
                          value={topicSuffix}
                          onChange={(e) => setTopicSuffix(e.target.value)}
                          placeholder="announcements"
                          className="w-full px-2.5 font-mono text-xs focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(targetMode === 'SELECTED_GAMES' || targetMode === 'SEGMENT') && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#334155]">
                      Choose Eligible Games ({selectedGameIds.length} selected)
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedGameIds(eligibleGames.map((g) => g.id))}
                        className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedGameIds([])}
                        className="text-xs font-medium text-[#64748B] hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="grid max-h-48 grid-cols-1 gap-2 overflow-y-auto rounded-xl border border-[#E4E8F0] bg-[#FAFBFD] p-3 sm:grid-cols-2">
                    {eligibleGames.map((g) => {
                      const checked = selectedGameIds.includes(g.id);
                      return (
                        <label
                          key={g.id}
                          className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors ${
                            checked
                              ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#0F172A]'
                              : 'border-[#E4E8F0] bg-white text-[#475569]'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleMultiGame(g.id)}
                              className="h-3.5 w-3.5 accent-[#1D4ED8]"
                            />
                            <span className="truncate font-medium">{g.name}</span>
                          </span>
                          <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                            {formatNumber(g.activeTokens ?? g.activeTokenCount ?? 0)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {targetMode === 'SEGMENT' && (
                <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-[#E4E8F0] bg-[#FAFBFD] p-3.5 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">App Version</label>
                    <input
                      value={segAppVersion}
                      onChange={(e) => setSegAppVersion(e.target.value)}
                      placeholder="e.g. 1.1.1"
                      className="h-8 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">Locale</label>
                    <input
                      value={segLocale}
                      onChange={(e) => setSegLocale(e.target.value)}
                      placeholder="e.g. en-IN or hi-IN"
                      className="h-8 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">Country (2-letter)</label>
                    <input
                      maxLength={2}
                      value={segCountry}
                      onChange={(e) => setSegCountry(e.target.value)}
                      placeholder="IN"
                      className="h-8 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs uppercase"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">
                      Permission Status
                    </label>
                    <select
                      value={segPermission}
                      onChange={(e) => setSegPermission(e.target.value)}
                      className="h-8 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs"
                    >
                      <option value="">Any</option>
                      <option value="GRANTED">Granted</option>
                      <option value="DENIED">Denied</option>
                      <option value="UNKNOWN">Unknown</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#334155]">
                      Active Within (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={segActiveDays}
                      onChange={(e) => setSegActiveDays(e.target.value)}
                      placeholder="e.g. 7"
                      className="h-8 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs"
                    />
                  </div>
                </div>
              )}

              {targetMode === 'ALL_GAMES' && (
                <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
                  <p className="font-semibold">
                    All-Games Broadcast covers {eligibleGames.length} targeting-enabled titles.
                  </p>
                  <p className="mt-1">
                    {disabledGames.length} paused/draft games ({disabledGames.map((d) => d.name).join(', ')}) are automatically excluded. You will review the full affected game list in a confirmation modal before sending.
                  </p>
                </div>
              )}
            </div>

            {/* Live Audience Estimate Banner */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] px-4 py-3">
              <div>
                <p className="text-xs font-semibold text-[#1E3A8A]">Estimated Target Audience</p>
                {estimateError ? (
                  <p className="text-xs text-[#B91C1C]">{estimateError}</p>
                ) : (
                  <p className="text-xs text-[#3B82F6]">
                    {estimating
                      ? 'Calculating verified eligible installations...'
                      : `${estimate?.affectedGames.length || 0} game(s) verified`}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="font-mono text-xl font-bold text-[#1D4ED8] tabular-nums">
                  {estimating ? '…' : formatNumber(estimate?.totalEstimatedInstallations ?? 0)}
                </p>
                <p className="text-[11px] text-[#3B82F6]">eligible installations</p>
              </div>
            </div>
          </Card>

          {/* 2. Optional Template Picker */}
          <Card>
            <div className="mb-3 flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                2. Start from a Template (Optional)
              </h2>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <select
                value={selectedTemplateId}
                onChange={(e) => {
                  setSelectedTemplateId(e.target.value);
                  setTemplateVars({});
                }}
                className="h-9 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
              >
                <option value="">Write custom copy (no template)</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{languageLabel(t.language)}] {t.name}
                  </option>
                ))}
              </select>
              {selectedTemplate && (
                <Button variant="secondary" size="sm" onClick={applyTemplate}>
                  Apply to Composer
                </Button>
              )}
            </div>

            {selectedTemplate && selectedTemplate.variablesSchemaJson.length > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-2.5 rounded-xl border border-[#E4E8F0] bg-[#FAFBFD] p-3 sm:grid-cols-2">
                {selectedTemplate.variablesSchemaJson.map((varName) => (
                  <div key={varName}>
                    <label className="mb-1 block font-mono text-[11px] font-semibold text-[#475569]">
                      {`{{${varName}}}`}
                    </label>
                    <input
                      value={templateVars[varName] || ''}
                      onChange={(e) =>
                        setTemplateVars((prev) => ({ ...prev, [varName]: e.target.value }))
                      }
                      placeholder={`Value for ${varName}`}
                      className="h-8 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* 3. Message Content */}
          <Card>
            <div className="mb-4 flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                3. Notification Content
              </h2>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#334155]">
                  Campaign Name * <span className="font-normal text-[#64748B]">(internal studio label)</span>
                </label>
                <input
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  maxLength={140}
                  placeholder="e.g. Weekend Bonus Drop - Block Grid Zen"
                  className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#334155]">Notification Title *</label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      title.length > 45 ? 'text-[#B45309]' : 'text-[#64748B]'
                    }`}
                  >
                    {title.length} / 120 (ideal ≤ 45)
                  </span>
                </div>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  placeholder="Your daily bonus coins are waiting!"
                  className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#334155]">Notification Body *</label>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      body.length > 140 ? 'text-[#B45309]' : 'text-[#64748B]'
                    }`}
                  >
                    {body.length} / 500 (ideal ≤ 120)
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  maxLength={500}
                  placeholder="Jump back in and claim your streak reward before tonight."
                  className="w-full rounded-lg border border-[#CBD5E1] p-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">
                    Image URL (optional public HTTPS)
                  </label>
                  <input
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://cdn.emperorsmartsolutions.com/banner.jpg"
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">
                    Deep Link (optional)
                  </label>
                  <input
                    value={deepLink}
                    onChange={(e) => setDeepLink(e.target.value)}
                    placeholder="essgame://rewards"
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
                  >
                    <option value="general">General</option>
                    <option value="rewards">Rewards</option>
                    <option value="tournament">Tournament</option>
                    <option value="update">Game Update</option>
                    <option value="event">Special Event</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">Language</label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
                  >
                    <option value="en">English</option>
                    <option value="hi">Hindi</option>
                    <option value="gu">Gujarati</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as 'HIGH' | 'NORMAL')}
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
                  >
                    <option value="HIGH">High (Immediate Wake)</option>
                    <option value="NORMAL">Normal (Battery Friendly)</option>
                  </select>
                </div>
              </div>

              {/* Custom Key-Value Data */}
              <div className="border-t border-[#E4E8F0] pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#334155]">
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
                  <p className="text-xs text-[#94A3B8]">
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
                          className="h-8 w-44 rounded-lg border border-[#CBD5E1] px-2.5 font-mono text-xs"
                        />
                        <input
                          value={pair.value}
                          onChange={(e) =>
                            setCustomDataPairs((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, value: e.target.value } : p)),
                            )
                          }
                          placeholder="value (e.g. tournament_lobby)"
                          className="h-8 flex-1 rounded-lg border border-[#CBD5E1] px-2.5 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCustomDataPairs((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove field"
                          className="rounded p-1.5 text-[#94A3B8] hover:text-[#B91C1C] cursor-pointer"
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
            <div className="mb-3 flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="font-display text-base font-bold text-[#0F172A]">4. Delivery Timing</h2>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => setDeliveryTiming('now')}
                className={`rounded-lg border px-4 py-2 text-xs font-semibold cursor-pointer ${
                  deliveryTiming === 'now'
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-[#E4E8F0] bg-white text-[#475569]'
                }`}
              >
                Send Immediately
              </button>
              <button
                type="button"
                onClick={() => setDeliveryTiming('schedule')}
                className={`rounded-lg border px-4 py-2 text-xs font-semibold cursor-pointer ${
                  deliveryTiming === 'schedule'
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-[#E4E8F0] bg-white text-[#475569]'
                }`}
              >
                Schedule for Later (IST)
              </button>
            </div>

            {deliveryTiming === 'schedule' && (
              <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-[#E4E8F0] bg-[#FAFBFD] p-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">
                    Date (Asia/Kolkata)
                  </label>
                  <input
                    type="date"
                    value={scheduleDateIst}
                    onChange={(e) => setScheduleDateIst(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">
                    Time (Asia/Kolkata)
                  </label>
                  <input
                    type="time"
                    value={scheduleTimeIst}
                    onChange={(e) => setScheduleTimeIst(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
                  />
                </div>
                {scheduledIsoUtc && (
                  <p className="sm:col-span-2 font-mono text-xs text-[#475569]">
                    Stored in UTC: <strong className="text-[#0F172A]">{formatUtcDateTime(scheduledIsoUtc)}</strong>
                  </p>
                )}
              </div>
            )}
          </Card>
        </div>

        {/* RIGHT PANE (38% / 4 cols): Sticky Live Android Preview & Submit Controls */}
        <div className="space-y-4 xl:sticky xl:top-24 xl:col-span-4">
          <Card>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#0F172A]">
                Live Android Preview
              </h2>
              <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                {languageLabel(language)}
              </span>
            </div>

            {/* Simulated Android Notification Shade */}
            <div className="rounded-2xl bg-[#0F172A] p-4 text-white shadow-inner">
              <div className="mb-3 flex items-center justify-between text-[11px] text-[#94A3B8]">
                <span className="font-mono">12:30 PM</span>
                <span className="flex items-center gap-1.5">
                  <span>5G</span>
                  <span>92%</span>
                </span>
              </div>

              <div className="rounded-xl bg-white p-3.5 text-[#0F172A] shadow-md">
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B]">
                  <span className="flex items-center gap-1.5 font-medium text-[#1D4ED8]">
                    <span className="flex h-4 w-4 items-center justify-center rounded bg-[#1D4ED8] text-white">
                      <Bell className="h-2.5 w-2.5" />
                    </span>
                    <span className="max-w-[160px] truncate">{previewGameName}</span>
                  </span>
                  <span>now</span>
                </div>
                <p className="mt-1.5 text-sm font-bold leading-snug text-[#0F172A]">
                  {title.trim() || 'Notification title appears here'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                  {body.trim() || 'Write your player message to preview how it wraps on Android lock screens.'}
                </p>
                {imageUrl.trim() && (
                  <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-[#E4E8F0] bg-[#F8FAFC] px-2.5 py-2 text-[11px] text-[#475569]">
                    <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
                    <span className="truncate font-mono">{imageUrl.trim()}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="mt-5 space-y-2.5">
              {deliveryTiming === 'now' ? (
                <Button
                  className="h-10 w-full"
                  loading={submitting}
                  disabled={!hasPermission('campaigns:send')}
                  onClick={() => handlePrimarySubmit('send')}
                >
                  <Send className="h-4 w-4" /> Send Immediately
                </Button>
              ) : (
                <Button
                  className="h-10 w-full"
                  loading={submitting}
                  disabled={!hasPermission('schedules:write')}
                  onClick={() => handlePrimarySubmit('schedule')}
                >
                  <CalendarClock className="h-4 w-4" /> Schedule Campaign
                </Button>
              )}

              <div className="grid grid-cols-2 gap-2">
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

            {deepLink.trim() && (
              <div className="mt-4 flex items-center gap-2 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
                <Layers className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                <span className="truncate font-mono">{deepLink.trim()}</span>
              </div>
            )}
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
          <div className="flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              This campaign will target <strong>{estimate?.affectedGames.length ?? 0} games</strong>{' '}
              and an estimated{' '}
              <strong>{formatNumber(estimate?.totalEstimatedInstallations ?? 0)} installations</strong>.
            </span>
          </div>

          <div className="max-h-52 overflow-y-auto rounded-xl border border-[#E4E8F0] p-3">
            <div className="flex flex-wrap gap-1.5">
              {estimate?.affectedGames.map((g) => (
                <span
                  key={g.gameId}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E8F0] bg-[#FAFBFD] px-2.5 py-1 text-xs text-[#0F172A]"
                >
                  <CheckCircle2 className="h-3 w-3 text-[#15803D]" />
                  {g.name}
                  <span className="font-mono text-[11px] text-[#64748B]">
                    ({formatNumber(g.estimatedInstallations)})
                  </span>
                </span>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#CBD5E1] bg-white p-3 text-xs text-[#0F172A]">
            <input
              type="checkbox"
              checked={allGamesChecked}
              onChange={(e) => setAllGamesChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#1D4ED8]"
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

      {/* Send Test Device Picker Modal */}
      <Modal
        open={testModalOpen}
        onClose={() => setTestModalOpen(false)}
        title="Send Test Notification"
        description="Choose a registered active device to verify notification formatting before sending to all players."
      >
        {loadingTestDevices ? (
          <p className="py-6 text-center text-sm text-[#64748B]">Loading registered devices...</p>
        ) : testDevices.length === 0 ? (
          <div className="space-y-3 py-4 text-center">
            <Smartphone className="mx-auto h-8 w-8 text-[#94A3B8]" />
            <p className="text-sm font-semibold text-[#0F172A]">No registered test devices yet</p>
            <p className="text-xs text-[#64748B]">
              Once a game build registers a physical Android test device, it will appear here for
              safe one-device previews.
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
                  className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 text-xs ${
                    selectedTestDeviceId === d.id
                      ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                      : 'border-[#E4E8F0] bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="radio"
                      name="test-device"
                      checked={selectedTestDeviceId === d.id}
                      onChange={() => setSelectedTestDeviceId(d.id)}
                      className="accent-[#1D4ED8]"
                    />
                    <div>
                      <p className="font-semibold text-[#0F172A]">
                        {d.game.name} · {d.deviceModel || 'Android Device'}
                      </p>
                      <p className="font-mono text-[11px] text-[#64748B]">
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
    <Suspense fallback={<div className="p-6 text-sm text-[#64748B]">Loading composer...</div>}>
      <SendComposerContent />
    </Suspense>
  );
}

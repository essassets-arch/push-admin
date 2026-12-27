'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Bell,
  Copy,
  Edit3,
  FileText,
  Image as ImageIcon,
  Link2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  extractAndValidateTemplateVariables,
  isSafeClickUrl,
  isSafePublicHttpsUrl,
} from '@ess-push/shared';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  PaginationBar,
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
import { ApiError, apiFetch, apiUploadNotificationImage } from '@/lib/api-client';
import { optimizeNotificationImageForMobile } from '@/lib/image-optimize';
import { formatIstDateTime, humanStatusLabel, languageLabel } from '@/lib/format';
import type { GameListItem, NotificationType, PaginationMeta, TemplateItem } from '@/lib/types';

const MODAL_INPUT_CLS =
  'h-10 w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]';

const QUICK_VARIABLES = ['player_name', 'reward_coins', 'tournament_name', 'end_time'] as const;

function resolveTemplateType(t: TemplateItem): NotificationType {
  if (t.notificationType) return t.notificationType;
  if (t.imageUrl && (t.clickUrl || t.deepLink)) return 'IMAGE_URL';
  if (t.imageUrl) return 'IMAGE';
  return 'TEXT';
}

export default function TemplatesPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const canWrite = hasPermission('templates:write');
  const canSend = hasPermission('campaigns:write');

  const [games, setGames] = useState<GameListItem[]>([]);
  const [items, setItems] = useState<TemplateItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });

  // Default to All Time so evergreen templates never disappear after 30 days
  const [dateRange, setDateRange] = useState<DateRangeValue>(() => createDateRangeState('all'));
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [gameFilter, setGameFilter] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TemplateItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TemplateItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [formName, setFormName] = useState('');
  const [formGameId, setFormGameId] = useState('');
  const [formLanguage, setFormLanguage] = useState('en');
  const [formNotificationType, setFormNotificationType] = useState<NotificationType>('TEXT');
  const [formTitle, setFormTitle] = useState('');
  const [formBody, setFormBody] = useState('');
  const [formImageUrl, setFormImageUrl] = useState('');
  const [formDeepLink, setFormDeepLink] = useState('');
  const [uploadingTemplateImage, setUploadingTemplateImage] = useState(false);
  const [previewImgError, setPreviewImgError] = useState(false);
  const templateFileRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    apiFetch<{ items: GameListItem[] }>('/games?limit=100')
      .then((res) => setGames(res.items))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPreviewImgError(false);
  }, [formImageUrl]);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = appendDateRangeParams(
        new URLSearchParams({ page: String(page), limit: '25' }),
        dateRange,
      );
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      if (languageFilter) qs.set('language', languageFilter);
      if (typeFilter) qs.set('notificationType', typeFilter);
      if (gameFilter) qs.set('gameId', gameFilter);
      const res = await apiFetch<{ items: TemplateItem[]; pagination: PaginationMeta }>(
        `/templates?${qs.toString()}`,
      );
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notification templates.');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, languageFilter, typeFilter, gameFilter, dateRange]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const liveVarCheck = useMemo(() => {
    const tCheck = extractAndValidateTemplateVariables(formTitle);
    const bCheck = extractAndValidateTemplateVariables(formBody);
    return {
      valid: tCheck.valid && bCheck.valid,
      error: tCheck.error || bCheck.error || null,
      variables: Array.from(new Set([...tCheck.variables, ...bCheck.variables])),
    };
  }, [formTitle, formBody]);

  const hasActiveFilters = Boolean(
    search.trim() || languageFilter || typeFilter || gameFilter || dateRange.preset !== 'all',
  );

  const clearAllFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setLanguageFilter('');
    setTypeFilter('');
    setGameFilter('');
    setDateRange(createDateRangeState('all'));
    setPage(1);
  };

  const openCreate = () => {
    setEditing(null);
    setFormError(null);
    setFormName('');
    setFormGameId('');
    setFormLanguage('en');
    setFormNotificationType('TEXT');
    setFormTitle('');
    setFormBody('');
    setFormImageUrl('');
    setFormDeepLink('');
    setPreviewImgError(false);
    setModalOpen(true);
  };

  const openEdit = (t: TemplateItem) => {
    setEditing(t);
    setFormError(null);
    setFormName(t.name);
    setFormGameId(t.gameId || '');
    setFormLanguage(t.language);
    setFormNotificationType(resolveTemplateType(t));
    setFormTitle(t.title);
    setFormBody(t.body);
    setFormImageUrl(t.imageUrl || '');
    setFormDeepLink(t.clickUrl || t.deepLink || '');
    setPreviewImgError(false);
    setModalOpen(true);
  };

  const openDuplicate = (t: TemplateItem) => {
    setEditing(null);
    setFormError(null);
    setFormName(`${t.name} (Copy)`.slice(0, 120));
    setFormGameId(t.gameId || '');
    setFormLanguage(t.language);
    setFormNotificationType(resolveTemplateType(t));
    setFormTitle(t.title);
    setFormBody(t.body);
    setFormImageUrl(t.imageUrl || '');
    setFormDeepLink(t.clickUrl || t.deepLink || '');
    setPreviewImgError(false);
    setModalOpen(true);
  };

  const insertVariableIntoBody = (varName: string) => {
    const token = `{{${varName}}}`;
    setFormBody((prev) => {
      if (!prev.trim()) return token;
      return prev.endsWith(' ') ? `${prev}${token}` : `${prev} ${token}`;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formName.trim() || formName.trim().length < 2) {
      setFormError('Template name must be at least 2 characters.');
      return;
    }
    if (!formTitle.trim()) {
      setFormError('Notification title is required.');
      return;
    }
    if (!formBody.trim()) {
      setFormError('Notification message body is required.');
      return;
    }
    if (!liveVarCheck.valid) {
      setFormError(liveVarCheck.error || 'Invalid placeholder format.');
      return;
    }

    const includeImage = formNotificationType === 'IMAGE' || formNotificationType === 'IMAGE_URL';
    const trimmedImage = formImageUrl.trim();
    const trimmedLink = formDeepLink.trim();

    if (includeImage) {
      if (!trimmedImage) {
        setFormError('Upload or paste a Promotional Image URL for this notification type.');
        return;
      }
      if (!isSafePublicHttpsUrl(trimmedImage)) {
        setFormError('Promotional Image URL must be a valid public HTTPS URL.');
        return;
      }
    }

    if (formNotificationType === 'IMAGE_URL' && !trimmedLink) {
      setFormError('Click URL or in-game deep link is required for Image + Clickable URL templates.');
      return;
    }

    if (trimmedLink && !isSafeClickUrl(trimmedLink)) {
      setFormError('Click URL / deep link must be a public HTTPS webpage or valid game screen link (e.g. essgame://rewards).');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: formName.trim(),
        // Send explicit null when clearing an associated game on Edit so backend reverts cleanly to General
        gameId: formGameId ? formGameId : null,
        language: formLanguage,
        notificationType: formNotificationType,
        title: formTitle.trim(),
        body: formBody.trim(),
        imageUrl: includeImage ? trimmedImage : null,
        clickUrl: trimmedLink || null,
        deepLink: trimmedLink || null,
      };
      if (editing) {
        await apiFetch(`/templates/${editing.id}`, { method: 'PATCH', body: payload });
        pushToast({ type: 'success', title: 'Template updated', message: `"${payload.name}" saved.` });
      } else {
        await apiFetch('/templates', { method: 'POST', body: payload });
        pushToast({ type: 'success', title: 'Template created', message: `"${payload.name}" added to library.` });
      }
      setModalOpen(false);
      await loadTemplates();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to save template.';
      setFormError(msg);
      pushToast({ type: 'error', title: 'Save failed', message: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiFetch(`/templates/${deleteTarget.id}`, { method: 'DELETE' });
      const removedName = deleteTarget.name;
      setDeleteTarget(null);
      pushToast({
        type: 'success',
        title: 'Template deleted',
        message: `"${removedName}" removed from your template library.`,
      });
      await loadTemplates();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Delete failed',
        message: err instanceof ApiError ? err.message : 'Unable to delete template.',
      });
    } finally {
      setSaving(false);
    }
  };

  const selectedModalGameName = useMemo(() => {
    if (!formGameId) return 'Selected Game';
    return games.find((g) => g.id === formGameId)?.name || 'Selected Game';
  }, [formGameId, games]);

  const showPreviewBanner =
    (formNotificationType === 'IMAGE' || formNotificationType === 'IMAGE_URL') &&
    formImageUrl.trim().length > 0 &&
    isSafePublicHttpsUrl(formImageUrl.trim()) &&
    !previewImgError;

  return (
    <div>
      <PageHeader
        title="Notification Templates"
        subtitle="Create reusable English, Hindi, and regional templates with image banners, deep links, and {{variable}} placeholders."
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Templates' }]}
        actions={
          canWrite ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> New Template
            </Button>
          ) : undefined
        }
      />

      <DateRangeFilterBar
        value={dateRange}
        onChange={(next) => {
          setDateRange(next);
          setPage(1);
        }}
        extendedPresets
        idPrefix="templates-date"
        className="mb-4"
      />

      <Card padding="p-4" className="mb-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
            <input
              id="templates-search"
              name="templatesSearch"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search template name, title, or message..."
              className="h-10 w-full rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-4 pl-10 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              id="templates-type-filter"
              aria-label="Filter by notification type"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
            >
              <option value="">All Types</option>
              <option value="TEXT">Normal Text</option>
              <option value="IMAGE">Image Notification</option>
              <option value="IMAGE_URL">Image + Clickable URL</option>
            </select>
            <select
              id="templates-language-filter"
              aria-label="Filter by language"
              value={languageFilter}
              onChange={(e) => {
                setLanguageFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
            >
              <option value="">All Languages</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="gu">Gujarati</option>
            </select>
            <select
              id="templates-game-filter"
              aria-label="Filter by application"
              value={gameFilter}
              onChange={(e) => {
                setGameFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
            >
              <option value="">All Applications</option>
              <option value="general">General (Any Game)</option>
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex h-10 items-center gap-1 rounded-full border border-[#ECEEF5] bg-white px-3 text-xs font-semibold text-[#5D657A] transition-colors hover:border-[#111318] hover:text-[#0E1117] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" /> Reset
              </button>
            )}
          </div>
        </div>
      </Card>

      {loading ? (
        <TableSkeleton rows={5} cols={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadTemplates()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title={
            dateRange.preset === 'all'
              ? 'No matching templates found'
              : `No templates updated (${formatDateRangeLabel(dateRange)})`
          }
          description={
            hasActiveFilters
              ? 'Try resetting your filters or create a new reusable notification template.'
              : 'Create your first reusable template so your team can send consistent campaigns in seconds.'
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {hasActiveFilters && (
                <Button variant="secondary" size="sm" onClick={clearAllFilters}>
                  Show All Templates
                </Button>
              )}
              {canWrite && (
                <Button size="sm" onClick={openCreate}>
                  <Plus className="h-3.5 w-3.5" /> Create Template
                </Button>
              )}
            </div>
          }
        />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {items.map((tpl) => {
              const typeKey = resolveTemplateType(tpl);
              const linkDest = tpl.clickUrl || tpl.deepLink;
              return (
                <Card
                  key={tpl.id}
                  className="group flex flex-col justify-between transition-all hover:border-[#D7DCF4] hover:shadow-[0_8px_24px_rgba(15,23,42,0.05)]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="font-display text-base font-bold text-[#0E1117]">
                            {tpl.name}
                          </h3>
                          <span className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4F46E5]">
                            {languageLabel(tpl.language)}
                          </span>
                          <span className="rounded-full bg-[#EDFBF3] px-2.5 py-0.5 text-[11px] font-semibold text-[#15803D]">
                            {humanStatusLabel(typeKey)}
                          </span>
                          <span className="rounded-full bg-[#F4F5FA] px-2.5 py-0.5 text-[11px] font-medium text-[#5D657A]">
                            {tpl.game ? tpl.game.name : 'General'}
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-[#8E95A9]">
                          Updated {formatIstDateTime(tpl.updatedAt)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 overflow-hidden rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD]">
                      {tpl.imageUrl && (
                        <div className="relative h-36 w-full overflow-hidden border-b border-[#ECEEF5] bg-[#F1F3F9]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={tpl.imageUrl}
                            alt={`${tpl.name} banner`}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        </div>
                      )}
                      <div className="p-4">
                        <p className="text-sm font-semibold text-[#0E1117]">{tpl.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-[#5D657A]">{tpl.body}</p>
                      </div>
                    </div>

                    {tpl.variablesSchemaJson.length > 0 && (
                      <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-[#8E95A9]">Placeholders:</span>
                        {tpl.variablesSchemaJson.map((v) => (
                          <span
                            key={v}
                            className="rounded-full bg-[#FFF8EB] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#B45309]"
                          >
                            {`{{${v}}}`}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-[#F1F3F9] pt-4">
                    <span
                      title={linkDest || 'Opens game home screen'}
                      className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px] text-[#8E95A9]"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0 text-[#9DA4B8]" />
                      <span className="truncate">{linkDest || 'Opens game'}</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            title="Duplicate template"
                            aria-label={`Duplicate template ${tpl.name}`}
                            onClick={() => openDuplicate(tpl)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#EAECF4] bg-white text-[#5D657A] transition-colors hover:bg-[#F4F5FA] hover:text-[#0E1117] cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Edit template"
                            aria-label={`Edit template ${tpl.name}`}
                            onClick={() => openEdit(tpl)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#EAECF4] bg-white text-[#5D657A] transition-colors hover:bg-[#F4F5FA] hover:text-[#0E1117] cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete template"
                            aria-label={`Delete template ${tpl.name}`}
                            onClick={() => setDeleteTarget(tpl)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#FAD6D6] bg-[#FEF2F2] text-[#DC2626] transition-colors hover:bg-[#FEE2E2] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      {canSend && (
                        <Link
                          href={`/send?templateId=${tpl.id}${tpl.gameId ? `&gameId=${tpl.gameId}` : ''}`}
                        >
                          <Button size="sm">
                            Use <ArrowUpRight className="h-3.5 w-3.5" />
                          </Button>
                        </Link>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          <Card padding="p-0" className="overflow-hidden">
            <PaginationBar
              page={pagination.page}
              limit={pagination.limit}
              total={pagination.total}
              totalPages={pagination.totalPages}
              onPageChange={setPage}
            />
          </Card>
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Template' : 'Create Reusable Template'}
        description="Build a ready-to-send message with optional banner image, tap link, and {{variable}} placeholders."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-[#FAD6D6] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="tpl-name" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Template Name *
            </label>
            <input
              id="tpl-name"
              required
              minLength={2}
              maxLength={120}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="e.g. Weekend Carrom Bonus (English)"
              className={MODAL_INPUT_CLS}
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="tpl-language" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                Language
              </label>
              <select
                id="tpl-language"
                value={formLanguage}
                onChange={(e) => setFormLanguage(e.target.value)}
                className={MODAL_INPUT_CLS}
              >
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="gu">Gujarati</option>
              </select>
            </div>
            <div>
              <label htmlFor="tpl-game" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                Associated Game (optional)
              </label>
              <select
                id="tpl-game"
                value={formGameId}
                onChange={(e) => setFormGameId(e.target.value)}
                className={MODAL_INPUT_CLS}
              >
                <option value="">General (Any Game)</option>
                {games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Notification Type *
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#F4F5FA] p-1">
              {(
                [
                  { key: 'TEXT', label: 'Normal Text' },
                  { key: 'IMAGE', label: 'Image Banner' },
                  { key: 'IMAGE_URL', label: 'Image + URL' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFormNotificationType(opt.key)}
                  className={`rounded-xl px-2.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    formNotificationType === opt.key
                      ? 'bg-white text-[#0E1117] shadow-xs'
                      : 'text-[#5D657A] hover:text-[#0E1117]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="tpl-title" className="text-xs font-semibold text-[#5D657A]">
                Notification Title *
              </label>
              <span className="font-mono text-[11px] text-[#8E95A9]">{formTitle.length} / 120</span>
            </div>
            <input
              id="tpl-title"
              required
              maxLength={120}
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="Your Daily Bonus Is Ready, {{player_name}}!"
              className={MODAL_INPUT_CLS}
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="tpl-body" className="text-xs font-semibold text-[#5D657A]">
                Notification Message *
              </label>
              <span className="font-mono text-[11px] text-[#8E95A9]">{formBody.length} / 500</span>
            </div>
            <textarea
              id="tpl-body"
              required
              rows={3}
              maxLength={500}
              value={formBody}
              onChange={(e) => setFormBody(e.target.value)}
              placeholder="Claim {{reward_coins}} bonus coins and keep your winning streak alive."
              className="w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] p-3.5 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
            />
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-[#8E95A9]">Insert placeholder:</span>
              {QUICK_VARIABLES.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insertVariableIntoBody(v)}
                  className="rounded-full border border-[#E2E5F0] bg-white px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#5D657A] transition-colors hover:border-[#8B92F6] hover:bg-[#EEF0FF] hover:text-[#4F46E5] cursor-pointer"
                >
                  {`+ {{${v}}}`}
                </button>
              ))}
            </div>
          </div>

          {!liveVarCheck.valid && (
            <p className="text-xs font-medium text-[#DC2626]">{liveVarCheck.error}</p>
          )}
          {liveVarCheck.valid && liveVarCheck.variables.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-[#FAFBFD] p-3 text-xs">
              <span className="font-semibold text-[#5D657A]">Detected placeholders:</span>
              {liveVarCheck.variables.map((v) => (
                <span key={v} className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 font-mono text-[#4F46E5]">
                  {`{{${v}}}`}
                </span>
              ))}
            </div>
          )}

          {(formNotificationType === 'IMAGE' || formNotificationType === 'IMAGE_URL') && (
            <div className="space-y-2.5 rounded-2xl border border-[#ECEEF5] bg-[#FAFBFD] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="tpl-image-url" className="text-xs font-semibold text-[#5D657A]">
                  Promotional Banner Image * (HTTPS)
                </label>
                <div className="flex items-center gap-2">
                  {formImageUrl && (
                    <button
                      type="button"
                      onClick={() => setFormImageUrl('')}
                      className="text-[11px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                  <input
                    ref={templateFileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setUploadingTemplateImage(true);
                      try {
                        const opt = await optimizeNotificationImageForMobile(f);
                        const res = await apiUploadNotificationImage(opt.file);
                        setFormImageUrl(res.url);
                        pushToast({
                          type: 'success',
                          title: 'Image uploaded & mobile-optimized',
                          message: `${Math.round(res.sizeBytes / 1024)} KB (${opt.width}×${opt.height}) ready for Android & iOS.`,
                        });
                      } catch (err) {
                        pushToast({
                          type: 'error',
                          title: 'Upload failed',
                          message:
                            err instanceof ApiError || err instanceof Error
                              ? err.message
                              : 'Could not upload image.',
                        });
                      } finally {
                        setUploadingTemplateImage(false);
                        if (templateFileRef.current) templateFileRef.current.value = '';
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingTemplateImage}
                    onClick={() => templateFileRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-full bg-[#EEF0FF] px-2.5 py-1 text-[11px] font-semibold text-[#4F46E5] transition-colors hover:bg-[#DCE0FE] cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="h-3 w-3" />
                    {uploadingTemplateImage ? 'Uploading...' : 'Upload Image'}
                  </button>
                </div>
              </div>
              <input
                id="tpl-image-url"
                required
                type="url"
                value={formImageUrl}
                onChange={(e) => setFormImageUrl(e.target.value)}
                placeholder="https://push-api.emperorsmartsolutions.com/... or upload above"
                className={MODAL_INPUT_CLS}
              />
              {showPreviewBanner && (
                <div className="overflow-hidden rounded-xl border border-[#E2E5F0] bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={formImageUrl.trim()}
                    alt="Uploaded notification banner preview"
                    onError={() => setPreviewImgError(true)}
                    className="max-h-40 w-full object-cover"
                  />
                </div>
              )}
              {formImageUrl.trim() && previewImgError && (
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#B45309]">
                  <ImageIcon className="h-3.5 w-3.5" /> Could not load preview — verify this image URL is publicly reachable over HTTPS.
                </p>
              )}
            </div>
          )}

          <div>
            <label htmlFor="tpl-link" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              {formNotificationType === 'IMAGE_URL'
                ? 'Click URL / In-Game Deep Link *'
                : 'In-Game Deep Link (optional)'}
            </label>
            <input
              id="tpl-link"
              required={formNotificationType === 'IMAGE_URL'}
              value={formDeepLink}
              onChange={(e) => setFormDeepLink(e.target.value)}
              placeholder={
                formNotificationType === 'IMAGE_URL'
                  ? 'https://... or essgame://rewards'
                  : 'e.g. essgame://rewards (leave blank to open game home)'
              }
              className={`${MODAL_INPUT_CLS} font-mono`}
            />
          </div>

          {/* Live Compact Mobile Notification Preview */}
          <div className="rounded-2xl border border-[#E4E7FB] bg-[#F6F7FF] p-3.5">
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-[#4F46E5] uppercase">
              Live Notification Preview
            </p>
            <div className="overflow-hidden rounded-2xl border border-[#ECEEF5] bg-white shadow-xs">
              <div className="p-3.5">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#8E95A9]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#0E1117]">
                    <Bell className="h-3 w-3 text-[#4F46E5]" />
                    {selectedModalGameName}
                  </span>
                  <span>now</span>
                </div>
                <p className="text-xs font-bold text-[#0E1117]">
                  {formTitle.trim() || 'Notification title preview'}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#5D657A]">
                  {formBody.trim() || 'Your notification message preview will appear here.'}
                </p>
              </div>
              {showPreviewBanner && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={formImageUrl.trim()}
                  alt="Preview banner"
                  className="max-h-36 w-full border-t border-[#F1F3F9] object-cover"
                />
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} disabled={!liveVarCheck.valid}>
              {editing ? 'Save Changes' : 'Create Template'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDelete()}
        title="Delete Template?"
        description={`"${deleteTarget?.name || ''}" will be removed from the template library. Past campaigns remain unaffected.`}
        confirmLabel="Delete Template"
        danger
        loading={saving}
      />
    </div>
  );
}

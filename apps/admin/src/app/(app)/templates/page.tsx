'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Edit3, FileText, Plus, Search, Trash2, Upload } from 'lucide-react';
import { extractAndValidateTemplateVariables } from '@ess-push/shared';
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

export default function TemplatesPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const canWrite = hasPermission('templates:write');

  const [games, setGames] = useState<GameListItem[]>([]);
  const [items, setItems] = useState<TemplateItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });

  const [dateRange, setDateRange] = useState<DateRangeValue>(() => createDateRangeState('30d'));
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [gameFilter, setGameFilter] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TemplateItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TemplateItem | null>(null);
  const [saving, setSaving] = useState(false);

  const [formName, setFormName] = useState('');
  const [formGameId, setFormGameId] = useState('');
  const [formLanguage, setFormLanguage] = useState('en');
  const [formNotificationType, setFormNotificationType] = useState<NotificationType>('TEXT');
  const [formTitle, setFormTitle] = useState('');
  const [formBody, setFormBody] = useState('');
  const [formImageUrl, setFormImageUrl] = useState('');
  const [formDeepLink, setFormDeepLink] = useState('');
  const [uploadingTemplateImage, setUploadingTemplateImage] = useState(false);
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
  }, [page, debouncedSearch, languageFilter, gameFilter, dateRange]);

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

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormGameId('');
    setFormLanguage('en');
    setFormNotificationType('TEXT');
    setFormTitle('');
    setFormBody('');
    setFormImageUrl('');
    setFormDeepLink('');
    setModalOpen(true);
  };

  const openEdit = (t: TemplateItem) => {
    setEditing(t);
    setFormName(t.name);
    setFormGameId(t.gameId || '');
    setFormLanguage(t.language);
    setFormNotificationType(
      t.notificationType ||
        (t.imageUrl && (t.clickUrl || t.deepLink)
          ? 'IMAGE_URL'
          : t.imageUrl
            ? 'IMAGE'
            : 'TEXT'),
    );
    setFormTitle(t.title);
    setFormBody(t.body);
    setFormImageUrl(t.imageUrl || '');
    setFormDeepLink(t.clickUrl || t.deepLink || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveVarCheck.valid) {
      pushToast({ type: 'error', title: 'Invalid placeholders', message: liveVarCheck.error || '' });
      return;
    }
    setSaving(true);
    try {
      const includeImage = formNotificationType === 'IMAGE' || formNotificationType === 'IMAGE_URL';
      const includeClick = formNotificationType === 'IMAGE_URL';
      const payload = {
        name: formName.trim(),
        gameId: formGameId || undefined,
        language: formLanguage,
        notificationType: formNotificationType,
        title: formTitle.trim(),
        body: formBody.trim(),
        imageUrl: includeImage ? formImageUrl.trim() || undefined : null,
        clickUrl: includeClick ? formDeepLink.trim() || undefined : null,
        deepLink: includeClick ? formDeepLink.trim() || undefined : null,
      };
      if (editing) {
        await apiFetch(`/templates/${editing.id}`, { method: 'PATCH', body: payload });
        pushToast({ type: 'success', title: 'Template updated' });
      } else {
        await apiFetch('/templates', { method: 'POST', body: payload });
        pushToast({ type: 'success', title: 'Template created' });
      }
      setModalOpen(false);
      await loadTemplates();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Save failed',
        message: err instanceof ApiError ? err.message : 'Unable to save template.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await apiFetch(`/templates/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      pushToast({ type: 'success', title: 'Template removed' });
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

  return (
    <div>
      <PageHeader
        title="Notification Templates"
        subtitle="Create reusable English, Hindi, and regional templates with safe {{variable}} placeholders."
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
        idPrefix="templates-date"
        className="mb-4"
      />

      <Card padding="p-4" className="mb-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search template name, title, or body..."
              className="h-10 w-full rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-4 pl-10 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <select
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
              aria-label="Filter by game"
              value={gameFilter}
              onChange={(e) => {
                setGameFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
            >
              <option value="">All Templates</option>
              <option value="general">General (All Games)</option>
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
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
          title={`No templates updated (${formatDateRangeLabel(dateRange)})`}
          description="Try another date range or create a reusable template so your team can launch consistent campaigns faster."
          action={
            canWrite ? (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" /> Create Template
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-5">
          {/* Pillio Medication-Grid Inspired Template Cards */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {items.map((tpl) => {
              const typeKey =
                tpl.notificationType ||
                (tpl.imageUrl && (tpl.clickUrl || tpl.deepLink)
                  ? 'IMAGE_URL'
                  : tpl.imageUrl
                    ? 'IMAGE'
                    : 'TEXT');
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

                    <div className="mt-4 rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-4">
                      <p className="text-sm font-semibold text-[#0E1117]">{tpl.title}</p>
                      <p className="mt-1 text-xs leading-relaxed text-[#5D657A]">{tpl.body}</p>
                    </div>

                    {tpl.variablesSchemaJson.length > 0 && (
                      <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-medium text-[#8E95A9]">Variables:</span>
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

                  <div className="mt-5 flex items-center justify-between border-t border-[#F1F3F9] pt-4">
                    <span className="max-w-[200px] truncate font-mono text-[11px] text-[#8E95A9]">
                      {tpl.clickUrl || tpl.deepLink || 'No deep link'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {canWrite && (
                        <>
                          <button
                            type="button"
                            aria-label={`Edit template ${tpl.name}`}
                            onClick={() => openEdit(tpl)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#EAECF4] bg-white text-[#5D657A] transition-colors hover:bg-[#F4F5FA] hover:text-[#0E1117] cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete template ${tpl.name}`}
                            onClick={() => setDeleteTarget(tpl)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#FAD6D6] bg-[#FEF2F2] text-[#DC2626] transition-colors hover:bg-[#FEE2E2] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      {hasPermission('campaigns:write') && (
                        <Link href={`/send?templateId=${tpl.id}`}>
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
        description="Use {{variable_name}} placeholders for dynamic player names, rewards, or event times."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Template Name *</label>
            <input
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="e.g. Diwali Bonus Alert (Hindi)"
              className={MODAL_INPUT_CLS}
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Language</label>
              <select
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
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                Associated Game (optional)
              </label>
              <select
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
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Title *</label>
            <input
              required
              maxLength={120}
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="{{player_name}}, your reward is waiting!"
              className={MODAL_INPUT_CLS}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Body *</label>
            <textarea
              required
              rows={3}
              maxLength={500}
              value={formBody}
              onChange={(e) => setFormBody(e.target.value)}
              placeholder="Claim {{reward_coins}} coins before tonight."
              className="w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] p-3.5 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
            />
          </div>

          {!liveVarCheck.valid && (
            <p className="text-xs font-medium text-[#DC2626]">{liveVarCheck.error}</p>
          )}
          {liveVarCheck.valid && liveVarCheck.variables.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-[#FAFBFD] p-3 text-xs">
              <span className="font-semibold text-[#5D657A]">Detected variables:</span>
              {liveVarCheck.variables.map((v) => (
                <span key={v} className="rounded-full bg-[#EEF0FF] px-2.5 py-0.5 font-mono text-[#4F46E5]">
                  {`{{${v}}}`}
                </span>
              ))}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Notification Type *
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#F4F5FA] p-1">
              {(
                [
                  { key: 'TEXT', label: 'Normal Text' },
                  { key: 'IMAGE', label: 'Image' },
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

          {(formNotificationType === 'IMAGE' || formNotificationType === 'IMAGE_URL') && (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className={formNotificationType === 'IMAGE' ? 'sm:col-span-2' : ''}>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#5D657A]">
                    Promotional Image URL * (HTTPS)
                  </label>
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
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4F46E5] hover:underline cursor-pointer"
                  >
                    <Upload className="h-3 w-3" />
                    {uploadingTemplateImage ? 'Uploading...' : 'Upload Image'}
                  </button>
                </div>
                <input
                  required
                  type="url"
                  value={formImageUrl}
                  onChange={(e) => setFormImageUrl(e.target.value)}
                  placeholder="https://cdn.emperorsmartsolutions.com/banner.jpg"
                  className={MODAL_INPUT_CLS}
                />
              </div>
              {formNotificationType === 'IMAGE_URL' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                    Click URL / Deep Link *
                  </label>
                  <input
                    required
                    value={formDeepLink}
                    onChange={(e) => setFormDeepLink(e.target.value)}
                    placeholder="https://... or essgame://rewards"
                    className={`${MODAL_INPUT_CLS} font-mono`}
                  />
                </div>
              )}
            </div>
          )}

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

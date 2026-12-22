'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Edit3, FileText, Plus, Search, Send, Trash2, Upload } from 'lucide-react';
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
import { ApiError, apiFetch, apiUploadNotificationImage } from '@/lib/api-client';
import { optimizeNotificationImageForMobile } from '@/lib/image-optimize';
import { formatIstDateTime, humanStatusLabel, languageLabel } from '@/lib/format';
import type { GameListItem, NotificationType, PaginationMeta, TemplateItem } from '@/lib/types';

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
      const qs = new URLSearchParams({ page: String(page), limit: '25' });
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
  }, [page, debouncedSearch, languageFilter, gameFilter]);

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

      <Card padding="p-3.5" className="mb-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search template name, title, or body..."
              className="h-9 w-full rounded-lg border border-[#CBD5E1] pr-3 pl-9 text-sm"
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
              className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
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
              className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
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
          title="No templates found"
          description="Create reusable English or Hindi templates so your team can launch consistent campaigns faster."
          action={
            canWrite ? (
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" /> Create Template
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {items.map((tpl) => (
              <Card key={tpl.id} className="flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold text-[#0F172A]">
                          {tpl.name}
                        </h3>
                        <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D4ED8]">
                          {languageLabel(tpl.language)}
                        </span>
                        <span className="rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#4338CA]">
                          {humanStatusLabel(
                            tpl.notificationType ||
                              (tpl.imageUrl && (tpl.clickUrl || tpl.deepLink)
                                ? 'IMAGE_URL'
                                : tpl.imageUrl
                                  ? 'IMAGE'
                                  : 'TEXT'),
                          )}
                        </span>
                        <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[11px] font-medium text-[#475569]">
                          {tpl.game ? tpl.game.name : 'General'}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-[#94A3B8]">
                        Updated {formatIstDateTime(tpl.updatedAt)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-xl border border-[#E4E8F0] bg-[#FAFBFD] p-3.5">
                    <p className="text-sm font-semibold text-[#0F172A]">{tpl.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#475569]">{tpl.body}</p>
                  </div>

                  {tpl.variablesSchemaJson.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#64748B]">Variables:</span>
                      {tpl.variablesSchemaJson.map((v) => (
                        <span
                          key={v}
                          className="rounded bg-[#FEF3C7] px-2 py-0.5 font-mono text-[11px] text-[#92400E]"
                        >
                          {`{{${v}}}`}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#E4E8F0] pt-3">
                  <span className="truncate font-mono text-[11px] text-[#64748B]">
                    {tpl.deepLink || 'No deep link'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {hasPermission('campaigns:write') && (
                      <Link href={`/send?templateId=${tpl.id}`}>
                        <Button variant="secondary" size="sm">
                          <Send className="h-3.5 w-3.5" /> Use
                        </Button>
                      </Link>
                    )}
                    {canWrite && (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit template ${tpl.name}`}
                          onClick={() => openEdit(tpl)}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete template ${tpl.name}`}
                          onClick={() => setDeleteTarget(tpl)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#B91C1C]" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            ))}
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
            <label className="mb-1 block text-xs font-semibold text-[#334155]">Template Name *</label>
            <input
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="e.g. Diwali Bonus Alert (Hindi)"
              className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">Language</label>
              <select
                value={formLanguage}
                onChange={(e) => setFormLanguage(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
              >
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="gu">Gujarati</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">
                Associated Game (optional)
              </label>
              <select
                value={formGameId}
                onChange={(e) => setFormGameId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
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
            <label className="mb-1 block text-xs font-semibold text-[#334155]">Title *</label>
            <input
              required
              maxLength={120}
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="{{player_name}}, your reward is waiting!"
              className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#334155]">Body *</label>
            <textarea
              required
              rows={3}
              maxLength={500}
              value={formBody}
              onChange={(e) => setFormBody(e.target.value)}
              placeholder="Claim {{reward_coins}} coins before tonight."
              className="w-full rounded-lg border border-[#CBD5E1] p-3 text-sm"
            />
          </div>

          {!liveVarCheck.valid && (
            <p className="text-xs font-medium text-[#B91C1C]">{liveVarCheck.error}</p>
          )}
          {liveVarCheck.valid && liveVarCheck.variables.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#FAFBFD] p-2.5 text-xs">
              <span className="font-semibold text-[#475569]">Detected variables:</span>
              {liveVarCheck.variables.map((v) => (
                <span key={v} className="rounded bg-[#EFF6FF] px-2 py-0.5 font-mono text-[#1D4ED8]">
                  {`{{${v}}}`}
                </span>
              ))}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#334155]">
              Notification Type *
            </label>
            <div className="grid grid-cols-3 gap-2">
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
                  className={`rounded-lg border px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                    formNotificationType === opt.key
                      ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'border-[#E4E8F0] bg-white text-[#475569]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {(formNotificationType === 'IMAGE' || formNotificationType === 'IMAGE_URL') && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className={formNotificationType === 'IMAGE' ? 'sm:col-span-2' : ''}>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#334155]">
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
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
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
                  className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
                />
              </div>
              {formNotificationType === 'IMAGE_URL' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#334155]">
                    Click URL / Deep Link *
                  </label>
                  <input
                    required
                    value={formDeepLink}
                    onChange={(e) => setFormDeepLink(e.target.value)}
                    placeholder="https://... or essgame://rewards"
                    className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 font-mono text-sm"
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

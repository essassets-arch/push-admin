'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Copy,
  Edit3,
  Gamepad2,
  Plus,
  Search,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  CircleActionIcon,
  EmptyState,
  ErrorState,
  Modal,
  PageHeader,
  PaginationBar,
  StatusBadge,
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
import { ApiError, apiFetch } from '@/lib/api-client';
import { formatIstDateTime, formatNumber } from '@/lib/format';
import type { GameListItem, PaginationMeta } from '@/lib/types';

const MODAL_INPUT_CLS =
  'h-10 w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]';

export default function GamesPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const canWrite = hasPermission('games:write');

  const [items, setItems] = useState<GameListItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [dateRange, setDateRange] = useState<DateRangeValue>(() => createDateRangeState('30d'));
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [targetingFilter, setTargetingFilter] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add / Edit Modals
  const [addOpen, setAddOpen] = useState(false);
  const [editGame, setEditGame] = useState<GameListItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // One-time Integration Key Modal
  const [createdKeyModal, setCreatedKeyModal] = useState<{
    gameName: string;
    keyId: string;
    secretPlaintext: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Form state
  const [formName, setFormName] = useState('');
  const [formSlug, setFormSlug] = useState('');
  const [formPackageId, setFormPackageId] = useState('');
  const [formFirebaseAppId, setFormFirebaseAppId] = useState('');
  const [formVersion, setFormVersion] = useState('1.0.0');
  const [formChannelId, setFormChannelId] = useState('ess_general_alerts');
  const [formDeepLinkScheme, setFormDeepLinkScheme] = useState('');
  const [formStatus, setFormStatus] = useState<'ACTIVE' | 'PAUSED' | 'DRAFT'>('DRAFT');
  const [formTargeting, setFormTargeting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [search]);

  const loadGames = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = appendDateRangeParams(
        new URLSearchParams({ page: String(page), limit: '25' }),
        dateRange,
      );
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      if (statusFilter) qs.set('status', statusFilter);
      if (targetingFilter) qs.set('targetingEnabled', targetingFilter);
      const res = await apiFetch<{ items: GameListItem[]; pagination: PaginationMeta }>(
        `/games?${qs.toString()}`,
      );
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load games.');
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, statusFilter, targetingFilter, dateRange]);

  useEffect(() => {
    void loadGames();
  }, [loadGames]);

  const openAddModal = () => {
    setFormName('');
    setFormSlug('');
    setFormPackageId('');
    setFormFirebaseAppId('');
    setFormVersion('1.0.0');
    setFormChannelId('ess_general_alerts');
    setFormDeepLinkScheme('');
    setFormStatus('DRAFT');
    setFormTargeting(false);
    setAddOpen(true);
  };

  const openEditModal = (g: GameListItem) => {
    setFormName(g.name);
    setFormVersion(g.currentVersion);
    setFormChannelId(g.defaultChannelId);
    setFormDeepLinkScheme(g.deepLinkScheme || '');
    setFormStatus(g.status === 'ARCHIVED' ? 'PAUSED' : g.status);
    setFormTargeting(g.targetingEnabled);
    setEditGame(g);
  };

  const handleCreateGame = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{
        game: GameListItem;
        initialSdkCredential: { keyId: string; secretPlaintext: string };
      }>('/games', {
        method: 'POST',
        body: {
          name: formName.trim(),
          slug: formSlug.trim().toLowerCase(),
          packageId: formPackageId.trim(),
          currentVersion: formVersion.trim() || '1.0.0',
          defaultChannelId: formChannelId.trim() || 'ess_general_alerts',
          deepLinkScheme: formDeepLinkScheme.trim() || undefined,
          firebaseAppId: formFirebaseAppId.trim() || undefined,
          status: formStatus,
          targetingEnabled: formTargeting,
        },
      });
      setAddOpen(false);
      setCreatedKeyModal({
        gameName: res.game.name,
        keyId: res.initialSdkCredential.keyId,
        secretPlaintext: res.initialSdkCredential.secretPlaintext,
      });
      pushToast({ type: 'success', title: 'Game registered', message: `${res.game.name} added to catalog.` });
      await loadGames();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not register game',
        message: err instanceof ApiError ? err.message : 'Please check your input fields.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editGame) return;
    setSaving(true);
    try {
      await apiFetch(`/games/${editGame.id}`, {
        method: 'PATCH',
        body: {
          name: formName.trim(),
          currentVersion: formVersion.trim(),
          defaultChannelId: formChannelId.trim(),
          deepLinkScheme: formDeepLinkScheme.trim() || undefined,
          status: formStatus,
          targetingEnabled: formTargeting,
        },
      });
      setEditGame(null);
      pushToast({ type: 'success', title: 'Game updated', message: 'Changes saved cleanly.' });
      await loadGames();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Update failed',
        message: err instanceof ApiError ? err.message : 'Could not update game.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleTargeting = async (g: GameListItem) => {
    if (!canWrite) return;
    setTogglingId(g.id);
    try {
      await apiFetch(`/games/${g.id}`, {
        method: 'PATCH',
        body: { targetingEnabled: !g.targetingEnabled },
      });
      setItems((prev) =>
        prev.map((row) =>
          row.id === g.id ? { ...row, targetingEnabled: !g.targetingEnabled } : row,
        ),
      );
      pushToast({
        type: 'success',
        title: !g.targetingEnabled ? 'Targeting enabled' : 'Targeting paused',
        message: `${g.name} is now ${!g.targetingEnabled ? 'eligible' : 'excluded'} for campaigns.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Toggle failed',
        message: err instanceof ApiError ? err.message : 'Unable to update game targeting.',
      });
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Games"
        subtitle="Manage all registered mobile games, Firebase App IDs, and per-game notification targeting."
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Games' }]}
        actions={
          canWrite ? (
            <Button onClick={openAddModal}>
              <Plus className="h-4 w-4" /> Add Game
            </Button>
          ) : undefined
        }
      />

      {/* Unified IST Date Range Filter Bar */}
      <DateRangeFilterBar
        value={dateRange}
        onChange={(next) => {
          setDateRange(next);
          setPage(1);
        }}
        idPrefix="games-date"
        className="mb-4"
      />

      {/* Filter Toolbar */}
      <Card padding="p-4" className="mb-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by game name or package ID..."
              className="h-10 w-full rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-4 pl-10 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="PAUSED">Paused</option>
              <option value="DRAFT">Draft</option>
            </select>
            <select
              aria-label="Filter by targeting"
              value={targetingFilter}
              onChange={(e) => {
                setTargetingFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-full border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-xs font-medium text-[#0E1117] focus:border-[#8B92F6] focus:bg-white"
            >
              <option value="">All Targeting</option>
              <option value="true">Targeting Enabled</option>
              <option value="false">Targeting Paused</option>
            </select>
          </div>
        </div>
      </Card>

      {loading ? (
        <TableSkeleton rows={8} cols={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadGames()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Gamepad2 className="h-5 w-5" />}
          title="No matching games found"
          description="Try clearing your search filters or register a new mobile game."
          action={
            canWrite ? (
              <Button size="sm" onClick={openAddModal}>
                <Plus className="h-3.5 w-3.5" /> Add Game
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card padding="p-0" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                <tr>
                  <th className="px-6 py-3.5">Game &amp; Package ID</th>
                  <th className="px-4 py-3.5">Firebase App ID</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">
                    Active / New ({formatDateRangeLabel(dateRange)})
                  </th>
                  <th className="px-4 py-3.5 text-center">Targeting</th>
                  <th className="px-6 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F9]">
                {items.map((g) => (
                  <tr key={g.id} className="group transition-colors hover:bg-[#F8F9FC]">
                    <td className="max-w-[380px] px-6 py-4">
                      <Link
                        href={`/games/${g.id}`}
                        className="block truncate font-semibold text-[#0E1117] transition-colors hover:text-[#4F46E5]"
                        title={g.name}
                      >
                        {g.name}
                      </Link>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span
                          className="max-w-[310px] truncate font-mono text-xs text-[#8E95A9]"
                          title={g.packageId}
                        >
                          {g.packageId}
                        </span>
                        <span className="shrink-0 rounded-full bg-[#F4F5FA] px-2 py-0.5 font-mono text-[10px] font-medium text-[#5D657A]">
                          v{g.currentVersion}
                        </span>
                      </div>
                    </td>
                    <td className="max-w-[290px] px-4 py-4">
                      {g.firebaseAppId ? (
                        <div>
                          <p
                            className="truncate font-mono text-xs text-[#5D657A]"
                            title={g.firebaseAppId}
                          >
                            {g.firebaseAppId}
                          </p>
                          <p
                            className="mt-0.5 truncate text-[11px] text-[#8E95A9]"
                            title={g.firebaseProjectId || ''}
                          >
                            {g.firebaseProjectId}
                          </p>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-[#B45309]">Not linked</span>
                      )}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <StatusBadge status={g.status} />
                      <p className="mt-1 font-mono text-[11px] text-[#8E95A9]">
                        {g.lastActivityAt ? formatIstDateTime(g.lastActivityAt) : 'No activity yet'}
                      </p>
                    </td>
                    <td className="px-4 py-4 text-right font-mono text-xs whitespace-nowrap tabular-nums">
                      <span className="font-semibold text-[#0E1117]">
                        {formatNumber(g.activeTokens ?? g.activeTokenCount ?? 0)}
                      </span>
                      <span className="mx-1.5 text-[#CBD1E0]">/</span>
                      <span className="text-[#8E95A9]">
                        {formatNumber(g.registeredInstallations ?? g.totalInstallations ?? 0)}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={g.targetingEnabled}
                        aria-label={`Toggle targeting for ${g.name}`}
                        disabled={!canWrite || togglingId === g.id}
                        onClick={() => void handleToggleTargeting(g)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                          g.targetingEnabled ? 'bg-[#111318]' : 'bg-[#DFE3EF]'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                            g.targetingEnabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </td>
                    <td className="px-6 py-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canWrite && (
                          <button
                            type="button"
                            aria-label={`Edit ${g.name}`}
                            onClick={() => openEditModal(g)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#EAECF4] bg-white text-[#5D657A] transition-colors hover:border-[#D5DAE8] hover:bg-[#F4F5FA] hover:text-[#0E1117] cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {g.targetingEnabled && hasPermission('campaigns:write') && (
                          <Link
                            href={`/send?gameId=${g.id}`}
                            title="Send push to this game"
                            aria-label={`Send push to ${g.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#DCE0FE] bg-[#F6F7FF] text-[#4F46E5] transition-colors hover:bg-[#EEF0FF]"
                          >
                            <Send className="h-3.5 w-3.5" />
                          </Link>
                        )}
                        <Link
                          href={`/games/${g.id}`}
                          aria-label={`Inspect ${g.name}`}
                          className="inline-flex"
                        >
                          <CircleActionIcon />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={pagination.page}
            limit={pagination.limit}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
          />
        </Card>
      )}

      {/* Add Game Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Register New Game"
        description="Add a new game to the central notification engine without any code changes."
      >
        <form onSubmit={handleCreateGame} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Game Name *</label>
              <input
                required
                value={formName}
                onChange={(e) => {
                  setFormName(e.target.value);
                  if (!formSlug) {
                    setFormSlug(
                      e.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '_')
                        .replace(/^_|_$/g, '')
                        .slice(0, 48),
                    );
                  }
                }}
                placeholder="e.g. Ludo Vibe"
                className={MODAL_INPUT_CLS}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                Unique Slug *
              </label>
              <input
                required
                value={formSlug}
                onChange={(e) => setFormSlug(e.target.value)}
                placeholder="e.g. ludo_vibe"
                className={`${MODAL_INPUT_CLS} font-mono`}
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Android Package ID *
            </label>
            <input
              required
              value={formPackageId}
              onChange={(e) => setFormPackageId(e.target.value)}
              placeholder="com.emperorsmartsolutions.ludovibe"
              className={`${MODAL_INPUT_CLS} font-mono`}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Firebase Android App ID (optional)
            </label>
            <input
              value={formFirebaseAppId}
              onChange={(e) => setFormFirebaseAppId(e.target.value)}
              placeholder="1:403886749307:android:..."
              className={`${MODAL_INPUT_CLS} font-mono`}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Version</label>
              <input
                value={formVersion}
                onChange={(e) => setFormVersion(e.target.value)}
                className={`${MODAL_INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Status</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as 'ACTIVE' | 'PAUSED' | 'DRAFT')}
                className={MODAL_INPUT_CLS}
              >
                <option value="DRAFT">Draft</option>
                <option value="ACTIVE">Active</option>
                <option value="PAUSED">Paused</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Deep-Link Scheme</label>
              <input
                value={formDeepLinkScheme}
                onChange={(e) => setFormDeepLinkScheme(e.target.value)}
                placeholder="ludovibe"
                className={`${MODAL_INPUT_CLS} font-mono`}
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-[#ECEEF5] bg-[#FAFBFD] p-3.5 text-xs text-[#5D657A]">
            <input
              type="checkbox"
              checked={formTargeting}
              onChange={(e) => setFormTargeting(e.target.checked)}
              className="h-4 w-4 accent-[#111318]"
            />
            Enable notification campaign targeting immediately (keep off for draft/unreleased games)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Register Game
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Game Modal */}
      <Modal
        open={Boolean(editGame)}
        onClose={() => setEditGame(null)}
        title={`Edit ${editGame?.name || 'Game'}`}
        description={editGame?.packageId}
      >
        <form onSubmit={handleUpdateGame} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Game Name</label>
            <input
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Current Version</label>
              <input
                value={formVersion}
                onChange={(e) => setFormVersion(e.target.value)}
                className={`${MODAL_INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Status</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as 'ACTIVE' | 'PAUSED' | 'DRAFT')}
                className={MODAL_INPUT_CLS}
              >
                <option value="ACTIVE">Active</option>
                <option value="PAUSED">Paused</option>
                <option value="DRAFT">Draft</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                Notification Channel
              </label>
              <input
                value={formChannelId}
                onChange={(e) => setFormChannelId(e.target.value)}
                className={`${MODAL_INPUT_CLS} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
                Deep-Link Scheme
              </label>
              <input
                value={formDeepLinkScheme}
                onChange={(e) => setFormDeepLinkScheme(e.target.value)}
                className={`${MODAL_INPUT_CLS} font-mono`}
              />
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-[#ECEEF5] bg-[#FAFBFD] p-3.5 text-xs text-[#5D657A]">
            <input
              type="checkbox"
              checked={formTargeting}
              onChange={(e) => setFormTargeting(e.target.checked)}
              className="h-4 w-4 accent-[#111318]"
            />
            Allow this game to receive notification campaigns
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditGame(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* One-Time Integration Credential Reveal Modal */}
      <Modal
        open={Boolean(createdKeyModal)}
        onClose={() => {
          setCreatedKeyModal(null);
          setCopiedKey(false);
        }}
        title="Save Game Integration Credentials"
        description={`Store these credentials securely for ${createdKeyModal?.gameName || 'this game'}. The secret will not be shown again.`}
      >
        {createdKeyModal && (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-2xl border border-[#FDE8C0] bg-[#FFF8EB] p-3.5 text-xs text-[#92400E]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Copy and store this key pair now. Once you close this window, the secret cannot be viewed again.</span>
            </div>
            <div className="space-y-2.5 rounded-2xl border border-[#ECEEF5] bg-[#FAFBFD] p-4 font-mono text-xs">
              <div>
                <p className="font-sans text-[11px] font-semibold text-[#8E95A9]">Key ID</p>
                <p className="mt-0.5 break-all text-[#0E1117]">{createdKeyModal.keyId}</p>
              </div>
              <div className="border-t border-[#ECEEF5] pt-2.5">
                <p className="font-sans text-[11px] font-semibold text-[#8E95A9]">Signing Secret</p>
                <p className="mt-0.5 break-all text-[#0E1117]">{createdKeyModal.secretPlaintext}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  navigator.clipboard
                    .writeText(`Key ID: ${createdKeyModal.keyId}\nSecret: ${createdKeyModal.secretPlaintext}`)
                    .then(() => setCopiedKey(true))
                    .catch(() => undefined);
                }}
              >
                {copiedKey ? <Check className="h-4 w-4 text-[#15803D]" /> : <Copy className="h-4 w-4" />}
                {copiedKey ? 'Copied' : 'Copy Credentials'}
              </Button>
              <Button
                onClick={() => {
                  setCreatedKeyModal(null);
                  setCopiedKey(false);
                }}
              >
                Done
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

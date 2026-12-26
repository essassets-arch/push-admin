'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Flame,
  Plus,
  Search,
  Shield,
  Users,
} from 'lucide-react';
import type { AdminRoleCode } from '@ess-push/shared';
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
  SlideOverDrawer,
  StatusBadge,
  TableSkeleton,
  useToast,
} from '@/components/ui/Primitives';
import { ApiError, apiFetch } from '@/lib/api-client';
import { formatIstDateTime, humanRoleLabel } from '@/lib/format';
import type {
  AdminAccountItem,
  AuditLogItem,
  FirebaseProjectsResponse,
  PaginationMeta,
} from '@/lib/types';

type TabKey = 'team' | 'firebase' | 'activity';

const MODAL_INPUT_CLS =
  'h-10 w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 text-sm text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]';

export default function AdminsAndSettingsPage() {
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();

  const canReadAdmins = hasPermission('admins:read');
  const canManageAdmins = hasPermission('admins:manage');
  const canReadFirebase = hasPermission('firebase:read');
  const canReadAudit = hasPermission('audit:read');

  const defaultTab: TabKey = canReadAdmins
    ? 'team'
    : canReadFirebase
      ? 'firebase'
      : 'activity';
  const [activeTab, setActiveTab] = useState<TabKey>(defaultTab);

  // Team state
  const [admins, setAdmins] = useState<AdminAccountItem[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editAdmin, setEditAdmin] = useState<AdminAccountItem | null>(null);
  const [savingAdmin, setSavingAdmin] = useState(false);

  const [formEmail, setFormEmail] = useState('');
  const [formName, setFormName] = useState('');
  const [formRole, setFormRole] = useState<AdminRoleCode>('CAMPAIGN_MANAGER');
  const [formStatus, setFormStatus] = useState<'ACTIVE' | 'DISABLED' | 'LOCKED'>('ACTIVE');
  const [formPassword, setFormPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Firebase status state
  const [fbData, setFbData] = useState<FirebaseProjectsResponse | null>(null);
  const [loadingFb, setLoadingFb] = useState(false);

  // Activity Log state
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [logPagination, setLogPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [logPage, setLogPage] = useState(1);
  const [logSearch, setLogSearch] = useState('');
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [inspectLog, setInspectLog] = useState<AuditLogItem | null>(null);

  const loadAdmins = useCallback(async () => {
    if (!canReadAdmins) return;
    setLoadingAdmins(true);
    setAdminError(null);
    try {
      const res = await apiFetch<{ items: AdminAccountItem[] }>('/admins?limit=50');
      setAdmins(res.items);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to load team accounts.');
    } finally {
      setLoadingAdmins(false);
    }
  }, [canReadAdmins]);

  const loadFirebase = useCallback(async () => {
    if (!canReadFirebase) return;
    setLoadingFb(true);
    try {
      const res = await apiFetch<FirebaseProjectsResponse>('/firebase/projects');
      setFbData(res);
    } catch {
      setFbData(null);
    } finally {
      setLoadingFb(false);
    }
  }, [canReadFirebase]);

  const loadLogs = useCallback(async () => {
    if (!canReadAudit) return;
    setLoadingLogs(true);
    try {
      const qs = new URLSearchParams({ page: String(logPage), limit: '25' });
      if (logSearch.trim()) qs.set('search', logSearch.trim());
      const res = await apiFetch<{ items: AuditLogItem[]; pagination: PaginationMeta }>(
        `/audit-logs?${qs.toString()}`,
      );
      setLogs(res.items);
      setLogPagination(res.pagination);
    } catch {
      setLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }, [canReadAudit, logPage, logSearch]);

  useEffect(() => {
    if (activeTab === 'team') void loadAdmins();
    if (activeTab === 'firebase') void loadFirebase();
    if (activeTab === 'activity') void loadLogs();
  }, [activeTab, loadAdmins, loadFirebase, loadLogs]);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAdmin(true);
    try {
      await apiFetch('/admins', {
        method: 'POST',
        body: {
          email: formEmail.trim().toLowerCase(),
          fullName: formName.trim(),
          password: formPassword,
          roleCode: formRole,
        },
      });
      setAddOpen(false);
      pushToast({ type: 'success', title: 'Team member added' });
      await loadAdmins();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not add team member',
        message: err instanceof ApiError ? err.message : 'Please check all fields.',
      });
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleUpdateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAdmin) return;
    setSavingAdmin(true);
    try {
      await apiFetch(`/admins/${editAdmin.id}`, {
        method: 'PATCH',
        body: {
          fullName: formName.trim(),
          roleCode: formRole,
          status: formStatus,
          ...(formPassword.trim() ? { password: formPassword } : {}),
        },
      });
      setEditAdmin(null);
      pushToast({ type: 'success', title: 'Account updated' });
      await loadAdmins();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Update failed',
        message: err instanceof ApiError ? err.message : 'Could not update account.',
      });
    } finally {
      setSavingAdmin(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Admins & Settings"
        subtitle="Manage studio team permissions, inspect Firebase project status, and review the activity log."
        breadcrumbs={[{ label: 'Overview', href: '/overview' }, { label: 'Admins & Settings' }]}
        actions={
          activeTab === 'team' && canManageAdmins ? (
            <Button
              onClick={() => {
                setFormEmail('');
                setFormName('');
                setFormRole('CAMPAIGN_MANAGER');
                setFormPassword('');
                setShowPass(false);
                setAddOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Add Team Member
            </Button>
          ) : undefined
        }
      />

      {/* Pillio Segmented Tabs */}
      <div className="mb-6 inline-flex flex-wrap items-center gap-1 rounded-full border border-[#ECEEF5] bg-white p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        {canReadAdmins && (
          <button
            type="button"
            onClick={() => setActiveTab('team')}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'team'
                ? 'bg-[#111318] text-white shadow-xs'
                : 'text-[#5D657A] hover:bg-[#F4F5FA] hover:text-[#0E1117]'
            }`}
          >
            <Users className="h-3.5 w-3.5" /> Team Accounts
          </button>
        )}
        {canReadFirebase && (
          <button
            type="button"
            onClick={() => setActiveTab('firebase')}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'firebase'
                ? 'bg-[#111318] text-white shadow-xs'
                : 'text-[#5D657A] hover:bg-[#F4F5FA] hover:text-[#0E1117]'
            }`}
          >
            <Flame className="h-3.5 w-3.5" /> Firebase Connection
          </button>
        )}
        {canReadAudit && (
          <button
            type="button"
            onClick={() => setActiveTab('activity')}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'activity'
                ? 'bg-[#111318] text-white shadow-xs'
                : 'text-[#5D657A] hover:bg-[#F4F5FA] hover:text-[#0E1117]'
            }`}
          >
            <Shield className="h-3.5 w-3.5" /> Activity Log
          </button>
        )}
      </div>

      {/* TAB 1: TEAM ACCOUNTS */}
      {activeTab === 'team' && (
        loadingAdmins ? (
          <TableSkeleton rows={4} cols={5} />
        ) : adminError ? (
          <ErrorState message={adminError} onRetry={() => void loadAdmins()} />
        ) : (
          <Card padding="p-0" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                  <tr>
                    <th className="px-6 py-3.5">Team Member</th>
                    <th className="px-4 py-3.5">Role</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5">Last Sign-In (IST)</th>
                    <th className="px-6 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F9]">
                  {admins.map((a) => (
                    <tr key={a.id} className="transition-colors hover:bg-[#F8F9FC]">
                      <td className="px-6 py-4">
                        <p className="font-semibold text-[#0E1117]">{a.fullName}</p>
                        <p className="mt-0.5 text-xs text-[#8E95A9]">{a.email}</p>
                      </td>
                      <td className="px-4 py-4">
                        <span className="rounded-full bg-[#EEF0FF] px-3 py-1 text-xs font-semibold text-[#4F46E5]">
                          {humanRoleLabel(a.role.code)}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge status={a.status} />
                      </td>
                      <td className="px-4 py-4 font-mono text-xs text-[#5D657A]">
                        {a.lastLoginAt ? formatIstDateTime(a.lastLoginAt) : 'Never signed in'}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {canManageAdmins && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setEditAdmin(a);
                              setFormName(a.fullName);
                              setFormRole(a.role.code);
                              setFormStatus(a.status);
                              setFormPassword('');
                              setShowPass(false);
                            }}
                          >
                            <Edit3 className="h-3.5 w-3.5" /> Edit
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      )}

      {/* TAB 2: FIREBASE CONNECTION */}
      {activeTab === 'firebase' && (
        loadingFb ? (
          <TableSkeleton rows={6} cols={4} />
        ) : !fbData ? (
          <ErrorState message="Unable to load Firebase project status." onRetry={() => void loadFirebase()} />
        ) : (
          <div className="space-y-6">
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EDFBF3] text-[#15803D]">
                    <CheckCircle2 className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0E1117]">
                      {fbData.projects[0]?.displayName || 'ESS-MULTIGAME-NOTIFICATIONS'}
                    </h2>
                    <p className="mt-0.5 font-mono text-xs text-[#8E95A9]">
                      Project ID: {fbData.runtimeStatus.projectId} · Sender ID:{' '}
                      {fbData.projects[0]?.projectNumber || '403886749307'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    status={fbData.runtimeStatus.initialized ? 'ACTIVE' : 'FAILED'}
                    label={fbData.runtimeStatus.initialized ? 'Connected' : 'Not Connected'}
                  />
                  {fbData.runtimeStatus.dryRun && (
                    <StatusBadge status="SCHEDULED" label="Dry-Run Mode Active" />
                  )}
                </div>
              </div>
            </Card>

            <Card padding="p-0" className="overflow-hidden">
              <div className="border-b border-[#F1F3F9] px-6 py-5">
                <h3 className="font-display text-base font-bold text-[#0E1117]">
                  Registered Applications ({fbData.projects[0]?.androidApps.length || 0})
                </h3>
                <p className="mt-0.5 text-xs text-[#8E95A9]">
                  All titles share one central Firebase project with separate per-game registrations.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                    <tr>
                      <th className="px-6 py-3.5">Application Name</th>
                      <th className="px-4 py-3.5">Package / Bundle ID</th>
                      <th className="px-4 py-3.5">Firebase App ID</th>
                      <th className="px-6 py-3.5 text-right">Targeting</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {(fbData.projects[0]?.androidApps || []).map((app) => {
                      const linkedGame = app.gameLinks[0]?.game;
                      return (
                        <tr key={app.id} className="transition-colors hover:bg-[#F8F9FC]">
                          <td className="px-6 py-3.5 font-semibold text-[#0E1117]">
                            {app.displayName}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-xs text-[#5D657A]">
                            {app.packageName}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-xs text-[#5D657A]">
                            {app.firebaseAppId}
                          </td>
                          <td className="px-6 py-3.5 text-right">
                            <StatusBadge
                              status={linkedGame?.targetingEnabled ? 'ACTIVE' : 'PAUSED'}
                              label={linkedGame?.targetingEnabled ? 'Enabled' : 'Paused'}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )
      )}

      {/* TAB 3: ACTIVITY LOG */}
      {activeTab === 'activity' && (
        <div className="space-y-4">
          <Card padding="p-4">
            <div className="relative w-full max-w-xl">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#8E95A9]" />
              <input
                value={logSearch}
                onChange={(e) => {
                  setLogSearch(e.target.value);
                  setLogPage(1);
                }}
                placeholder="Filter by action, resource ID, or actor email..."
                className="h-10 w-full rounded-full border border-[#E2E5F0] bg-[#FAFBFD] pr-4 pl-10 text-xs text-[#0E1117] placeholder:text-[#9DA4B8] focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]"
              />
            </div>
          </Card>

          {loadingLogs ? (
            <TableSkeleton rows={6} cols={5} />
          ) : logs.length === 0 ? (
            <EmptyState
              icon={<Shield className="h-5 w-5" />}
              title="No activity entries found"
              description="Administrative actions across games, campaigns, schedules, and accounts are recorded here."
            />
          ) : (
            <Card padding="p-0" className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                    <tr>
                      <th className="px-6 py-3.5">Action</th>
                      <th className="px-4 py-3.5">Actor</th>
                      <th className="px-4 py-3.5">Resource</th>
                      <th className="px-6 py-3.5 text-right">Time (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {logs.map((entry) => (
                      <tr
                        key={entry.id}
                        onClick={() => setInspectLog(entry)}
                        className="group cursor-pointer transition-colors hover:bg-[#F8F9FC]"
                      >
                        <td className="px-6 py-3.5 font-mono text-xs font-semibold text-[#0E1117]">
                          {entry.action}
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <p className="font-medium text-[#0E1117]">{entry.actorEmail}</p>
                          <p className="mt-0.5 text-[#8E95A9]">{humanRoleLabel(entry.actorRole)}</p>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs text-[#5D657A]">
                          {entry.resourceType} · {entry.resourceId.slice(0, 14)}…
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2.5">
                            <span className="font-mono text-xs text-[#8E95A9] tabular-nums">
                              {formatIstDateTime(entry.createdAt)}
                            </span>
                            <CircleActionIcon className="h-7 w-7" />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={logPagination.page}
                limit={logPagination.limit}
                total={logPagination.total}
                totalPages={logPagination.totalPages}
                onPageChange={setLogPage}
              />
            </Card>
          )}
        </div>
      )}

      {/* Add Team Member Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Team Member">
        <form onSubmit={handleCreateAdmin} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Full Name *</label>
            <input
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Work Email *</label>
            <input
              required
              type="email"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Role *</label>
            <select
              value={formRole}
              onChange={(e) => setFormRole(e.target.value as AdminRoleCode)}
              className={MODAL_INPUT_CLS}
            >
              <option value="SUPER_ADMIN">Super Admin</option>
              <option value="ADMIN">Admin</option>
              <option value="CAMPAIGN_MANAGER">Campaign Manager</option>
              <option value="VIEWER">Viewer</option>
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Password * (min 10 characters)
            </label>
            <div className="relative">
              <input
                required
                minLength={10}
                type={showPass ? 'text' : 'password'}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                className={`${MODAL_INPUT_CLS} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1.5 text-[#8E95A9] hover:bg-[#ECEEF5] hover:text-[#0E1117] cursor-pointer"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingAdmin}>
              Create Account
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Team Member Modal */}
      <Modal
        open={Boolean(editAdmin)}
        onClose={() => setEditAdmin(null)}
        title={`Edit ${editAdmin?.fullName || 'Account'}`}
        description={editAdmin?.email}
      >
        <form onSubmit={handleUpdateAdmin} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Full Name</label>
            <input
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Role</label>
              <select
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as AdminRoleCode)}
                className={MODAL_INPUT_CLS}
              >
                <option value="SUPER_ADMIN">Super Admin</option>
                <option value="ADMIN">Admin</option>
                <option value="CAMPAIGN_MANAGER">Campaign Manager</option>
                <option value="VIEWER">Viewer</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">Status</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as 'ACTIVE' | 'DISABLED' | 'LOCKED')}
                className={MODAL_INPUT_CLS}
              >
                <option value="ACTIVE">Active</option>
                <option value="DISABLED">Disabled</option>
                <option value="LOCKED">Locked</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Reset Password (optional, leave blank to keep current)
            </label>
            <div className="relative">
              <input
                minLength={10}
                type={showPass ? 'text' : 'password'}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                placeholder="Optional new password"
                className={`${MODAL_INPUT_CLS} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1.5 text-[#8E95A9] hover:bg-[#ECEEF5] hover:text-[#0E1117] cursor-pointer"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditAdmin(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingAdmin}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Activity Detail Drawer */}
      <SlideOverDrawer
        open={Boolean(inspectLog)}
        onClose={() => setInspectLog(null)}
        title={inspectLog?.action || 'Activity Entry'}
        subtitle={inspectLog ? formatIstDateTime(inspectLog.createdAt) : undefined}
      >
        {inspectLog && (
          <div className="space-y-4 text-xs">
            <dl className="divide-y divide-[#F1F3F9] rounded-[20px] border border-[#ECEEF5] bg-[#FAFBFD] px-4">
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">Actor</dt>
                <dd className="font-medium text-[#0E1117]">{inspectLog.actorEmail}</dd>
              </div>
              <div className="flex justify-between py-3">
                <dt className="text-[#8E95A9]">Role</dt>
                <dd className="text-[#0E1117]">{humanRoleLabel(inspectLog.actorRole)}</dd>
              </div>
              <div className="flex justify-between gap-3 py-3">
                <dt className="shrink-0 text-[#8E95A9]">Resource</dt>
                <dd className="truncate font-mono text-[#0E1117]">
                  {inspectLog.resourceType} ({inspectLog.resourceId})
                </dd>
              </div>
            </dl>
            {inspectLog.beforeJson !== null && (
              <div>
                <p className="mb-1.5 font-semibold text-[#8E95A9]">Before</p>
                <pre className="overflow-x-auto rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-4 font-mono text-[11px] text-[#5D657A]">
                  {JSON.stringify(inspectLog.beforeJson, null, 2)}
                </pre>
              </div>
            )}
            {inspectLog.afterJson !== null && (
              <div>
                <p className="mb-1.5 font-semibold text-[#8E95A9]">After</p>
                <pre className="overflow-x-auto rounded-[18px] border border-[#ECEEF5] bg-[#FAFBFD] p-4 font-mono text-[11px] text-[#5D657A]">
                  {JSON.stringify(inspectLog.afterJson, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}

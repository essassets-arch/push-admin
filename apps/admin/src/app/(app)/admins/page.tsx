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

      {/* Tabs */}
      <div className="mb-6 flex flex-wrap items-center gap-2 border-b border-[#E4E8F0]">
        {canReadAdmins && (
          <button
            type="button"
            onClick={() => setActiveTab('team')}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold cursor-pointer ${
              activeTab === 'team'
                ? 'border-[#1D4ED8] text-[#1D4ED8]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Users className="h-4 w-4" /> Team Accounts
          </button>
        )}
        {canReadFirebase && (
          <button
            type="button"
            onClick={() => setActiveTab('firebase')}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold cursor-pointer ${
              activeTab === 'firebase'
                ? 'border-[#1D4ED8] text-[#1D4ED8]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Flame className="h-4 w-4" /> Firebase Connection
          </button>
        )}
        {canReadAudit && (
          <button
            type="button"
            onClick={() => setActiveTab('activity')}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold cursor-pointer ${
              activeTab === 'activity'
                ? 'border-[#1D4ED8] text-[#1D4ED8]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Shield className="h-4 w-4" /> Activity Log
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
                <thead className="border-b border-[#E4E8F0] bg-[#FAFBFD] text-xs font-semibold text-[#64748B]">
                  <tr>
                    <th className="px-5 py-3">Team Member</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Last Sign-In (IST)</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E8F0]">
                  {admins.map((a) => (
                    <tr key={a.id} className="hover:bg-[#FAFBFD]">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-[#0F172A]">{a.fullName}</p>
                        <p className="text-xs text-[#64748B]">{a.email}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="rounded-md bg-[#EFF6FF] px-2.5 py-1 text-xs font-semibold text-[#1D4ED8]">
                          {humanRoleLabel(a.role.code)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={a.status} />
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-[#475569]">
                        {a.lastLoginAt ? formatIstDateTime(a.lastLoginAt) : 'Never signed in'}
                      </td>
                      <td className="px-5 py-3.5 text-right">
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
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#DCFCE7] text-[#15803D]">
                    <CheckCircle2 className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0F172A]">
                      {fbData.projects[0]?.displayName || 'ESS-MULTIGAME-NOTIFICATIONS'}
                    </h2>
                    <p className="font-mono text-xs text-[#64748B]">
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
              <div className="border-b border-[#E4E8F0] px-5 py-4">
                <h3 className="font-display text-base font-bold text-[#0F172A]">
                  Registered Android Applications ({fbData.projects[0]?.androidApps.length || 0})
                </h3>
                <p className="text-xs text-[#64748B]">
                  All titles share one central Firebase project with separate per-game registrations.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#E4E8F0] bg-[#FAFBFD] text-xs font-semibold text-[#64748B]">
                    <tr>
                      <th className="px-5 py-3">Application Name</th>
                      <th className="px-4 py-3">Android Package ID</th>
                      <th className="px-4 py-3">Firebase App ID</th>
                      <th className="px-5 py-3 text-right">Targeting</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E8F0]">
                    {(fbData.projects[0]?.androidApps || []).map((app) => {
                      const linkedGame = app.gameLinks[0]?.game;
                      return (
                        <tr key={app.id} className="hover:bg-[#FAFBFD]">
                          <td className="px-5 py-3 font-semibold text-[#0F172A]">
                            {app.displayName}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-[#475569]">
                            {app.packageName}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-[#334155]">
                            {app.firebaseAppId}
                          </td>
                          <td className="px-5 py-3 text-right">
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
          <Card padding="p-3.5">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
              <input
                value={logSearch}
                onChange={(e) => {
                  setLogSearch(e.target.value);
                  setLogPage(1);
                }}
                placeholder="Filter by action, resource ID, or actor email..."
                className="h-9 w-full rounded-lg border border-[#CBD5E1] pr-3 pl-9 text-sm"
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
                  <thead className="border-b border-[#E4E8F0] bg-[#FAFBFD] text-xs font-semibold text-[#64748B]">
                    <tr>
                      <th className="px-5 py-3">Action</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Resource</th>
                      <th className="px-5 py-3 text-right">Time (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E8F0]">
                    {logs.map((entry) => (
                      <tr
                        key={entry.id}
                        onClick={() => setInspectLog(entry)}
                        className="cursor-pointer hover:bg-[#FAFBFD]"
                      >
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-[#0F172A]">
                          {entry.action}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p className="font-medium text-[#0F172A]">{entry.actorEmail}</p>
                          <p className="text-[#64748B]">{humanRoleLabel(entry.actorRole)}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#475569]">
                          {entry.resourceType} · {entry.resourceId.slice(0, 14)}…
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs text-[#64748B] tabular-nums">
                          {formatIstDateTime(entry.createdAt)}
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
            <label className="mb-1 block text-xs font-semibold text-[#334155]">Full Name *</label>
            <input
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#334155]">Work Email *</label>
            <input
              required
              type="email"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#334155]">Role *</label>
            <select
              value={formRole}
              onChange={(e) => setFormRole(e.target.value as AdminRoleCode)}
              className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
            >
              <option value="SUPER_ADMIN">Super Admin</option>
              <option value="ADMIN">Admin</option>
              <option value="CAMPAIGN_MANAGER">Campaign Manager</option>
              <option value="VIEWER">Viewer</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#334155]">
              Password * (min 10 characters)
            </label>
            <div className="relative">
              <input
                required
                minLength={10}
                type={showPass ? 'text' : 'password'}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#CBD5E1] pr-10 pl-3 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute top-1/2 right-2 -translate-y-1/2 p-1 text-[#64748B] cursor-pointer"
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
            <label className="mb-1 block text-xs font-semibold text-[#334155]">Full Name</label>
            <input
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">Role</label>
              <select
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as AdminRoleCode)}
                className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
              >
                <option value="SUPER_ADMIN">Super Admin</option>
                <option value="ADMIN">Admin</option>
                <option value="CAMPAIGN_MANAGER">Campaign Manager</option>
                <option value="VIEWER">Viewer</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#334155]">Status</label>
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as 'ACTIVE' | 'DISABLED' | 'LOCKED')}
                className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm"
              >
                <option value="ACTIVE">Active</option>
                <option value="DISABLED">Disabled</option>
                <option value="LOCKED">Locked</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#334155]">
              Reset Password (optional, leave blank to keep current)
            </label>
            <div className="relative">
              <input
                minLength={10}
                type={showPass ? 'text' : 'password'}
                value={formPassword}
                onChange={(e) => setFormPassword(e.target.value)}
                placeholder="Optional new password"
                className="h-9 w-full rounded-lg border border-[#CBD5E1] pr-10 pl-3 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute top-1/2 right-2 -translate-y-1/2 p-1 text-[#64748B] cursor-pointer"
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
            <dl className="divide-y divide-[#E4E8F0] rounded-xl border border-[#E4E8F0] px-4">
              <div className="flex justify-between py-2.5">
                <dt className="text-[#64748B]">Actor</dt>
                <dd className="font-medium text-[#0F172A]">{inspectLog.actorEmail}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[#64748B]">Role</dt>
                <dd className="text-[#0F172A]">{humanRoleLabel(inspectLog.actorRole)}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-[#64748B]">Resource</dt>
                <dd className="font-mono text-[#0F172A]">
                  {inspectLog.resourceType} ({inspectLog.resourceId})
                </dd>
              </div>
            </dl>
            {inspectLog.beforeJson !== null && (
              <div>
                <p className="mb-1.5 font-semibold text-[#64748B]">Before</p>
                <pre className="overflow-x-auto rounded-xl bg-[#F8FAFC] p-3 font-mono text-[11px] text-[#334155]">
                  {JSON.stringify(inspectLog.beforeJson, null, 2)}
                </pre>
              </div>
            )}
            {inspectLog.afterJson !== null && (
              <div>
                <p className="mb-1.5 font-semibold text-[#64748B]">After</p>
                <pre className="overflow-x-auto rounded-xl bg-[#F8FAFC] p-3 font-mono text-[11px] text-[#334155]">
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

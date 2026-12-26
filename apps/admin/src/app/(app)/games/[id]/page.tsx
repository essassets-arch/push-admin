'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  BellRing,
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  Send,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '@/components/auth/AuthContext';
import {
  Button,
  Card,
  ConfirmDialog,
  ErrorState,
  Modal,
  PageHeader,
  StatCard,
  StatusBadge,
  TableSkeleton,
  useToast,
} from '@/components/ui/Primitives';
import { ApiError, apiFetch } from '@/lib/api-client';
import { formatIstDateTime, formatNumber, formatPercent } from '@/lib/format';
import type { GameDetailResponse } from '@/lib/types';

const MODAL_INPUT_CLS =
  'h-10 w-full rounded-xl border border-[#E2E5F0] bg-[#FAFBFD] px-3.5 font-mono text-xs text-[#0E1117] placeholder:text-[#9DA4B8] transition-all focus:border-[#8B92F6] focus:bg-white focus:ring-2 focus:ring-[#EEF0FF]';

export default function GameDetailPage() {
  const params = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const { pushToast } = useToast();
  const canWrite = hasPermission('games:write');

  const [detail, setDetail] = useState<GameDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'keys'>('overview');
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotatedSecret, setRotatedSecret] = useState<{
    keyId: string;
    secretPlaintext: string;
    previousKeyGraceUntil: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // iOS Firebase App Link modal
  const [iosModalOpen, setIosModalOpen] = useState(false);
  const [iosAppIdInput, setIosAppIdInput] = useState('');
  const [iosBundleIdInput, setIosBundleIdInput] = useState('');
  const [iosTeamIdInput, setIosTeamIdInput] = useState('');
  const [linkingIos, setLinkingIos] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<GameDetailResponse>(`/games/${params.id}`);
      setDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load game details.');
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleRotateKey = async () => {
    setRotating(true);
    try {
      const res = await apiFetch<{
        keyId: string;
        secretPlaintext: string;
        previousKeyGraceUntil: string;
      }>(`/games/${params.id}/sdk-keys/rotate`, { method: 'POST' });
      setConfirmRotate(false);
      setRotatedSecret(res);
      pushToast({
        type: 'success',
        title: 'Integration key rotated',
        message: 'Previous key remains valid during the 14-day grace window.',
      });
      await loadDetail();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Key rotation failed',
        message: err instanceof ApiError ? err.message : 'Could not rotate key.',
      });
    } finally {
      setRotating(false);
    }
  };

  if (loading) return <TableSkeleton rows={6} cols={4} />;
  if (error || !detail) {
    return <ErrorState message={error || 'Game not found.'} onRetry={() => void loadDetail()} />;
  }

  const { game, statistics: st } = detail;
  const androidFb =
    game.firebaseLinks.find(
      (l) => l.isPrimary && (l.firebaseAndroidApp.platform ?? 'ANDROID') === 'ANDROID',
    ) ??
    game.firebaseLinks.find((l) => (l.firebaseAndroidApp.platform ?? 'ANDROID') === 'ANDROID');
  const iosFb =
    game.firebaseLinks.find(
      (l) => l.isPrimary && l.firebaseAndroidApp.platform === 'IOS',
    ) ?? game.firebaseLinks.find((l) => l.firebaseAndroidApp.platform === 'IOS');
  const primaryFb = androidFb ?? iosFb ?? game.firebaseLinks[0];

  const openIosLinkModal = () => {
    setIosAppIdInput(iosFb?.firebaseAndroidApp.firebaseAppId || '');
    setIosBundleIdInput(iosFb?.firebaseAndroidApp.packageName || game.packageId);
    setIosTeamIdInput(iosFb?.firebaseAndroidApp.appleTeamId || '');
    setIosModalOpen(true);
  };

  const handleLinkIosApp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkingIos(true);
    try {
      await apiFetch(`/games/${game.id}/firebase-apps`, {
        method: 'POST',
        body: {
          platform: 'IOS',
          firebaseAppId: iosAppIdInput.trim(),
          packageName: iosBundleIdInput.trim() || game.packageId,
          appleTeamId: iosTeamIdInput.trim() || undefined,
        },
      });
      setIosModalOpen(false);
      pushToast({
        type: 'success',
        title: 'iOS app linked',
        message: `${game.name} now accepts iOS registrations and push campaigns.`,
      });
      await loadDetail();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Could not link iOS app',
        message: err instanceof ApiError ? err.message : 'Check the iOS App ID format.',
      });
    } finally {
      setLinkingIos(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={game.name}
        subtitle={`${game.packageId} · Version ${game.currentVersion}`}
        breadcrumbs={[
          { label: 'Overview', href: '/overview' },
          { label: 'Games', href: '/games' },
          { label: game.name },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/devices?gameId=${game.id}`}>
              <Button variant="secondary" size="sm">
                <Smartphone className="h-3.5 w-3.5" /> View Devices
              </Button>
            </Link>
            <Link href={`/campaigns?gameId=${game.id}`}>
              <Button variant="secondary" size="sm">
                <BellRing className="h-3.5 w-3.5" /> Game Campaigns
              </Button>
            </Link>
            {game.targetingEnabled && hasPermission('campaigns:write') && (
              <Link href={`/send?gameId=${game.id}`}>
                <Button size="sm">
                  <Send className="h-3.5 w-3.5" /> Send Notification
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {/* Pillio Segmented Tabs */}
      <div className="mb-6 inline-flex items-center gap-1 rounded-full border border-[#ECEEF5] bg-white p-1.5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`rounded-full px-5 py-2 text-xs font-semibold transition-all cursor-pointer ${
            activeTab === 'overview'
              ? 'bg-[#111318] text-white shadow-xs'
              : 'text-[#5D657A] hover:bg-[#F4F5FA] hover:text-[#0E1117]'
          }`}
        >
          Overview &amp; Stats
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('keys')}
          className={`rounded-full px-5 py-2 text-xs font-semibold transition-all cursor-pointer ${
            activeTab === 'keys'
              ? 'bg-[#111318] text-white shadow-xs'
              : 'text-[#5D657A] hover:bg-[#F4F5FA] hover:text-[#0E1117]'
          }`}
        >
          Integration Keys ({game.sdkKeys.length})
        </button>
      </div>

      {activeTab === 'overview' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Active Valid Devices"
              value={formatNumber(st.activeTokens)}
              meta={`${formatNumber(st.totalInstallations)} total registered`}
              href={`/devices?gameId=${game.id}`}
              accent="brand"
              icon={<Smartphone className="h-4 w-4" />}
            />
            <StatCard
              label="Stale / Invalid Tokens"
              value={formatNumber(st.staleTokens + st.invalidTokens)}
              meta={`${formatNumber(st.staleTokens)} stale · ${formatNumber(st.invalidTokens)} invalid`}
              href={`/devices?gameId=${game.id}&onlyStale=true`}
              accent={st.invalidTokens > 0 ? 'warning' : 'default'}
              icon={<RefreshCw className="h-4 w-4" />}
            />
            <StatCard
              label="Accepted by Firebase"
              value={formatNumber(st.deliveries.fcmAccepted)}
              meta={`${formatNumber(st.deliveries.submitted)} submitted (${formatPercent(st.deliveries.fcmAcceptanceRatePct)})`}
              accent="success"
              icon={<BellRing className="h-4 w-4" />}
            />
            <StatCard
              label="Confirmed Opens"
              value={formatNumber(st.telemetry.opened)}
              meta={`${formatNumber(st.telemetry.displayed)} displayed · ${formatPercent(st.telemetry.openRateVsFcmAcceptedPct)} of accepted`}
              accent="success"
              icon={<Send className="h-4 w-4" />}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="font-display text-base font-bold text-[#0E1117]">Game Registration</h2>
              <dl className="mt-4 divide-y divide-[#F1F3F9] text-sm">
                <div className="flex items-center justify-between py-3">
                  <dt className="text-xs font-medium text-[#8E95A9]">Status</dt>
                  <dd><StatusBadge status={game.status} /></dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-xs font-medium text-[#8E95A9]">Campaign Targeting</dt>
                  <dd>
                    <StatusBadge
                      status={game.targetingEnabled ? 'ACTIVE' : 'PAUSED'}
                      label={game.targetingEnabled ? 'Enabled' : 'Paused'}
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-xs font-medium text-[#8E95A9]">Package ID</dt>
                  <dd className="font-mono text-xs text-[#0E1117]">{game.packageId}</dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-xs font-medium text-[#8E95A9]">Notification Channel</dt>
                  <dd className="font-mono text-xs text-[#0E1117]">{game.defaultChannelId}</dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-xs font-medium text-[#8E95A9]">Deep-Link Scheme</dt>
                  <dd className="font-mono text-xs text-[#0E1117]">{game.deepLinkScheme || '—'}</dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-xs font-medium text-[#8E95A9]">Topic Prefix</dt>
                  <dd className="font-mono text-xs font-medium text-[#4F46E5]">{`ess_game_${game.slug}_*`}</dd>
                </div>
              </dl>
            </Card>

            <Card>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-[#0E1117]">
                  Firebase App Registrations (Android &amp; iOS)
                </h2>
                {canWrite && (
                  <Button variant="secondary" size="sm" onClick={openIosLinkModal}>
                    {iosFb ? 'Update iOS App' : 'Link iOS App'}
                  </Button>
                )}
              </div>
              {primaryFb ? (
                <dl className="mt-4 divide-y divide-[#F1F3F9] text-sm">
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-xs font-medium text-[#8E95A9]">Central Project</dt>
                    <dd className="text-xs font-semibold text-[#0E1117]">
                      {primaryFb.firebaseAndroidApp.firebaseProject.displayName}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-xs font-medium text-[#8E95A9]">Project ID / Sender ID</dt>
                    <dd className="font-mono text-xs text-[#0E1117]">
                      {primaryFb.firebaseAndroidApp.firebaseProject.projectId} ·{' '}
                      {primaryFb.firebaseAndroidApp.firebaseProject.projectNumber}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-3">
                    <dt className="shrink-0 text-xs font-medium text-[#8E95A9]">Android App ID</dt>
                    <dd className="truncate font-mono text-xs text-[#0E1117]">
                      {androidFb ? androidFb.firebaseAndroidApp.firebaseAppId : 'Not linked'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-3">
                    <dt className="shrink-0 text-xs font-medium text-[#8E95A9]">iOS App ID</dt>
                    <dd className="truncate font-mono text-xs">
                      {iosFb ? (
                        <span className="font-medium text-[#15803D]">
                          {iosFb.firebaseAndroidApp.firebaseAppId}
                        </span>
                      ) : (
                        <span className="font-medium text-[#B45309]">Not linked yet</span>
                      )}
                    </dd>
                  </div>
                  {iosFb && (
                    <div className="flex items-center justify-between gap-3 py-3">
                      <dt className="shrink-0 text-xs font-medium text-[#8E95A9]">iOS Bundle ID</dt>
                      <dd className="truncate font-mono text-xs text-[#0E1117]">
                        {iosFb.firebaseAndroidApp.packageName}
                        {iosFb.firebaseAndroidApp.appleTeamId
                          ? ` · Team ${iosFb.firebaseAndroidApp.appleTeamId}`
                          : ''}
                      </dd>
                    </div>
                  )}
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-xs font-medium text-[#8E95A9]">Permission Granted Devices</dt>
                    <dd className="font-mono text-xs font-semibold text-[#0E1117]">
                      {formatNumber(st.permissionGranted)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <dt className="text-xs font-medium text-[#8E95A9]">Registered On</dt>
                    <dd className="font-mono text-xs text-[#5D657A]">
                      {formatIstDateTime(game.createdAt)}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-4 text-sm text-[#B45309]">
                  This game is not linked to a Firebase application yet.
                </p>
              )}
            </Card>
          </div>
        </div>
      ) : (
        <Card padding="p-0" className="overflow-hidden">
          <div className="flex flex-col justify-between gap-3 border-b border-[#F1F3F9] px-6 py-5 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-display text-base font-bold text-[#0E1117]">
                Unity Integration Keys
              </h2>
              <p className="mt-0.5 text-xs text-[#8E95A9]">
                Each game authenticates device registrations using its own rotatable signing key.
              </p>
            </div>
            {canWrite && (
              <Button size="sm" onClick={() => setConfirmRotate(true)}>
                <KeyRound className="h-3.5 w-3.5" /> Rotate Key
              </Button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#F1F3F9] bg-[#FAFBFD] text-[11.5px] font-medium text-[#8E95A9]">
                <tr>
                  <th className="px-6 py-3.5">Key ID</th>
                  <th className="px-4 py-3.5">Version</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Last Used (IST)</th>
                  <th className="px-6 py-3.5 text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F3F9]">
                {game.sdkKeys.map((k) => (
                  <tr key={k.id} className="transition-colors hover:bg-[#F8F9FC]">
                    <td className="px-6 py-3.5 font-mono text-xs font-medium text-[#0E1117]">
                      {k.keyId}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-[#5D657A]">v{k.keyVersion}</td>
                    <td className="px-4 py-3.5"><StatusBadge status={k.status} /></td>
                    <td className="px-4 py-3.5 font-mono text-xs text-[#8E95A9]">
                      {k.lastUsedAt ? formatIstDateTime(k.lastUsedAt) : 'Never'}
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono text-xs text-[#8E95A9]">
                      {formatIstDateTime(k.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={confirmRotate}
        onClose={() => setConfirmRotate(false)}
        onConfirm={() => void handleRotateKey()}
        title="Rotate Integration Key?"
        description="A new active signing key will be generated immediately. Existing keys stay active for 14 days so live game builds can transition smoothly."
        confirmLabel="Generate New Key"
        loading={rotating}
      />

      <Modal
        open={iosModalOpen}
        onClose={() => setIosModalOpen(false)}
        title={iosFb ? 'Update iOS Firebase App' : 'Link iOS Firebase App'}
        description="Connect this game's iOS App ID from GoogleService-Info.plist so iPhones and iPads register and receive campaigns alongside Android."
      >
        <form onSubmit={(e) => void handleLinkIosApp(e)} className="space-y-4">
          <div>
            <label htmlFor="ios-app-id" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Firebase iOS App ID *
            </label>
            <input
              id="ios-app-id"
              required
              value={iosAppIdInput}
              onChange={(e) => setIosAppIdInput(e.target.value)}
              placeholder="1:403886749307:ios:xxxxxxxxxxxxxxxxxxxxxx"
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="ios-bundle-id" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Apple iOS Bundle ID *
            </label>
            <input
              id="ios-bundle-id"
              required
              value={iosBundleIdInput}
              onChange={(e) => setIosBundleIdInput(e.target.value)}
              placeholder={game.packageId}
              className={MODAL_INPUT_CLS}
            />
          </div>
          <div>
            <label htmlFor="ios-team-id" className="mb-1.5 block text-xs font-semibold text-[#5D657A]">
              Apple Developer Team ID (optional)
            </label>
            <input
              id="ios-team-id"
              maxLength={32}
              value={iosTeamIdInput}
              onChange={(e) => setIosTeamIdInput(e.target.value)}
              placeholder="e.g. AB12CD34EF"
              className={`${MODAL_INPUT_CLS} uppercase`}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setIosModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={linkingIos}>
              Save iOS Link
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(rotatedSecret)}
        onClose={() => {
          setRotatedSecret(null);
          setCopied(false);
        }}
        title="New Integration Key Ready"
        description="Save this signing secret now. It will not be shown again."
      >
        {rotatedSecret && (
          <div className="space-y-4">
            <div className="space-y-2.5 rounded-2xl border border-[#ECEEF5] bg-[#FAFBFD] p-4 font-mono text-xs">
              <div>
                <p className="font-sans text-[11px] font-semibold text-[#8E95A9]">Key ID</p>
                <p className="mt-0.5 break-all text-[#0E1117]">{rotatedSecret.keyId}</p>
              </div>
              <div className="border-t border-[#ECEEF5] pt-2.5">
                <p className="font-sans text-[11px] font-semibold text-[#8E95A9]">New Signing Secret</p>
                <p className="mt-0.5 break-all text-[#0E1117]">{rotatedSecret.secretPlaintext}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  navigator.clipboard
                    .writeText(`Key ID: ${rotatedSecret.keyId}\nSecret: ${rotatedSecret.secretPlaintext}`)
                    .then(() => setCopied(true))
                    .catch(() => undefined);
                }}
              >
                {copied ? <Check className="h-4 w-4 text-[#15803D]" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Copied' : 'Copy Credentials'}
              </Button>
              <Button onClick={() => setRotatedSecret(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

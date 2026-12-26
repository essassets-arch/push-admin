import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AppPlatform, StoreDownloadSource } from '@prisma/client';
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { AuthenticatedAdmin } from '../../common/decorators/auth.decorators';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RealtimeAnalyticsService } from '../../common/realtime/realtime-analytics.service';
import { getAppEnv } from '../../config/env';
import { AuditService } from '../audit/audit.service';

export interface StoreSyncChannelResult {
  configured: boolean;
  status: 'ok' | 'skipped' | 'error';
  rowsUpserted: number;
  downloadsSynced: number;
  gamesMatched: number;
  error: string | null;
}

export interface StoreSyncRunResult {
  startedAt: string;
  completedAt: string;
  daysBack: number;
  googlePlay: StoreSyncChannelResult;
  appleAppStore: StoreSyncChannelResult;
}

const DEFAULT_APPLE_APP_ID_MAP: Record<string, string> = {
  // Verified Apple App Store Connect numeric Apple IDs -> ESS game packageId
  '6843290784': 'com.emperorsmartsolutions.carromclash', // Carrom Clash: Club Tour
  '6850165122': 'com.emperorsmartsolutions.ludora', // LUDORA: Ludo & Snake Board
  '6849505401': 'com.emperorsmartsolutions.nonogramduelstudio', // InkClash: Nonogram Duel
};

// Apple Product Type Identifiers representing NEW iOS/iPadOS/Universal app downloads (excludes updates 7/7F/7T & IAPs)
const APPLE_NEW_DOWNLOAD_PRODUCT_TYPES = new Set(['1', '1F', '1T', 'F1', '1-B', 'F1-B']);

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Decodes Google Play Console bulk report CSV buffers (often UTF-16LE with BOM, or UTF-8).
 */
export function decodeStoreCsvBuffer(buf: Buffer): string {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le').replace(/^\uFEFF/, '');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    // UTF-16BE -> swap byte pairs
    const swapped = Buffer.allocUnsafe(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) {
      swapped[i - 2] = buf[i + 1];
      swapped[i - 1] = buf[i];
    }
    return swapped.toString('utf16le').replace(/^\uFEFF/, '');
  }
  // Heuristic check for BOM-less UTF-16LE (every second byte is 0x00 in ASCII headers)
  if (buf.length >= 8 && buf[1] === 0x00 && buf[3] === 0x00 && buf[5] === 0x00) {
    return buf.toString('utf16le').replace(/^\uFEFF/, '');
  }
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

/**
 * Lightweight RFC 4180 CSV line parser (handles quoted fields containing commas).
 */
export function parseCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

/**
 * Parses a Google Play `installs_<pkg>_<YYYYMM>_overview.csv` file into daily download counts.
 * Uses `Install events` (Google Play Console headline "Device acquisitions · All devices") as primary metric,
 * with fallback to `Daily Device Installs` or `Daily User Installs` if absent.
 */
export function parseGooglePlayOverviewCsv(
  csvText: string,
): Array<{ reportDate: string; downloads: number }> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = header.findIndex((h) => h === 'date');
  let downloadsIdx = header.findIndex((h) => h === 'install events');
  if (downloadsIdx < 0) downloadsIdx = header.findIndex((h) => h === 'daily device installs');
  if (downloadsIdx < 0) downloadsIdx = header.findIndex((h) => h === 'daily user installs');
  if (dateIdx < 0 || downloadsIdx < 0) return [];

  const rows: Array<{ reportDate: string; downloads: number }> = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const dateStr = (cols[dateIdx] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
    const rawNum = (cols[downloadsIdx] || '').replace(/,/g, '').trim();
    const parsed = Number.parseInt(rawNum, 10);
    if (!Number.isFinite(parsed) || parsed < 0) continue;
    rows.push({ reportDate: dateStr, downloads: parsed });
  }
  return rows;
}

/**
 * Parses Apple App Store Connect Daily Summary Sales Report TSV.
 * Sums Units strictly for new app downloads (Product Type Identifier 1, 1F, 1T, F1).
 */
export function parseAppleSalesTsv(
  tsvText: string,
): Array<{ appleId: string; sku: string; title: string; units: number }> {
  const lines = tsvText
    .split(/\r?\n/)
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const header = lines[0].split('\t').map((h) => h.trim().toLowerCase());
  const skuIdx = header.findIndex((h) => h === 'sku');
  const titleIdx = header.findIndex((h) => h === 'title');
  const typeIdx = header.findIndex((h) => h === 'product type identifier');
  const unitsIdx = header.findIndex((h) => h === 'units');
  const appleIdIdx = header.findIndex((h) => h === 'apple identifier');

  if (typeIdx < 0 || unitsIdx < 0) return [];

  const out: Array<{ appleId: string; sku: string; title: string; units: number }> = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split('\t').map((c) => c.trim());
    const productType = (cols[typeIdx] || '').toUpperCase();
    if (!APPLE_NEW_DOWNLOAD_PRODUCT_TYPES.has(productType)) continue;
    const units = Number.parseInt((cols[unitsIdx] || '').replace(/,/g, ''), 10);
    if (!Number.isFinite(units) || units <= 0) continue;
    out.push({
      appleId: appleIdIdx >= 0 ? cols[appleIdIdx] || '' : '',
      sku: skuIdx >= 0 ? cols[skuIdx] || '' : '',
      title: titleIdx >= 0 ? cols[titleIdx] || '' : '',
      units,
    });
  }
  return out;
}

function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

@Injectable()
export class StoreDownloadsSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(StoreDownloadsSyncService.name);
  private startupTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private syncing = false;
  private lastResult: StoreSyncRunResult | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeAnalytics: RealtimeAnalyticsService,
  ) {}

  onModuleInit(): void {
    const env = getAppEnv();
    if (env.NODE_ENV === 'test' || !env.STORE_DOWNLOADS_SYNC_ENABLED || env.WORKER_MODE === 'api') {
      return;
    }

    const status = this.getSyncStatus();
    if (!status.googlePlayConfigured && !status.appleConfigured) {
      return;
    }

    // Non-blocking startup sync after 45s so container health checks pass immediately
    this.startupTimer = setTimeout(() => {
      this.syncAll({ daysBack: 35 }).catch((err) => {
        this.logger.warn(`Startup store downloads sync failed: ${(err as Error).message}`);
      });
    }, 45_000);
    this.startupTimer.unref();

    const intervalMs = env.STORE_DOWNLOADS_SYNC_INTERVAL_HOURS * 3600_000;
    this.intervalTimer = setInterval(() => {
      this.syncAll({ daysBack: 14 }).catch((err) => {
        this.logger.warn(`Scheduled store downloads sync failed: ${(err as Error).message}`);
      });
    }, intervalMs);
    this.intervalTimer.unref();

    this.logger.log(
      `Automated store downloads sync active every ${env.STORE_DOWNLOADS_SYNC_INTERVAL_HOURS}h (Play=${status.googlePlayConfigured}, Apple=${status.appleConfigured}).`,
    );
  }

  onModuleDestroy(): void {
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.intervalTimer) clearInterval(this.intervalTimer);
  }

  private getAppleAppIdMap(): Record<string, string> {
    const env = getAppEnv();
    let custom: Record<string, string> = {};
    if (env.APPLE_APP_ID_MAP_JSON.trim()) {
      try {
        const parsed = JSON.parse(env.APPLE_APP_ID_MAP_JSON) as Record<string, string>;
        if (parsed && typeof parsed === 'object') custom = parsed;
      } catch {
        // Ignore malformed optional override
      }
    }
    return { ...DEFAULT_APPLE_APP_ID_MAP, ...custom };
  }

  getSyncStatus() {
    const env = getAppEnv();
    const saExists =
      Boolean(env.FIREBASE_SERVICE_ACCOUNT_PATH.trim()) &&
      fs.existsSync(env.FIREBASE_SERVICE_ACCOUNT_PATH.trim());
    const appleKeyExists =
      Boolean(env.APPLE_STORE_CONNECT_PRIVATE_KEY_PATH.trim()) &&
      fs.existsSync(env.APPLE_STORE_CONNECT_PRIVATE_KEY_PATH.trim());

    const googlePlayConfigured = Boolean(env.GOOGLE_PLAY_REPORTS_BUCKET.trim()) && saExists;
    const appleConfigured =
      Boolean(env.APPLE_STORE_CONNECT_ISSUER_ID.trim()) &&
      Boolean(env.APPLE_STORE_CONNECT_KEY_ID.trim()) &&
      Boolean(env.APPLE_STORE_CONNECT_VENDOR_NUMBER.trim()) &&
      appleKeyExists;

    return {
      syncing: this.syncing,
      googlePlayConfigured,
      appleConfigured,
      googlePlayBucket: env.GOOGLE_PLAY_REPORTS_BUCKET.trim() || null,
      appleVendorNumber: env.APPLE_STORE_CONNECT_VENDOR_NUMBER.trim() || null,
      intervalHours: env.STORE_DOWNLOADS_SYNC_INTERVAL_HOURS,
      lastResult: this.lastResult,
    };
  }

  async syncAll(
    opts: { daysBack?: number } = {},
    admin?: AuthenticatedAdmin,
    meta?: { ip?: string; ua?: string; requestId?: string },
  ): Promise<StoreSyncRunResult> {
    if (this.syncing && this.lastResult) {
      return this.lastResult;
    }

    const daysBack = Math.min(90, Math.max(1, Math.floor(opts.daysBack ?? 35)));
    const startedAt = new Date().toISOString();
    this.syncing = true;

    try {
      const [googlePlay, appleAppStore] = await Promise.all([
        this.syncGooglePlay(daysBack, admin?.id),
        this.syncAppleAppStore(daysBack, admin?.id),
      ]);

      const result: StoreSyncRunResult = {
        startedAt,
        completedAt: new Date().toISOString(),
        daysBack,
        googlePlay,
        appleAppStore,
      };
      this.lastResult = result;

      if (admin) {
        await this.auditService.log({
          actorAdminId: admin.id,
          actorEmail: admin.email,
          actorRole: admin.role,
          action: 'STORE_DOWNLOADS_SYNCED',
          resourceType: 'game_store_download',
          resourceId: 'automated_store_sync',
          afterJson: result,
          ip: meta?.ip,
          userAgent: meta?.ua,
          requestId: meta?.requestId,
        });
      }

      if (googlePlay.rowsUpserted > 0 || appleAppStore.rowsUpserted > 0) {
        this.realtimeAnalytics.publish({
          eventType: 'downloads.updated',
          summary: `Store downloads synced (Play: ${googlePlay.downloadsSynced}, App Store: ${appleAppStore.downloadsSynced})`,
        });
      }

      return result;
    } finally {
      this.syncing = false;
    }
  }

  private async mintGoogleStorageAccessToken(saPath: string): Promise<string> {
    const raw = fs.readFileSync(saPath, 'utf8');
    const sa = JSON.parse(raw) as { client_email: string; private_key: string; token_uri?: string };
    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = base64UrlEncode(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/devstorage.read_only',
        aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      }),
    );
    const signingInput = `${header}.${claimSet}`;
    const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), sa.private_key);
    const assertion = `${signingInput}.${base64UrlEncode(signature)}`;

    const tokenRes = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });

    if (!tokenRes.ok) {
      const txt = await tokenRes.text().catch(() => '');
      throw new Error(`Google OAuth token exchange failed (${tokenRes.status}): ${txt.slice(0, 180)}`);
    }
    const json = (await tokenRes.json()) as { access_token?: string };
    if (!json.access_token) throw new Error('Google OAuth response missing access_token.');
    return json.access_token;
  }

  private buildYearMonths(daysBack: number): string[] {
    const months = new Set<string>();
    const now = Date.now();
    for (let i = 0; i <= daysBack; i++) {
      const d = new Date(now - i * 86_400_000);
      const ym = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      months.add(ym);
    }
    return Array.from(months).sort();
  }

  private async syncGooglePlay(
    daysBack: number,
    recordedById?: string,
  ): Promise<StoreSyncChannelResult> {
    const env = getAppEnv();
    const bucket = env.GOOGLE_PLAY_REPORTS_BUCKET.trim().replace(/^gs:\/\//, '').split('/')[0];
    const saPath = env.FIREBASE_SERVICE_ACCOUNT_PATH.trim();

    if (!bucket || !saPath || !fs.existsSync(saPath)) {
      return {
        configured: false,
        status: 'skipped',
        rowsUpserted: 0,
        downloadsSynced: 0,
        gamesMatched: 0,
        error: null,
      };
    }

    try {
      const accessToken = await this.mintGoogleStorageAccessToken(saPath);
      const games = await this.prisma.game.findMany({
        where: { deletedAt: null },
        select: { id: true, packageId: true, name: true },
      });

      const yearMonths = this.buildYearMonths(daysBack);
      const cutoffDateStr = new Date(Date.now() - daysBack * 86_400_000).toISOString().slice(0, 10);

      const upsertRows: Array<{ gameId: string; reportDate: Date; downloads: number }> = [];
      const matchedGameIds = new Set<string>();
      let permissionDenied = false;

      for (const game of games) {
        for (const ym of yearMonths) {
          const objectPath = `stats/installs/installs_${game.packageId}_${ym}_overview.csv`;
          const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}?alt=media`;
          const res = await fetch(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });

          if (res.status === 404) continue;
          if (res.status === 401 || res.status === 403) {
            permissionDenied = true;
            break;
          }
          if (!res.ok) continue;

          const buf = Buffer.from(await res.arrayBuffer());
          const csvText = decodeStoreCsvBuffer(buf);
          const parsedRows = parseGooglePlayOverviewCsv(csvText);

          for (const row of parsedRows) {
            if (row.reportDate < cutoffDateStr) continue;
            upsertRows.push({
              gameId: game.id,
              reportDate: new Date(`${row.reportDate}T00:00:00.000Z`),
              downloads: row.downloads,
            });
            matchedGameIds.add(game.id);
          }
        }
        if (permissionDenied) break;
      }

      if (permissionDenied) {
        const msg =
          'Google Play Console returned 403 Forbidden for the reports bucket. Confirm the service account has "View app information and download bulk reports (read-only)" permission (Google can take up to 24 hours to propagate new invitations).';
        this.logger.warn(msg);
        return {
          configured: true,
          status: 'error',
          rowsUpserted: 0,
          downloadsSynced: 0,
          gamesMatched: 0,
          error: msg,
        };
      }

      if (upsertRows.length > 0) {
        // Chunk transactions cleanly
        for (let i = 0; i < upsertRows.length; i += 100) {
          const chunk = upsertRows.slice(i, i + 100);
          await this.prisma.$transaction(
            chunk.map((r) =>
              this.prisma.gameStoreDownload.upsert({
                where: {
                  gameId_platform_reportDate: {
                    gameId: r.gameId,
                    platform: AppPlatform.ANDROID,
                    reportDate: r.reportDate,
                  },
                },
                update: {
                  downloads: r.downloads,
                  source: StoreDownloadSource.GOOGLE_PLAY_API,
                  notes: 'Google Play Console bulk report (Device acquisitions / Install events)',
                  ...(recordedById ? { recordedById } : {}),
                },
                create: {
                  gameId: r.gameId,
                  platform: AppPlatform.ANDROID,
                  reportDate: r.reportDate,
                  downloads: r.downloads,
                  source: StoreDownloadSource.GOOGLE_PLAY_API,
                  notes: 'Google Play Console bulk report (Device acquisitions / Install events)',
                  ...(recordedById ? { recordedById } : {}),
                },
              }),
            ),
          );
        }
      }

      const downloadsSynced = upsertRows.reduce((s, r) => s + r.downloads, 0);
      this.logger.log(
        `Google Play sync complete: ${upsertRows.length} daily rows across ${matchedGameIds.size} games (${downloadsSynced} downloads).`,
      );

      return {
        configured: true,
        status: 'ok',
        rowsUpserted: upsertRows.length,
        downloadsSynced,
        gamesMatched: matchedGameIds.size,
        error: null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Play sync failed.';
      this.logger.error(`Google Play sync error: ${msg}`);
      return {
        configured: true,
        status: 'error',
        rowsUpserted: 0,
        downloadsSynced: 0,
        gamesMatched: 0,
        error: msg,
      };
    }
  }

  private mintAppleStoreConnectJwt(issuerId: string, keyId: string, privateKeyPath: string): string {
    const privateKeyPem = fs.readFileSync(privateKeyPath, 'utf8');
    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
    const payload = base64UrlEncode(
      JSON.stringify({
        iss: issuerId,
        iat: now,
        exp: now + 900,
        aud: 'appstoreconnect-v1',
      }),
    );
    const signingInput = `${header}.${payload}`;
    const signature = crypto.sign('sha256', Buffer.from(signingInput, 'utf8'), {
      key: privateKeyPem,
      dsaEncoding: 'ieee-p1363',
    });
    return `${signingInput}.${base64UrlEncode(signature)}`;
  }

  private async syncAppleAppStore(
    daysBack: number,
    recordedById?: string,
  ): Promise<StoreSyncChannelResult> {
    const env = getAppEnv();
    const issuerId = env.APPLE_STORE_CONNECT_ISSUER_ID.trim();
    const keyId = env.APPLE_STORE_CONNECT_KEY_ID.trim();
    const keyPath = env.APPLE_STORE_CONNECT_PRIVATE_KEY_PATH.trim();
    const vendorNumber = env.APPLE_STORE_CONNECT_VENDOR_NUMBER.trim();

    if (!issuerId || !keyId || !vendorNumber || !keyPath || !fs.existsSync(keyPath)) {
      return {
        configured: false,
        status: 'skipped',
        rowsUpserted: 0,
        downloadsSynced: 0,
        gamesMatched: 0,
        error: null,
      };
    }

    try {
      const token = this.mintAppleStoreConnectJwt(issuerId, keyId, keyPath);
      const games = await this.prisma.game.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true, slug: true, packageId: true },
      });
      const appleIdMap = this.getAppleAppIdMap();

      const byPackage = new Map(games.map((g) => [g.packageId.toLowerCase(), g]));
      const gamesNormalized = games.map((g) => ({
        ...g,
        normName: normalizeName(g.name),
      }));

      const matchRowToGame = (row: { appleId: string; sku: string; title: string }) => {
        if (row.appleId && appleIdMap[row.appleId]) {
          const mapped = byPackage.get(appleIdMap[row.appleId].toLowerCase());
          if (mapped) return mapped;
        }
        if (row.sku) {
          const bySkuPkg = byPackage.get(row.sku.toLowerCase());
          if (bySkuPkg) return bySkuPkg;
        }
        const normTitle = normalizeName(row.title);
        if (normTitle) {
          // Exact or clean prefix match (e.g. "Carrom Clash: Club Tour" matches "Carrom Clash")
          const exact = gamesNormalized.find(
            (g) => g.normName === normTitle || normTitle.startsWith(`${g.normName} `),
          );
          if (exact) return exact;
        }
        return null;
      };

      // Query daily reports from T-1 (yesterday UTC) back `daysBack` days
      const dates: string[] = [];
      const now = Date.now();
      for (let offset = 1; offset <= daysBack; offset++) {
        dates.push(new Date(now - offset * 86_400_000).toISOString().slice(0, 10));
      }

      const aggregated = new Map<string, { gameId: string; reportDate: string; downloads: number }>();
      const matchedGameIds = new Set<string>();
      let authError: string | null = null;

      // Run in polite batches of 3 concurrent requests
      for (let i = 0; i < dates.length; i += 3) {
        const batch = dates.slice(i, i + 3);
        await Promise.all(
          batch.map(async (dateStr) => {
            if (authError) return;
            const qs = new URLSearchParams({
              'filter[frequency]': 'DAILY',
              'filter[reportDate]': dateStr,
              'filter[reportSubType]': 'SUMMARY',
              'filter[reportType]': 'SALES',
              'filter[vendorNumber]': vendorNumber,
            });
            const url = `https://api.appstoreconnect.apple.com/v1/salesReports?${qs.toString()}`;
            const res = await fetch(url, {
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/a-gzip',
              },
            });

            if (res.status === 404) return; // Zero activity on that day or report not yet published
            if (res.status === 401 || res.status === 403) {
              authError = `Apple App Store Connect returned HTTP ${res.status}. Verify API Key role (Sales / Finance / Admin), Issuer ID, and Vendor Number.`;
              return;
            }
            if (!res.ok) return;

            const rawBuf = Buffer.from(await res.arrayBuffer());
            let tsvText: string;
            if (rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b) {
              tsvText = zlib.gunzipSync(rawBuf).toString('utf8');
            } else {
              tsvText = rawBuf.toString('utf8');
            }

            const parsedRows = parseAppleSalesTsv(tsvText);
            for (const row of parsedRows) {
              const matchedGame = matchRowToGame(row);
              if (!matchedGame) continue;
              const key = `${matchedGame.id}:${dateStr}`;
              const existing = aggregated.get(key) ?? {
                gameId: matchedGame.id,
                reportDate: dateStr,
                downloads: 0,
              };
              existing.downloads += row.units;
              aggregated.set(key, existing);
              matchedGameIds.add(matchedGame.id);
            }
          }),
        );
        if (authError) break;
      }

      if (authError) {
        return {
          configured: true,
          status: 'error',
          rowsUpserted: 0,
          downloadsSynced: 0,
          gamesMatched: 0,
          error: authError,
        };
      }

      const rows = Array.from(aggregated.values());
      if (rows.length > 0) {
        await this.prisma.$transaction(
          rows.map((r) =>
            this.prisma.gameStoreDownload.upsert({
              where: {
                gameId_platform_reportDate: {
                  gameId: r.gameId,
                  platform: AppPlatform.IOS,
                  reportDate: new Date(`${r.reportDate}T00:00:00.000Z`),
                },
              },
              update: {
                downloads: r.downloads,
                source: StoreDownloadSource.APP_STORE_CONNECT_API,
                notes: 'Apple App Store Connect Daily Sales Report (App Units)',
                ...(recordedById ? { recordedById } : {}),
              },
              create: {
                gameId: r.gameId,
                platform: AppPlatform.IOS,
                reportDate: new Date(`${r.reportDate}T00:00:00.000Z`),
                downloads: r.downloads,
                source: StoreDownloadSource.APP_STORE_CONNECT_API,
                notes: 'Apple App Store Connect Daily Sales Report (App Units)',
                ...(recordedById ? { recordedById } : {}),
              },
            }),
          ),
        );
      }

      const downloadsSynced = rows.reduce((s, r) => s + r.downloads, 0);
      this.logger.log(
        `Apple App Store sync complete: ${rows.length} daily rows across ${matchedGameIds.size} games (${downloadsSynced} iOS downloads).`,
      );

      return {
        configured: true,
        status: 'ok',
        rowsUpserted: rows.length,
        downloadsSynced,
        gamesMatched: matchedGameIds.size,
        error: null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Apple App Store sync failed.';
      this.logger.error(`Apple App Store sync error: ${msg}`);
      return {
        configured: true,
        status: 'error',
        rowsUpserted: 0,
        downloadsSynced: 0,
        gamesMatched: 0,
        error: msg,
      };
    }
  }
}

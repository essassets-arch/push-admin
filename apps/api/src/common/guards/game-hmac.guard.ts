import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { getAppEnv } from '../../config/env';
import { FirebaseMessagingService } from '../../modules/firebase/firebase-messaging.service';
import { CryptoService } from '../crypto/crypto.service';
import { AuthenticatedGameContext } from '../decorators/auth.decorators';
import { PrismaService } from '../prisma/prisma.service';
import { getTrustedClientIp, RateLimitService } from '../rate-limit/rate-limit.service';
import { RedisService } from '../redis/redis.service';

const MAX_CLOCK_SKEW_SEC = 300;
const NONCE_TTL_SEC = 600;
const SCOPED_CREDENTIAL_PREFIX = 'ess_inst_';

/**
 * Multi-mode zero-trust authentication & attestation guard for Unity device endpoints:
 * 1. Firebase App Check (`X-Firebase-AppCheck`) — cryptographically verified server-side via Firebase Admin SDK
 *    (derives authoritative Firebase Android App ID + Game from Google-signed JWT; ZERO static secrets in APKs!).
 * 2. Short-lived Scoped Installation Bearer Credential (`Authorization: Bearer ess_inst_...`) — issued upon
 *    verified registration, hashed with SHA-256 at rest, game- and installation-bound, rotated on refresh & revoked on unregister.
 * 3. Signed Per-Game HMAC (`X-ESS-Game-Key` + `X-ESS-Timestamp` + `X-ESS-Nonce` + `X-ESS-Signature`) — preserved
 *    for signed backend-to-backend or legacy game-key integrations with single-use Redis nonce replay protection.
 * 4. Isolated Dev-Only Attestation (`X-ESS-Dev-Attestation`) — strictly non-production, explicitly opt-in via
 *    `ALLOW_DEV_UNATTESTED_REGISTRATION=true` + 24+ char `DEV_ATTESTATION_TOKEN`, hard-blocked at startup in production.
 *
 * NEVER trusts client-supplied booleans (e.g., `isVerified: true`) or unverified package-name strings!
 */
@Injectable()
export class GameHmacGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cryptoService: CryptoService,
    private readonly redisService: RedisService,
    private readonly rateLimitService: RateLimitService,
    private readonly firebaseMessaging: FirebaseMessagingService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context
      .switchToHttp()
      .getRequest<Request & { rawBody?: Buffer; authenticatedGame?: AuthenticatedGameContext }>();
    const res = context.switchToHttp().getResponse<Response>();

    const ip = getTrustedClientIp(req);
    const allowed = await this.rateLimitService.consumeInstallationApi(`inst:${ip}`, 1, res);
    if (!allowed) {
      throw new HttpException(
        { code: 'RATE_LIMITED', message: 'Too many device requests. Please retry later.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // 1. Firebase App Check / Play Integrity server-side cryptographic verification (preferred for APKs)
    const appCheckToken = String(req.headers['x-firebase-appcheck'] || '').trim();
    if (appCheckToken) {
      req.authenticatedGame = await this.verifyViaAppCheck(req, appCheckToken);
      return true;
    }

    // 2. Short-lived scoped installation Bearer credential (for refresh/heartbeat/status/unregister/events)
    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer.startsWith(SCOPED_CREDENTIAL_PREFIX)) {
        req.authenticatedGame = await this.verifyViaScopedInstallationCredential(bearer);
        return true;
      }
    }

    // 3. Per-game signed HMAC-SHA256 protocol (timestamp + Redis single-use nonce)
    const keyId = String(req.headers['x-ess-game-key'] || '').trim();
    if (keyId) {
      req.authenticatedGame = await this.verifyViaGameHmac(req, keyId);
      return true;
    }

    // 4. Strictly isolated development-only attestation (NEVER permitted in NODE_ENV=production)
    const devAttestation = String(req.headers['x-ess-dev-attestation'] || '').trim();
    if (devAttestation) {
      req.authenticatedGame = await this.verifyViaDevAttestation(req, devAttestation);
      return true;
    }

    throw new UnauthorizedException({
      code: 'GAME_AUTH_MISSING',
      message: 'Valid App Check attestation, scoped installation credential, or signed game headers are required.',
    });
  }

  private async verifyViaAppCheck(
    req: Request,
    appCheckToken: string,
  ): Promise<AuthenticatedGameContext> {
    const nonce = String(req.headers['x-ess-nonce'] || '').trim();
    if (nonce) {
      if (nonce.length < 12 || nonce.length > 96) {
        throw new UnauthorizedException({
          code: 'GAME_NONCE_INVALID',
          message: 'Request nonce length is invalid.',
        });
      }
      const fresh = await this.redisService.consumeNonceOnce(`appcheck:${nonce}`, NONCE_TTL_SEC);
      if (!fresh) {
        throw new UnauthorizedException({
          code: 'GAME_NONCE_REPLAYED',
          message: 'Duplicate request nonce rejected.',
        });
      }
    }

    let verifiedAppId: string;
    try {
      const claim = await this.firebaseMessaging.verifyAppCheckToken(appCheckToken, false);
      if (claim.alreadyConsumed) {
        throw new Error('APP_CHECK_TOKEN_REPLAYED');
      }
      verifiedAppId = claim.appId;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'App Check verification failed';
      throw new UnauthorizedException({
        code: msg.includes('REPLAYED') ? 'ATTESTATION_REPLAYED' : 'ATTESTATION_INVALID',
        message: 'Application attestation verification failed.',
      });
    }

    if (!verifiedAppId) {
      throw new UnauthorizedException({
        code: 'ATTESTATION_APP_ID_MISSING',
        message: 'Attestation token did not contain a verified Firebase App ID.',
      });
    }

    const fbApp = await this.prisma.firebaseAndroidApp.findUnique({
      where: { firebaseAppId: verifiedAppId },
      include: {
        firebaseProject: true,
        gameLinks: {
          where: { isPrimary: true },
          include: { game: true },
        },
      },
    });

    const primaryGame = fbApp?.gameLinks[0]?.game;
    if (
      !fbApp ||
      !fbApp.active ||
      !fbApp.firebaseProject.active ||
      !primaryGame ||
      primaryGame.deletedAt !== null ||
      primaryGame.status === 'ARCHIVED'
    ) {
      throw new ForbiddenException({
        code: 'GAME_FIREBASE_NOT_LINKED',
        message: 'Attested Firebase App ID is not linked to an active approved game.',
      });
    }

    return {
      id: primaryGame.id,
      slug: primaryGame.slug,
      name: primaryGame.name,
      packageId: fbApp.packageName || primaryGame.packageId,
      firebaseAndroidAppId: fbApp.id,
      firebaseAppId: fbApp.firebaseAppId,
      firebaseProjectId: fbApp.firebaseProject.projectId,
      appPlatform: fbApp.platform,
      keyId: `appcheck:${fbApp.firebaseAppId}`,
      attestationStatus: 'APP_CHECK_VERIFIED',
    };
  }

  private async verifyViaScopedInstallationCredential(
    bearerToken: string,
  ): Promise<AuthenticatedGameContext> {
    const hash = this.cryptoService.sha256Hex(bearerToken);
    const installation = await this.prisma.deviceInstallation.findFirst({
      where: {
        installationCredentialHash: hash,
        deletedAt: null,
      },
      include: {
        game: true,
        firebaseAndroidApp: {
          include: { firebaseProject: true },
        },
      },
    });

    if (!installation) {
      throw new UnauthorizedException({
        code: 'INSTALLATION_CREDENTIAL_INVALID',
        message: 'Scoped installation credential is invalid or revoked.',
      });
    }

    if (installation.status === 'REVOKED') {
      throw new UnauthorizedException({
        code: 'INSTALLATION_REVOKED',
        message: 'Installation registration has been revoked.',
      });
    }

    if (
      !installation.installationCredentialExpiresAt ||
      installation.installationCredentialExpiresAt.getTime() <= Date.now()
    ) {
      throw new UnauthorizedException({
        code: 'INSTALLATION_CREDENTIAL_EXPIRED',
        message: 'Scoped installation credential has expired; re-register with fresh attestation.',
      });
    }

    if (installation.game.deletedAt !== null || installation.game.status === 'ARCHIVED') {
      throw new ForbiddenException({
        code: 'GAME_INACTIVE',
        message: 'Game is archived or inactive.',
      });
    }

    const preservedAttestation =
      installation.attestationStatus === 'APP_CHECK_VERIFIED' ||
      installation.attestationStatus === 'PLAY_INTEGRITY_VERIFIED' ||
      installation.attestationStatus === 'HMAC_VERIFIED' ||
      installation.attestationStatus === 'DEV_BYPASS'
        ? installation.attestationStatus
        : 'APP_CHECK_VERIFIED';

    return {
      id: installation.game.id,
      slug: installation.game.slug,
      name: installation.game.name,
      packageId: installation.firebaseAndroidApp.packageName || installation.game.packageId,
      firebaseAndroidAppId: installation.firebaseAndroidAppId,
      firebaseAppId: installation.firebaseAndroidApp.firebaseAppId,
      firebaseProjectId: installation.firebaseAndroidApp.firebaseProject.projectId,
      appPlatform: installation.platform,
      keyId: `inst:${installation.id}`,
      attestationStatus: preservedAttestation,
      boundInstallationId: installation.id,
      boundInstallationUuid: installation.installationUuid,
    };
  }

  private async verifyViaGameHmac(
    req: Request & { rawBody?: Buffer },
    keyId: string,
  ): Promise<AuthenticatedGameContext> {
    const tsRaw = String(req.headers['x-ess-timestamp'] || '').trim();
    const nonce = String(req.headers['x-ess-nonce'] || '').trim();
    const signature = String(req.headers['x-ess-signature'] || '').trim();

    if (!tsRaw || !nonce || !signature || nonce.length < 12 || nonce.length > 96) {
      throw new UnauthorizedException({
        code: 'GAME_AUTH_MISSING',
        message: 'Signed game installation credentials are required.',
      });
    }

    const tsSec = Number(tsRaw);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > MAX_CLOCK_SKEW_SEC) {
      throw new UnauthorizedException({
        code: 'GAME_AUTH_TIMESTAMP_EXPIRED',
        message: 'Request timestamp is outside the permitted window.',
      });
    }

    const sdkKey = await this.prisma.gameSdkKey.findUnique({
      where: { keyId },
      include: {
        game: {
          include: {
            firebaseLinks: {
              where: { isPrimary: true },
              include: {
                firebaseAndroidApp: {
                  include: { firebaseProject: true },
                },
              },
            },
          },
        },
      },
    });

    if (
      !sdkKey ||
      sdkKey.status === 'REVOKED' ||
      (sdkKey.expiresAt && sdkKey.expiresAt.getTime() <= Date.now()) ||
      sdkKey.game.deletedAt !== null ||
      sdkKey.game.status === 'ARCHIVED'
    ) {
      throw new UnauthorizedException({
        code: 'GAME_KEY_INVALID',
        message: 'Invalid or revoked game registration credential.',
      });
    }

    const reqBody = (req.body ?? {}) as Record<string, unknown>;
    const requestedPlatform = reqBody.platform === 'IOS' ? 'IOS' : 'ANDROID';
    const primaryLink =
      sdkKey.game.firebaseLinks.find(
        (l) => l.firebaseAndroidApp.active && l.firebaseAndroidApp.platform === requestedPlatform,
      ) ?? sdkKey.game.firebaseLinks.find((l) => l.firebaseAndroidApp.active);
    if (!primaryLink || !primaryLink.firebaseAndroidApp.active) {
      throw new ForbiddenException({
        code: 'GAME_FIREBASE_NOT_LINKED',
        message: 'Game is missing an active Firebase application registration.',
      });
    }

    const secret = this.cryptoService.decryptAes256Gcm(sdkKey.secretCiphertext);
    const rawBodyBuf = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
    const bodyHash = this.cryptoService.sha256Hex(rawBodyBuf);
    const canonicalPath = req.originalUrl.split('?')[0];
    const signingPayload = `${req.method.toUpperCase()}\n${canonicalPath}\n${tsRaw}\n${nonce}\n${bodyHash}`;
    const expectedSig = this.cryptoService.hmacSha256Hex(secret, signingPayload);

    if (!this.cryptoService.timingSafeEqualHex(signature, expectedSig)) {
      throw new UnauthorizedException({
        code: 'GAME_SIGNATURE_INVALID',
        message: 'Invalid installation request signature.',
      });
    }

    const nonceFresh = await this.redisService.consumeNonceOnce(`${keyId}:${nonce}`, NONCE_TTL_SEC);
    if (!nonceFresh) {
      throw new UnauthorizedException({
        code: 'GAME_NONCE_REPLAYED',
        message: 'Duplicate request nonce rejected.',
      });
    }

    void this.prisma.gameSdkKey
      .update({ where: { id: sdkKey.id }, data: { lastUsedAt: new Date() } })
      .catch(() => undefined);

    return {
      id: sdkKey.game.id,
      slug: sdkKey.game.slug,
      name: sdkKey.game.name,
      packageId: primaryLink.firebaseAndroidApp.packageName || sdkKey.game.packageId,
      firebaseAndroidAppId: primaryLink.firebaseAndroidAppId,
      firebaseAppId: primaryLink.firebaseAndroidApp.firebaseAppId,
      firebaseProjectId: primaryLink.firebaseAndroidApp.firebaseProject.projectId,
      appPlatform: primaryLink.firebaseAndroidApp.platform,
      keyId: sdkKey.keyId,
      attestationStatus: 'HMAC_VERIFIED',
    };
  }

  private async verifyViaDevAttestation(
    req: Request,
    providedToken: string,
  ): Promise<AuthenticatedGameContext> {
    const env = getAppEnv();
    if (
      env.NODE_ENV === 'production' ||
      !env.ALLOW_DEV_UNATTESTED_REGISTRATION ||
      env.DEV_ATTESTATION_TOKEN.trim().length < 24
    ) {
      throw new UnauthorizedException({
        code: 'DEV_ATTESTATION_DISABLED',
        message: 'Development attestation mode is disabled.',
      });
    }

    const providedHash = this.cryptoService.sha256Hex(providedToken);
    const expectedHash = this.cryptoService.sha256Hex(env.DEV_ATTESTATION_TOKEN.trim());
    if (!this.cryptoService.timingSafeEqualHex(providedHash, expectedHash)) {
      throw new UnauthorizedException({
        code: 'DEV_ATTESTATION_INVALID',
        message: 'Invalid development attestation token.',
      });
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const pkg = String(body.packageName || body.packageId || req.query.packageName || '').trim();
    const firebaseAppId = String(body.firebaseAppId || req.query.firebaseAppId || '').trim();
    if (!pkg || !firebaseAppId) {
      throw new UnauthorizedException({
        code: 'DEV_ATTESTATION_IDENTITY_REQUIRED',
        message: 'packageName and firebaseAppId are required in development attestation mode.',
      });
    }

    const fbApp = await this.prisma.firebaseAndroidApp.findUnique({
      where: { firebaseAppId },
      include: {
        firebaseProject: true,
        gameLinks: {
          where: { isPrimary: true },
          include: { game: true },
        },
      },
    });

    const game = fbApp?.gameLinks[0]?.game;
    const expectedPkg = fbApp?.packageName || game?.packageId;
    if (!fbApp || !fbApp.active || !game || game.deletedAt !== null || expectedPkg !== pkg) {
      throw new ForbiddenException({
        code: 'GAME_IDENTITY_MISMATCH',
        message: 'Supplied packageName and firebaseAppId do not match an approved active game.',
      });
    }

    return {
      id: game.id,
      slug: game.slug,
      name: game.name,
      packageId: expectedPkg,
      firebaseAndroidAppId: fbApp.id,
      firebaseAppId: fbApp.firebaseAppId,
      firebaseProjectId: fbApp.firebaseProject.projectId,
      appPlatform: fbApp.platform,
      keyId: `dev:${fbApp.firebaseAppId}`,
      attestationStatus: 'DEV_BYPASS',
    };
  }
}

export { GameHmacGuard as DeviceClientAuthGuard };

import { Injectable, OnModuleInit } from '@nestjs/common';
import { App, cert, getApps, initializeApp, SDK_VERSION, ServiceAccount } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import {
  AndroidConfig,
  ApnsConfig,
  BatchResponse,
  FidMulticastMessage,
  getMessaging,
} from 'firebase-admin/messaging';
import fs from 'node:fs';
import { getAppEnv } from '../../config/env';
import { appLogger } from '../../common/logger/app-logger';

export type FcmFailureClass = 'PERMANENT_TOKEN' | 'PERMANENT_CONFIG' | 'TRANSIENT';

export interface FcmMessagePayload {
  notificationType?: 'TEXT' | 'IMAGE' | 'IMAGE_URL';
  title: string;
  body: string;
  imageUrl?: string | null;
  clickUrl?: string | null;
  channelId?: string;
  priority: 'NORMAL' | 'HIGH';
  data: Record<string, string>;
}

export interface FcmSingleResult {
  success: boolean;
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
  failureClass?: FcmFailureClass;
  tokenInvalidationStatus?: 'UNREGISTERED' | 'INVALID';
}

export interface VerifiedAppCheckClaim {
  appId: string;
  alreadyConsumed?: boolean;
}

export interface FcmTransportAdapter {
  sendMulticast(tokens: string[], payload: FcmMessagePayload): Promise<FcmSingleResult[]>;
  sendFidMulticast?(fids: string[], payload: FcmMessagePayload): Promise<FcmSingleResult[]>;
  validateMulticast?(tokens: string[]): Promise<FcmSingleResult[]>;
  validateFidMulticast?(fids: string[]): Promise<FcmSingleResult[]>;
  sendTopic(topic: string, payload: FcmMessagePayload): Promise<FcmSingleResult>;
  verifyAppCheckToken?(token: string, consume?: boolean): Promise<VerifiedAppCheckClaim>;
}

export function classifyFcmError(errorCode?: string): {
  failureClass: FcmFailureClass;
  tokenInvalidationStatus?: 'UNREGISTERED' | 'INVALID';
} {
  const code = (errorCode || '').toLowerCase();
  if (
    code.includes('registration-token-not-registered') ||
    code.includes('installation-id-not-registered') ||
    code.includes('not-registered') ||
    code.includes('unregistered') ||
    code.includes('not-found')
  ) {
    return { failureClass: 'PERMANENT_TOKEN', tokenInvalidationStatus: 'UNREGISTERED' };
  }
  if (code.includes('invalid-registration-token') || code.includes('invalid-fid')) {
    return { failureClass: 'PERMANENT_TOKEN', tokenInvalidationStatus: 'INVALID' };
  }
  if (
    code.includes('mismatched-credential') ||
    code.includes('sender-id-mismatch') ||
    code.includes('invalid-argument') ||
    code.includes('payload-size-limit-exceeded') ||
    code.includes('third-party-auth-error') ||
    code.includes('invalid-package-name')
  ) {
    return { failureClass: 'PERMANENT_CONFIG' };
  }
  return { failureClass: 'TRANSIENT' };
}

@Injectable()
export class FirebaseMessagingService implements OnModuleInit {
  private firebaseApp: App | null = null;
  private customTransport: FcmTransportAdapter | null = null;
  private initError: string | null = null;

  onModuleInit(): void {
    const env = getAppEnv();
    if (!env.FIREBASE_SERVICE_ACCOUNT_PATH) {
      this.initError = 'FIREBASE_SERVICE_ACCOUNT_PATH is not configured.';
      appLogger.warn(this.initError);
      return;
    }
    if (!fs.existsSync(env.FIREBASE_SERVICE_ACCOUNT_PATH)) {
      this.initError = 'Configured Firebase service account file was not found on disk.';
      appLogger.warn({ path: env.FIREBASE_SERVICE_ACCOUNT_PATH }, this.initError);
      return;
    }
    try {
      const existing = getApps().find((a) => a.name === 'ess-push-center');
      if (existing) {
        this.firebaseApp = existing;
      } else {
        const raw = fs.readFileSync(env.FIREBASE_SERVICE_ACCOUNT_PATH, 'utf8');
        const serviceAccount = JSON.parse(raw) as ServiceAccount & { project_id?: string };
        if (serviceAccount.project_id && serviceAccount.project_id !== env.FIREBASE_PROJECT_ID) {
          throw new Error(
            `Service account project_id '${serviceAccount.project_id}' does not match FIREBASE_PROJECT_ID '${env.FIREBASE_PROJECT_ID}'.`,
          );
        }
        this.firebaseApp = initializeApp(
          {
            credential: cert(serviceAccount),
            projectId: env.FIREBASE_PROJECT_ID,
          },
          'ess-push-center',
        );
      }
      this.initError = null;
      appLogger.info(
        {
          sdkVersion: SDK_VERSION,
          projectId: env.FIREBASE_PROJECT_ID,
          dryRun: env.FCM_DRY_RUN,
          fidTargetingSupported: true,
        },
        'Firebase Admin SDK initialized cleanly (FID + Token + App Check ready).',
      );
    } catch (err) {
      this.initError = err instanceof Error ? err.message : 'Firebase Admin initialization failed';
      appLogger.error({ err: this.initError }, 'Firebase Admin SDK failed to initialize');
    }
  }

  getStatus() {
    const env = getAppEnv();
    return {
      initialized: this.firebaseApp !== null,
      sdkVersion: SDK_VERSION,
      dryRun: env.FCM_DRY_RUN,
      projectId: env.FIREBASE_PROJECT_ID,
      fidTargetingSupported: true,
      appCheckSupported: true,
      initError: this.initError,
    };
  }

  /**
   * Test hook for deterministic automated testing without real network FCM or App Check calls.
   */
  setCustomTransport(adapter: FcmTransportAdapter | null): void {
    this.customTransport = adapter;
  }

  /**
   * True when real FCM `validate_only: true` dry-run hygiene checks can execute safely
   * without sending visible notifications (or when a test adapter explicitly hooks validation).
   */
  canRunDryRunValidation(): boolean {
    if (this.customTransport) {
      return Boolean(
        this.customTransport.validateFidMulticast || this.customTransport.validateMulticast,
      );
    }
    const env = getAppEnv();
    return !env.FCM_DRY_RUN && this.firebaseApp !== null;
  }

  /**
   * Silently validates up to 500 FIDs using FCM HTTP v1 `validate_only: true`.
   * Sends ZERO notifications to devices and fails open on transient/unexpected errors.
   */
  async validateFidMulticast(fids: string[]): Promise<FcmSingleResult[]> {
    if (fids.length === 0) return [];
    if (fids.length > 500) {
      throw new Error('FCM FID validation hard limit exceeded: maximum 500 FIDs per batch.');
    }

    if (this.customTransport?.validateFidMulticast) {
      return this.customTransport.validateFidMulticast(fids);
    }

    const env = getAppEnv();
    if (env.FCM_DRY_RUN || !this.firebaseApp || this.customTransport) {
      return fids.map(() => ({ success: true }));
    }

    try {
      const message: FidMulticastMessage = {
        fids,
        data: { ess_hygiene_check: '1' },
      };
      const response = await getMessaging(this.firebaseApp).sendEachForMulticast(message, true);
      return this.mapBatchResponses(response);
    } catch (err) {
      appLogger.warn(
        { count: fids.length, err: err instanceof Error ? err.message : String(err) },
        'Silent FCM FID dry-run hygiene check failed open; continuing normally',
      );
      return fids.map(() => ({ success: true }));
    }
  }

  /**
   * Silently validates up to 500 legacy FCM registration tokens using `validate_only: true`.
   * Sends ZERO notifications to devices and fails open on transient/unexpected errors.
   */
  async validateTokenMulticast(tokens: string[]): Promise<FcmSingleResult[]> {
    if (tokens.length === 0) return [];
    if (tokens.length > 500) {
      throw new Error('FCM token validation hard limit exceeded: maximum 500 tokens per batch.');
    }

    if (this.customTransport?.validateMulticast) {
      return this.customTransport.validateMulticast(tokens);
    }

    const env = getAppEnv();
    if (env.FCM_DRY_RUN || !this.firebaseApp || this.customTransport) {
      return tokens.map(() => ({ success: true }));
    }

    try {
      const response = await getMessaging(this.firebaseApp).sendEachForMulticast(
        {
          tokens,
          data: { ess_hygiene_check: '1' },
        },
        true,
      );
      return this.mapBatchResponses(response);
    } catch (err) {
      appLogger.warn(
        { count: tokens.length, err: err instanceof Error ? err.message : String(err) },
        'Silent FCM token dry-run hygiene check failed open; continuing normally',
      );
      return tokens.map(() => ({ success: true }));
    }
  }

  private buildAndroidConfig(payload: FcmMessagePayload): AndroidConfig {
    return {
      priority: payload.priority === 'HIGH' ? 'high' : 'normal',
      notification: {
        title: payload.title,
        body: payload.body,
        ...(payload.imageUrl ? { imageUrl: payload.imageUrl } : {}),
        ...(payload.channelId ? { channelId: payload.channelId } : {}),
      },
    };
  }

  private buildApnsConfig(payload: FcmMessagePayload): ApnsConfig {
    return {
      headers: {
        'apns-priority': payload.priority === 'HIGH' ? '10' : '5',
      },
      payload: {
        aps: {
          alert: {
            title: payload.title,
            body: payload.body,
          },
          sound: 'default',
          // Always enable mutable-content so iOS Notification Service Extensions can record
          // background/terminated delivery telemetry even for text-only notifications.
          mutableContent: true,
        },
      },
      ...(payload.imageUrl ? { fcmOptions: { imageUrl: payload.imageUrl } } : {}),
    };
  }

  private mapBatchResponses(response: BatchResponse): FcmSingleResult[] {
    return response.responses.map((r) => {
      if (r.success) {
        return { success: true, messageId: r.messageId };
      }
      const errCode = r.error?.code || 'messaging/unknown-error';
      const classified = classifyFcmError(errCode);
      return {
        success: false,
        errorCode: errCode,
        errorMessage: r.error?.message || 'FCM send error',
        failureClass: classified.failureClass,
        tokenInvalidationStatus: classified.tokenInvalidationStatus,
      };
    });
  }

  /**
   * Sends a multicast notification targeting genuine Firebase Installation IDs (FIDs)
   * using firebase-admin v14.7.0 `FidMulticastMessage` (`fids: string[]`).
   * NEVER pass legacy FCM registration tokens to this method!
   */
  async sendFidMulticast(fids: string[], payload: FcmMessagePayload): Promise<FcmSingleResult[]> {
    if (fids.length === 0) return [];
    if (fids.length > 500) {
      throw new Error('FCM FID multicast hard limit exceeded: maximum 500 FIDs per batch.');
    }

    if (this.customTransport?.sendFidMulticast) {
      return this.customTransport.sendFidMulticast(fids, payload);
    }

    const env = getAppEnv();
    if (env.FCM_DRY_RUN) {
      return fids.map((_fid, idx) => ({
        success: true,
        messageId: `dryrun_fid_msg_${Date.now()}_${idx}`,
      }));
    }

    if (!this.firebaseApp) {
      return fids.map(() => ({
        success: false,
        errorCode: 'messaging/third-party-auth-error',
        errorMessage: this.initError || 'Firebase Admin SDK is not initialized.',
        failureClass: 'PERMANENT_CONFIG' as const,
      }));
    }

    const message: FidMulticastMessage = {
      fids,
      notification: {
        title: payload.title,
        body: payload.body,
        ...(payload.imageUrl ? { imageUrl: payload.imageUrl } : {}),
      },
      data: payload.data,
      android: this.buildAndroidConfig(payload),
      apns: this.buildApnsConfig(payload),
    };

    const response = await getMessaging(this.firebaseApp).sendEachForMulticast(message);
    return this.mapBatchResponses(response);
  }

  /**
   * Sends a multicast notification targeting genuine legacy FCM registration tokens
   * (`tokens: string[]`). NEVER pass FIDs to this method!
   */
  async sendMulticast(tokens: string[], payload: FcmMessagePayload): Promise<FcmSingleResult[]> {
    if (tokens.length === 0) return [];
    if (tokens.length > 500) {
      throw new Error('FCM multicast hard limit exceeded: maximum 500 tokens per batch.');
    }

    if (this.customTransport) {
      return this.customTransport.sendMulticast(tokens, payload);
    }

    const env = getAppEnv();
    if (env.FCM_DRY_RUN) {
      return tokens.map((_t, idx) => ({
        success: true,
        messageId: `dryrun_msg_${Date.now()}_${idx}`,
      }));
    }

    if (!this.firebaseApp) {
      return tokens.map(() => ({
        success: false,
        errorCode: 'messaging/third-party-auth-error',
        errorMessage: this.initError || 'Firebase Admin SDK is not initialized.',
        failureClass: 'PERMANENT_CONFIG' as const,
      }));
    }

    const response = await getMessaging(this.firebaseApp).sendEachForMulticast({
      tokens,
      notification: {
        title: payload.title,
        body: payload.body,
        ...(payload.imageUrl ? { imageUrl: payload.imageUrl } : {}),
      },
      data: payload.data,
      android: this.buildAndroidConfig(payload),
      apns: this.buildApnsConfig(payload),
    });

    return this.mapBatchResponses(response);
  }

  async sendTopic(topic: string, payload: FcmMessagePayload): Promise<FcmSingleResult> {
    if (this.customTransport) {
      return this.customTransport.sendTopic(topic, payload);
    }

    const env = getAppEnv();
    if (env.FCM_DRY_RUN) {
      return {
        success: true,
        messageId: `dryrun_topic_${Date.now()}`,
      };
    }

    if (!this.firebaseApp) {
      return {
        success: false,
        errorCode: 'messaging/third-party-auth-error',
        errorMessage: this.initError || 'Firebase Admin SDK is not initialized.',
        failureClass: 'PERMANENT_CONFIG',
      };
    }

    try {
      const msgId = await getMessaging(this.firebaseApp).send({
        topic,
        notification: {
          title: payload.title,
          body: payload.body,
          ...(payload.imageUrl ? { imageUrl: payload.imageUrl } : {}),
        },
        data: payload.data,
        android: this.buildAndroidConfig(payload),
        apns: this.buildApnsConfig(payload),
      });
      return { success: true, messageId: msgId };
    } catch (err: unknown) {
      const fbErr = err as { code?: string; message?: string };
      const errCode = fbErr?.code || 'messaging/unknown-error';
      const classified = classifyFcmError(errCode);
      return {
        success: false,
        errorCode: errCode,
        errorMessage: fbErr?.message || 'FCM topic send error',
        failureClass: classified.failureClass,
      };
    }
  }

  /**
   * Verifies a Firebase App Check JWT cryptographically server-side (Play Integrity / SafetyNet).
   * Returns the authoritative Firebase Android App ID (`appId`) extracted from the signed JWT.
   */
  async verifyAppCheckToken(appCheckToken: string, consume = false): Promise<VerifiedAppCheckClaim> {
    if (!appCheckToken || appCheckToken.trim().length < 20) {
      throw new Error('Malformed App Check token.');
    }

    if (this.customTransport?.verifyAppCheckToken) {
      return this.customTransport.verifyAppCheckToken(appCheckToken.trim(), consume);
    }

    if (!this.firebaseApp) {
      throw new Error(this.initError || 'Firebase Admin SDK is not initialized for App Check verification.');
    }

    const verified = await getAppCheck(this.firebaseApp).verifyToken(
      appCheckToken.trim(),
      consume ? { consume: true } : undefined,
    );

    if (consume && verified.alreadyConsumed) {
      throw new Error('APP_CHECK_TOKEN_REPLAYED');
    }

    return {
      appId: verified.appId || verified.token.app_id,
      alreadyConsumed: verified.alreadyConsumed,
    };
  }
}

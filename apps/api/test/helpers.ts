import 'dotenv/config';
import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import crypto from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureNestApp } from '../src/bootstrap';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { CryptoService } from '../src/common/crypto/crypto.service';
import { resetAppEnvCache } from '../src/config/env';
import { DeliveryService } from '../src/modules/delivery/delivery.service';
import {
  FcmMessagePayload,
  FcmSingleResult,
  FcmTransportAdapter,
  FirebaseMessagingService,
} from '../src/modules/firebase/firebase-messaging.service';

export interface RecordedMulticastCall {
  tokens: string[];
  payload: FcmMessagePayload;
}

export interface RecordedFidMulticastCall {
  fids: string[];
  payload: FcmMessagePayload;
}

export interface RecordedTopicCall {
  topic: string;
  payload: FcmMessagePayload;
}

export class MockFcmTransport implements FcmTransportAdapter {
  public multicastCalls: RecordedMulticastCall[] = [];
  public fidMulticastCalls: RecordedFidMulticastCall[] = [];
  public topicCalls: RecordedTopicCall[] = [];
  public appCheckTokens = new Map<string, { appId: string; alreadyConsumed?: boolean }>();
  public tokenResponder: (token: string, payload: FcmMessagePayload) => FcmSingleResult = (
    _token,
  ) => ({
    success: true,
    messageId: `mock_fcm_${crypto.randomBytes(6).toString('hex')}`,
  });
  public fidResponder: (fid: string, payload: FcmMessagePayload) => FcmSingleResult = (_fid) => ({
    success: true,
    messageId: `mock_fid_${crypto.randomBytes(6).toString('hex')}`,
  });
  public topicResponder: (topic: string, payload: FcmMessagePayload) => FcmSingleResult = (
    _topic,
  ) => ({
    success: true,
    messageId: `mock_topic_${crypto.randomBytes(6).toString('hex')}`,
  });
  public validateMulticast?: (tokens: string[]) => Promise<FcmSingleResult[]>;
  public validateFidMulticast?: (fids: string[]) => Promise<FcmSingleResult[]>;

  reset(): void {
    this.multicastCalls = [];
    this.fidMulticastCalls = [];
    this.topicCalls = [];
    this.appCheckTokens.clear();
    this.validateMulticast = undefined;
    this.validateFidMulticast = undefined;
    this.tokenResponder = () => ({
      success: true,
      messageId: `mock_fcm_${crypto.randomBytes(6).toString('hex')}`,
    });
    this.fidResponder = () => ({
      success: true,
      messageId: `mock_fid_${crypto.randomBytes(6).toString('hex')}`,
    });
    this.topicResponder = () => ({
      success: true,
      messageId: `mock_topic_${crypto.randomBytes(6).toString('hex')}`,
    });
  }

  async sendMulticast(tokens: string[], payload: FcmMessagePayload): Promise<FcmSingleResult[]> {
    this.multicastCalls.push({ tokens: [...tokens], payload });
    return tokens.map((t) => this.tokenResponder(t, payload));
  }

  async sendFidMulticast(fids: string[], payload: FcmMessagePayload): Promise<FcmSingleResult[]> {
    this.fidMulticastCalls.push({ fids: [...fids], payload });
    return fids.map((f) => this.fidResponder(f, payload));
  }

  async sendTopic(topic: string, payload: FcmMessagePayload): Promise<FcmSingleResult> {
    this.topicCalls.push({ topic, payload });
    return this.topicResponder(topic, payload);
  }

  async verifyAppCheckToken(token: string): Promise<{ appId: string; alreadyConsumed?: boolean }> {
    const match = this.appCheckTokens.get(token);
    if (!match) {
      throw new Error('INVALID_APP_CHECK_TOKEN');
    }
    return match;
  }
}

export interface TestContext {
  app: INestApplication;
  prisma: PrismaService;
  cryptoService: CryptoService;
  deliveryService: DeliveryService;
  firebaseMessaging: FirebaseMessagingService;
  mockFcm: MockFcmTransport;
}

export async function createTestApp(): Promise<TestContext> {
  process.env.NODE_ENV = 'test';
  process.env.FCM_DRY_RUN = 'true';
  resetAppEnvCache();

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication({ bodyParser: false });
  configureNestApp(app);
  await app.init();

  const prisma = app.get(PrismaService);
  const cryptoService = app.get(CryptoService);
  const deliveryService = app.get(DeliveryService);
  const firebaseMessaging = app.get(FirebaseMessagingService);
  const mockFcm = new MockFcmTransport();
  firebaseMessaging.setCustomTransport(mockFcm);

  return {
    app,
    prisma,
    cryptoService,
    deliveryService,
    firebaseMessaging,
    mockFcm,
  };
}

export function extractCookies(res: request.Response): Record<string, string> {
  const raw = res.headers['set-cookie'];
  const list: string[] = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const out: Record<string, string> = {};
  for (const cookieStr of list) {
    const first = cookieStr.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) {
      out[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }
  }
  return out;
}

export async function loginAdmin(
  app: INestApplication,
  email: string,
  password: string,
): Promise<{
  cookies: Record<string, string>;
  cookieHeader: string;
  csrfToken: string;
  body: Record<string, unknown>;
}> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ email, password })
    .expect(200);

  const cookies = extractCookies(res);
  const cookieHeader = Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  return {
    cookies,
    cookieHeader,
    csrfToken: cookies['ess_push_csrf'] || '',
    body: res.body as Record<string, unknown>,
  };
}

export function signGameHeaders(params: {
  keyId: string;
  rawSecret: string;
  method: string;
  path: string;
  body: Record<string, unknown>;
  timestampSec?: number;
  nonce?: string;
}): { rawBody: string; headers: Record<string, string> } {
  const rawBody = JSON.stringify(params.body);
  const ts = String(params.timestampSec ?? Math.floor(Date.now() / 1000));
  const nonce = params.nonce ?? `nonce_${crypto.randomBytes(12).toString('hex')}`;
  const bodyHash = crypto.createHash('sha256').update(rawBody, 'utf8').digest('hex');
  const canonicalPath = params.path.split('?')[0];
  const signingPayload = `${params.method.toUpperCase()}\n${canonicalPath}\n${ts}\n${nonce}\n${bodyHash}`;
  const sig = crypto
    .createHmac('sha256', params.rawSecret)
    .update(signingPayload)
    .digest('hex');

  return {
    rawBody,
    headers: {
      'Content-Type': 'application/json',
      'X-ESS-Game-Key': params.keyId,
      'X-ESS-Timestamp': ts,
      'X-ESS-Nonce': nonce,
      'X-ESS-Signature': sig,
    },
  };
}

export async function waitForCampaignStatus(
  prisma: PrismaService,
  campaignId: string,
  expected: string[],
  timeoutMs = 10_000,
): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const c = await prisma.notificationCampaign.findUnique({
      where: { id: campaignId },
      select: { status: true },
    });
    if (c && expected.includes(c.status)) {
      return c.status;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const latest = await prisma.notificationCampaign.findUnique({
    where: { id: campaignId },
    select: { status: true },
  });
  throw new Error(
    `Timed out waiting for campaign ${campaignId} to reach [${expected.join(', ')}]; current=${latest?.status}`,
  );
}

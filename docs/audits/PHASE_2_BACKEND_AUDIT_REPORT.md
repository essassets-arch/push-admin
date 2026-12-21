# Phase 2 Backend Engineering & Security Audit Report
## ESS Multi-Game Push Notification Center (`D:\push-admin`)

- **Audit Date:** `2026-12-18`
- **Scope:** Phase 2 ONLY — Central NestJS Modular Monolith Backend (`apps/api`), Shared Validators (`packages/shared`), PostgreSQL 18 Normalized Schema + Additive Migration + Seed, Dedicated BullMQ Redis 8 (`noeviction`) Integration, Firebase Admin SDK Service (`FCM_DRY_RUN=true`), and Automated Integration + Red-Team Security Suite.
- **Preservation Status:** `100% VERIFIED` — Zero real FCM pushes sent, zero Unity game projects modified, `Carrom Clash` untouched on `carrom-clash-c3efc`, zero production VPS/AWS changes.

---

## 1. Architecture & Implemented Backend Modules (`apps/api/src/`)

| Module | Routes / Responsibility | Security & Reliability Controls |
| :--- | :--- | :--- |
| **Auth** (`modules/auth`) | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` | Argon2id password verification, `HttpOnly` + `SameSite=Lax` access & refresh cookies, CSRF double-submit header enforcement on cookie writes, refresh token rotation with `familyId` reuse revocation, progressive lockout + Redis composite rate limiting (`IP+email`, `email`, `IP`). |
| **Admins** (`modules/admins`) | `GET /admins`, `GET /admins/roles`, `POST /admins`, `PATCH /admins/:id` | `SUPER_ADMIN`-only (`admins:read` / `admins:manage`), never exposes `passwordHash`, blocks demoting/disabling last active `SUPER_ADMIN`, revokes active sessions on status/role/password change. |
| **Games** (`modules/games`) | `GET /games`, `POST /games`, `GET /games/:id`, `PATCH /games/:id`, `GET /games/:id/statistics`, `POST /games/:id/sdk-keys/rotate` | Dynamic game onboarding without rewriting the notification engine, AES-256-GCM encrypted per-game HMAC SDK secrets, one-time plaintext secret reveal on create/rotate, 14-day grace rotation window. |
| **Firebase** (`modules/firebase`) | `GET /firebase/projects`, `POST /firebase/android-apps`, `FirebaseMessagingService` | Loads service account exclusively from vault file `FIREBASE_SERVICE_ACCOUNT_PATH` (outside Git & DB), strict 500-token multicast ceiling, `classifyFcmError` (`PERMANENT_TOKEN` / `PERMANENT_CONFIG` / `TRANSIENT`), `FCM_DRY_RUN=true` default, injectable `setCustomTransport` test hook. |
| **Installations** (`modules/installations`) | Unity HMAC: `POST /installations/register`, `PATCH /installations/token`, `POST /installations/heartbeat`, `POST /installations/revoke`, `POST /installations/topics/sync` · Admin: `GET /installations`, `GET /installations/:id`, `PATCH /installations/:id/disable`, `POST /installations/:id/revoke` | Per-game HMAC-SHA256 verification (`X-ESS-Game-Key`, `X-ESS-Timestamp` ±300s, `X-ESS-Nonce` single-use anti-replay, `X-ESS-Signature` over canonical request + SHA-256 rawBody), strict `packageId` match, idempotent `(gameId, installationUuid)` upsert, duplicate same-game token auto-marked `STALE`, strict `ess_game_<slug>_*` topic namespace, masked FCM tokens ONLY in admin reads. |
| **Targeting** (`modules/targeting`) | `TargetingService` (`resolveAndEstimate`, `iterateGameInstallationsInBatches`) | Enforces `Game → GameFirebaseApp → DeviceInstallation` join (never queries by unverified package-name strings), skips `targetingEnabled = false` games, bounded cursor-paginated batches (`<= 500` rows in RAM). |
| **Delivery** (`modules/delivery`) | `DeliveryService` (BullMQ `campaign-scheduler` + `campaign-fanout` + 60s PostgreSQL reconciler) | Dedicated per-queue/worker `ioredis` connections against isolated Redis 8 (`noeviction`), deterministic `deliveryKey` idempotency, mid-flight cancellation check, automatic `UNREGISTERED`/`INVALID` token cleanup, transient-only Safe Retry (`retryOfDeliveryId` audit lineage, max 3 retries). |
| **Campaigns** (`modules/campaigns`) | `POST /campaigns/estimate`, `POST /campaigns`, `GET /campaigns`, `GET /campaigns/:id`, `GET /campaigns/:id/deliveries`, `PATCH /campaigns/:id`, `POST /campaigns/:id/send`, `POST /campaigns/:id/test`, `POST /campaigns/:id/cancel`, `POST /campaigns/:id/retry` | Transactional `NotificationCampaign` + `NotificationTarget[]` materialization, `Idempotency-Key` support, mandatory `confirmAllGames: true` for `ALL_GAMES`, SSRF-safe `imageUrl` validator, safe `deepLink` validator, campaign-send Redis rate limit, audit logging on every mutation. |
| **Schedules** (`modules/schedules`) | `GET /schedules`, `POST /schedules`, `PATCH /schedules/:id`, `POST /schedules/:id/cancel` | Persists UTC `scheduled_for_utc` + validated IANA `display_timezone` (default `Asia/Kolkata`) in PostgreSQL as durable source of truth, synced with delayed BullMQ jobs. |
| **Templates** (`modules/templates`) | `GET /templates`, `POST /templates`, `PATCH /templates/:id`, `DELETE /templates/:id` | Supports English, Hindi, and regional languages; validates `{{variable}}` syntax and blocks `<script>` / unsafe URLs / malformed placeholders. |
| **Events** (`modules/events`) | `POST /events/ingest` (Unity HMAC) | Verifies installation + campaign target belong to authenticated game; deduplicates by unique `dedupe_key = "${campaignId}:${installationId}:${eventType}"`. |
| **Analytics** (`modules/analytics`) | `GET /analytics/overview`, `GET /analytics/games`, `GET /analytics/campaigns`, `GET /analytics/deliveries` | Date presets (`today`, `yesterday`, `7d`, `30d`, `custom` using `Asia/Kolkata` day boundaries), parameterized SQL daily aggregations, strict separation of `messagesSubmitted`, `fcmAccepted`, `failedSends`, `deliveryTelemetryReceived`, `notificationsDisplayed`, `notificationsOpened`, plus explicit `metricDefinitions` denominators. |
| **Audit & Health** (`modules/audit`, `modules/health`) | `GET /audit-logs`, `GET /health`, `GET /health/ready` | Append-only redacted audit trail (`password`, `fcmToken`, `secret`, `refreshToken` auto-redacted); live readiness check for PostgreSQL 18, Redis 8, BullMQ, and Firebase Admin SDK. |

---

## 2. Database & Infrastructure Verification (Local Dev)

- **PostgreSQL 18 (`ess_push_center`, dedicated least-privilege role `ess_push_app`):**
  - Applied additive migration `apps/api/prisma/migrations/20261218090837_init_push_center/migration.sql` (19 normalized 3NF/BCNF tables, UUID PKs, UTC `TIMESTAMPTZ(6)`, explicit FKs).
  - Appended 6 PostgreSQL `CHECK` constraints (`chk_admin_users_failed_login_nonneg`, `chk_game_sdk_keys_key_version_pos`, `chk_game_topic_subscriptions_namespace`, `chk_campaigns_counts_nonneg`, `chk_targets_estimated_nonneg` / `chk_targets_topic_namespace`, `chk_deliveries_attempt_nonneg` / `chk_deliveries_channel_target`) and 4 partial indexes (`uq_game_firebase_apps_one_primary`, `uq_firebase_projects_one_default`, `idx_device_installations_eligible_target`, `idx_scheduled_notifications_pending_due`).
  - Seed verified: `Roles=4`, `Permissions=20`, `FirebaseProject=ess-multigame-notifications (403886749307)`, `Games=18`, `Starter Templates=4 (2 EN + 2 HI)`, `Admin=admin@emperorsmartsolutions.com`.
  - **Preservation Verified in DB:** `carrom_clash` (`PAUSED`), `playzo_bowling` (`DRAFT`), `apex_trail` (`DRAFT`), `squad_breach` (`DRAFT`), `sniper_shadow_protocol` (`PAUSED`), and `slinkbyte` (`DRAFT`) all strictly have `targeting_enabled = false`.
- **Isolated Local Redis 8 (`docker-compose.dev.yml` → `ess-push-local-redis`, `127.0.0.1:6385`):**
  - Verified live: `redis_version:8.12.2`, `maxmemory-policy: noeviction`, `appendonly: yes`, `PING -> PONG`.
- **Live Readiness Smoke Check (`GET http://127.0.0.1:4400/api/v1/health/ready`):**
  - Observed `HTTP 200`: `{"status":"ready","dependencies":{"database":"ok","redis":"ok","bullmq":"active","firebaseAdmin":"initialized","fcmDryRun":true}}`.

---

## 3. Exact Commands Executed & Observed Test Results

| Command | Observed Result |
| :--- | :--- |
| `pnpm --filter @ess-push/shared build` | `PASS` (exit code 0) |
| `pnpm --filter @ess-push/shared test` | `PASS` — **4 passed, 0 failed** (`maskFcmToken`, game topic isolation, template variable/XSS validator, SSRF & deep-link validator) |
| `pnpm --filter @ess-push/api prisma:generate` | `PASS` — Prisma Client `v6.19.3` generated cleanly |
| `pnpm --filter @ess-push/api prisma:deploy` | `PASS` — `20261218090837_init_push_center` applied cleanly |
| `pnpm --filter @ess-push/api prisma:seed` | `PASS` — `Roles=4, Permissions=20, FirebaseProject=ess-multigame-notifications, Games=18` |
| `pnpm --filter @ess-push/api typecheck` | `PASS` — `tsc --noEmit` (0 errors) |
| `pnpm --filter @ess-push/api build` | `PASS` — `tsc` compiled cleanly to `apps/api/dist/` |
| `pnpm --filter @ess-push/api test` | `PASS` — **3 test files / 13 passed, 0 failed, 0 skipped** against live PostgreSQL 18 + live Redis 8 + injectable MockFCM transport (0 real pushes) |
| `pnpm audit --prod` | `0 Critical · 0 High · 1 Moderate` (`zod` upgraded to `^4.6.6` resolving High `GHSA-mrhx-c7xc-m3w5`; `semver` overridden to `>=7.8.6` resolving `GHSA-rfgr-cjwv-66j6`; remaining 1 moderate is unused transitive `uuid` v3/v5/v6 `buf` path inside `@google-cloud/storage` via `firebase-admin`) |
| Secret scan across `D:\push-admin` (excluding `.env`, `node_modules`, `dist`) | `PASS` — **0 actual secrets** (only 1 benign prose mention of the pattern string `` `AIzaSy` `` in `PHASE_2_PREFLIGHT_REPORT.md:47`) |

### Automated Integration & Red-Team Security Coverage (13/13 Verified)
1. Unauthenticated default-deny `401` across all 9 protected admin route groups.
2. `HttpOnly` cookie login + CSRF double-submit enforcement (`403 CSRF_INVALID` when missing) + `/auth/me` + logout session revocation.
3. Refresh token rotation (`R1 -> R2`) + replay compromise detection revoking entire `familyId` (invalidating both `R1` and `R2`).
4. Full RBAC matrix verification (`SUPER_ADMIN`, `ADMIN`, `CAMPAIGN_MANAGER`, `VIEWER`) + mass-assignment rejection (`400`) + last `SUPER_ADMIN` protection (`400 LAST_SUPER_ADMIN_PROTECTED`).
5. Brute-force progressive lockout + distributed Redis rate limit resistance to rotating spoofed `X-Forwarded-For` headers (`423`/`429`).
6. Seeded game preservation verification (`carrom_clash` & 5 draft/rejected games `targetingEnabled = false`).
7. Dynamic future-game registration without engine edits + AES-256-GCM encrypted SDK key storage + duplicate package `409` + key rotation.
8. Unity HMAC auth (`401` missing/expired/invalid signature, `401` nonce replay, `403 PACKAGE_ID_MISMATCH` cross-game spoof), idempotent upsert, duplicate same-game token auto-`STALE`, token refresh, game-namespaced topic enforcement, strict masked-token-only admin reads.
9. Targeting isolation proof: `SINGLE_GAME` (Game A only — 0 B/C/Carrom), `SELECTED_GAMES` (A+B only — 0 C/Carrom), `ALL_GAMES` (`400` without `confirmAllGames: true`; targets only `targetingEnabled: true` games and skips `carrom_clash`), `TOPIC` (`ess_game_<slug>_*` only).
10. SSRF `imageUrl` rejection (`127.0.0.1`, `169.254.169.254`, `10.0.0.5`) and `javascript:` deep-link rejection.
11. Permanent (`registration-token-not-registered` → auto `UNREGISTERED` in DB) vs transient (`unavailable`) FCM error classification + idempotent Safe Retry (retrying ONLY the 1 transient row, zero duplicates to accepted or permanent rows).
12. Persistent PostgreSQL + BullMQ scheduling (`Asia/Kolkata` + UTC), reschedule, cancel, and PostgreSQL reconciler execution proof even after BullMQ delayed job removal.
13. EN/HI template variable extraction & XSS rejection, single-device test push (`DRAFT` preserved), deduplicated telemetry ingestion (`notification_received`/`displayed`/`opened`), honest analytics denominators across all 4 endpoints, UUID query validation (`400`), and immutable audit log checks.

---

## 4. Known Limitations & Items Explicitly `UNVERIFIED` Until Later Phases

- **Phase 3 (Admin Web UI):** Not yet implemented (`UNVERIFIED`).
- **Phase 4 & 5 (Unity SDK + Physical Android 3-Device / 3-Game QA):** Not yet implemented (`UNVERIFIED`).
- **Real Live FCM Delivery to Physical Handsets:** Intentionally NOT executed in Phase 2 (`FCM_DRY_RUN=true` + MockFCM transport) per strict zero-real-push Phase 2 rule (`UNVERIFIED` until Phase 5 pilot QA).
- **Phase 7 (Contabo VPS Production Deployment, Nginx TLS, Cloudflare WAF, Off-host Backups):** Not yet executed (`UNVERIFIED`).

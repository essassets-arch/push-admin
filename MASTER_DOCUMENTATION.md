# ESS Multi-Game Firebase Push Notification Center — Master Documentation

**Repository:** `D:\push-admin`  
**Last Updated:** 2026-12-18  
**Current Execution State:** Phase A **COMPLETE** · Phase B **COMPLETE** · Phase C **COMPLETE** · Phase D **PASSED ON PHYSICAL ANDROID DEVICE (`SM-S731B`, Android 17)** · **PRODUCTION LIVE ON CONTABO VPS (`https://push.emperorsmartsolutions.com` + `https://push-api.emperorsmartsolutions.com`, `FCM_DRY_RUN=false` live sending enabled)** · Phase E **HELD (Awaiting Explicit Rollout Approval)**

---

## 1. Executive Overview

The **ESS Multi-Game Push Notification Center** is a centralized, production-oriented push notification platform serving **17 approved Emperor Smart Solutions Unity Android games** through **ONE Firebase Project** (`ess-multigame-notifications`), **ONE NestJS Modular Monolith Backend**, **ONE PostgreSQL 18 Database**, **ONE Redis 8 + BullMQ Queue**, **ONE Next.js 16 Admin Panel**, and **ONE reusable Unity UPM package (`com.ess.multigame-notifications`)**.

Core invariants:
- **Single Firebase project, strict per-game isolation:** Every game has its own Android app registration, single-client `google-services.json`, and independent installation audience.
- **Zero fake telemetry or mock devices:** All dashboard metrics reflect real PostgreSQL rows; FCM API acceptance (`FCM_ACCEPTED`) is never misrepresented as device delivery or display.
- **Strict FID vs. FCM Token separation:** Native Android `firebase-messaging:26.0.3` (BoM `35.3.0`) FIDs are delivered strictly via `firebase-admin@14.7.0` `FidMulticastMessage` (`fids[]`), while legacy FCM tokens are delivered strictly via `MulticastMessage` (`tokens[]`).
- **Zero secrets in Unity/APKs/Git:** Firebase Admin service-account credentials reside exclusively in `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json` (and secure production secret mounts); Unity clients authenticate via server-verified Firebase App Check / Play Integrity + short-lived scoped installation credentials.

---

## 2. System Architecture Diagram

```text
Next.js 16 Admin Panel (http://127.0.0.1:3400)
  (HttpOnly JWT + CSRF + RBAC: SUPER_ADMIN / ADMIN / CAMPAIGN_MANAGER / VIEWER)
                     |
                     v
Central NestJS Backend (http://127.0.0.1:4400/api/v1)
  |-- Auth & RBAC + Audit Logging + Distributed Rate Limiting
  |-- Game & Firebase Android App Registry (17 Approved Games)
  |-- DeviceClientAuthGuard (Firebase App Check / Scoped Bearer / HMAC / Dev-Only Guard)
  |-- Installations Lifecycle (AES-256-GCM Encrypted FID & FCM Token Storage)
  |-- Targeting Engine (Verified Game -> FirebaseAndroidApp -> Active Installation)
  |-- Campaign Manager, Templates (EN/HI), Scheduler & Honest Analytics
  `-- Delivery Worker (BullMQ on Redis 8 noeviction + firebase-admin@14.7.0 modular SDK)
                     |
         +-----------+-----------+
         |                       |
         v                       v
  PostgreSQL 18              Redis 8 (127.0.0.1:6385)
  (ess_push_center,          (noeviction + appendonly,
   19 tables + CHECKs)        BullMQ + nonces + rate limits)
                     |
                     v
      Firebase Admin SDK v14.7.0 (FCM HTTP v1 + App Check)
      Project: ess-multigame-notifications (#403886749307)
                     |
         +-----------+-----------+
         |                       |
         v                       v
  FidMulticastMessage       MulticastMessage
  (fids[] -> FID mode)      (tokens[] -> Legacy Token mode)
                     |
                     v
   Unity Android Games (com.ess.multigame-notifications v1.0.0)
   Runtime/Plugins/Android/ESSAndroidNotificationBridge.java +
   ESSFirebaseMessagingService.java (BoM 35.3.0 -> firebase-messaging 26.0.3)
```

---

## 3. Central Firebase Project Details

- **Display Name:** `ESS-MULTIGAME-NOTIFICATIONS`
- **Project ID:** `ess-multigame-notifications`
- **Project Number / FCM Sender ID:** `403886749307`
- **Primary Owner Account:** `emperorsmartsolutions@gmail.com` (`karanmack5356@gmail.com` restricted to `Viewer`)
- **FCM HTTP v1 API:** Enabled
- **Service Account Vault Path (Backend Only):** `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json`
- **Per-Game Vault Configs (17 Single-Client JSONs):** `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\google-services.json`
- **Verified Checksum Backup:** `C:\Users\SYSTEM3\.ess-vault\backups\firebase_17games_registered_20261218\`

---

## 4. Approved 17-Game Registry & Per-Game Integration Status

See [FIREBASE_17_GAMES_INTEGRATION_MATRIX.md](FIREBASE_17_GAMES_INTEGRATION_MATRIX.md) for the complete 17-game table (exact Android package IDs, verified Firebase Android App IDs, vault checksums, Carrom Clash `MIGRATION_HOLD`, InkClash/FLIPORA preservation rules, and exclusions for SlinkByte / Ludo Vibe / AMAZING BRICKS).

---

## 5. Unity UPM Package Installation & API Reference

- **Package Path:** `D:\push-admin\packages\com.ess.multigame-notifications\` (excluded from `pnpm-workspace.yaml`)
- **UPM Package ID:** `com.ess.multigame-notifications` (`v1.0.0`)
- **C# Namespace:** `ESS.MultiGameNotifications`
- **Local UPM Example (Block Grid Zen):**
  `"com.ess.multigame-notifications": "file:../../../../../../push-admin/packages/com.ess.multigame-notifications"`
- **Full Package Guides:**
  - [INSTALLATION.md](packages/com.ess.multigame-notifications/Documentation/INSTALLATION.md)
  - [CONFIGURATION.md](packages/com.ess.multigame-notifications/Documentation/CONFIGURATION.md)
  - [ARCHITECTURE.md](packages/com.ess.multigame-notifications/Documentation/ARCHITECTURE.md)
  - [TROUBLESHOOTING.md](packages/com.ess.multigame-notifications/Documentation/TROUBLESHOOTING.md)

### Primary Unity Public API (`ESSNotificationManager`)
- `EnsureInstance(ESSNotificationSettings config)` / `InitializeAsync(config, attestationProvider?, providerOverride?, transportOverride?)`
- `RegisterInstallationAsync()` / `UnregisterInstallationAsync()`
- `RequestNotificationPermission()` / `GetPermissionState()` / `GetNotificationPermissionStatus()`
- `GetDiagnosticsSnapshot()` / `GetInstallationStatus()` (always redacts FIDs/tokens)
- Events: `OnRegistrationUpdated`, `OnRegistrationFailed`, `OnForegroundNotification`, `OnNotificationOpened`, `OnDeepLinkRequested`, `OnPermissionChanged`

---

## 6. Android Configuration Instructions

1. Copy ONLY the game's verified single-client `google-services.json` into `Assets/Plugins/Android/google-services.json`.
2. In `Assets/Plugins/Android/AndroidManifest.xml`, preserve existing AdMob/OAuth/Activity entries and add:
   - `<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />`
   - `<meta-data android:name="firebase_messaging_installation_id_enabled" android:value="true" />` *(only when using `firebase-messaging >= 25.1.0`)*
   - `<service android:name="com.ess.notifications.ESSFirebaseMessagingService" android:exported="false">` with `com.google.firebase.MESSAGING_EVENT` intent filter.
3. For Unity 6 (`AGP 9.1.1`), declare `id 'com.google.gms.google-services' version '4.6.0' apply false` in `baseProjectTemplate.gradle`, `apply plugin: 'com.google.gms.google-services'` in `launcherTemplate.gradle`, and `firebase-bom:35.3.0` + `firebase-messaging` in `mainTemplate.gradle`. `ESSAndroidGradlePostprocessor` (`callbackOrder = 20`) copies `google-services.json` into `:launcher` automatically.
4. For games with `minifyRelease = true`, append `Runtime/Plugins/Android/proguard-ess-notifications.pro` to `proguard-user.txt`.

---

## 7. Backend API Reference (`/api/v1`)

| Domain | Endpoints | Auth / Guard |
| :--- | :--- | :--- |
| **Health** | `GET /health`, `GET /health/ready` | Public |
| **Admin Auth** | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` | HttpOnly JWT + CSRF |
| **Games** | `GET /games`, `POST /games`, `GET /games/:id`, `PATCH /games/:id`, `GET /games/:id/statistics`, `POST /games/:id/sdk-keys/rotate` | RBAC (`games:*`) |
| **Unity Installations** | `POST /installations/register`, `POST /installations/refresh`, `PATCH /installations/token`, `POST /installations/heartbeat`, `GET /installations/status`, `POST /installations/unregister`, `POST /installations/revoke`, `POST /installations/topics/sync` | `DeviceClientAuthGuard` (App Check / Scoped Bearer / HMAC / Dev-Only) |
| **Admin Installations** | `GET /installations`, `GET /installations/:id`, `PATCH /installations/:id/disable`, `POST /installations/:id/revoke` | RBAC (`devices:*`) — Masked IDs only |
| **Campaigns** | `POST /campaigns/estimate`, `POST /campaigns`, `GET /campaigns`, `GET /campaigns/:id`, `PATCH /campaigns/:id`, `POST /campaigns/:id/send`, `POST /campaigns/:id/test`, `POST /campaigns/:id/cancel`, `POST /campaigns/:id/retry`, `GET /campaigns/:id/deliveries` | RBAC (`campaigns:*`) |
| **Schedules** | `GET /schedules`, `POST /schedules`, `PATCH /schedules/:id`, `POST /schedules/:id/cancel` | RBAC (`campaigns:*`) |
| **Templates** | `GET /templates`, `POST /templates`, `PATCH /templates/:id`, `DELETE /templates/:id` | RBAC (`templates:*`) |
| **Telemetry** | `POST /events/ingest` | `DeviceClientAuthGuard` |
| **Analytics & Audit** | `GET /analytics/overview`, `GET /analytics/games`, `GET /analytics/campaigns`, `GET /analytics/deliveries`, `GET /admins`, `POST /admins`, `PATCH /admins/:id`, `GET /audit-logs` | RBAC (`analytics:read`, `admins:manage`, `audit:read`) |

---

## 8. Database Schema & Migrations (`ess_push_center`)

19 normalized PostgreSQL 18 tables: `roles`, `permissions`, `role_permissions`, `admin_users`, `admin_refresh_tokens`, `firebase_projects`, `games`, `firebase_android_apps`, `game_firebase_apps`, `game_sdk_keys`, `device_installations`, `game_topic_subscriptions`, `notification_templates`, `notification_campaigns`, `notification_targets`, `scheduled_notifications`, `notification_deliveries`, `notification_events`, `admin_audit_logs`.

Applied additive migrations:
1. `20261218090837_init_push_center` (base 19 tables + 6 CHECK constraints + partial indexes)
2. `20261218101232_phase_c_fid_attestation` (FID/FCM_TOKEN enum, AES-256-GCM ciphertext columns, attestation & scoped credential hash columns, indexes)
3. `20261218102100_phase_c_fid_delivery_check` (extended `chk_deliveries_channel_target` to include `'FID'`)

---

## 9. Security Architecture & Attestation Lifecycle

1. **Zero-Trust Device Auth:** Firebase App Check JWT verified cryptographically via `getAppCheck(app).verifyToken(token)`; extracts authoritative `app_id` → validates exact `(game, packageId, firebaseAppId, firebaseProjectId)` tuple in PostgreSQL.
2. **Short-Lived Scoped Credentials:** `/register` issues `ess_inst_<64hex>` (TTL 24h, SHA-256 hash stored at rest, strictly scoped to `(gameId, installationUuid)`), rotated on `/refresh` and wiped on `/unregister` / revoke.
3. **Encryption at Rest:** FIDs (`firebase_installation_id_ciphertext`) and FCM tokens (`fcm_token_ciphertext`) encrypted with AES-256-GCM (`APP_ENCRYPTION_KEY`); `fcm_token` stores `'[ENCRYPTED]'`.
4. **Production Dev-Bypass Lock:** `ALLOW_DEV_UNATTESTED_REGISTRATION=true` causes an immediate startup crash if `NODE_ENV=production`.
5. **Distributed Rate Limits & Anti-Replay:** Redis-backed `rate-limiter-flexible` (`rl:login:*`, `rl:inst:api`, `rl:admin:api`, `rl:campaign:send`) + single-use 600s Redis nonces.

---

## 10. Notification Lifecycle & Honest Metrics

- Delivery states: `QUEUED → SUBMITTED → FCM_ACCEPTED` (or `FAILED_TRANSIENT` / `FAILED_PERMANENT` / `CANCELLED`).
- Application telemetry states (deduplicated per `(campaignId, installationId, eventType)`): `notification_received`, `notification_displayed`, `notification_opened`, `notification_action_clicked`.
- Permanent `UNREGISTERED` / `INVALID` FCM errors automatically invalidate only the exact matching identifier hash so mid-flight rotations are never lost.

---

## 11. Admin Panel Usage (`http://127.0.0.1:3400`)

9 operational pages + `/login`, `/privacy`, `/terms`:
`Overview`, `Games`, `Send Notification`, `Devices` (with `FID`/`FCM` identity badge, masked identifier, SDK version, and app verification status), `Campaigns`, `Scheduled` (Asia/Kolkata display, UTC storage), `Templates` (EN/HI), `Analytics`, `Admins & Settings`.

---

## 12. Deployment, Testing, Known Limitations & Rollback

### Required Environment Variable Names (No Secret Values Stored Here)
`NODE_ENV`, `PORT`, `HOST`, `WORKER_MODE`, `TRUST_PROXY_HOPS`, `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `APP_ENCRYPTION_KEY`, `CORS_ALLOWED_ORIGINS`, `COOKIE_SECURE`, `COOKIE_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_PATH`, `FCM_DRY_RUN`, `INSTALLATION_CREDENTIAL_TTL_SEC`, `ALLOW_DEV_UNATTESTED_REGISTRATION` *(non-prod only)*, `DEV_ATTESTATION_TOKEN` *(non-prod only)*.

### Automated Verification Commands
- Backend & Shared: `pnpm --filter @ess-push/shared test` (`4/4 PASS`), `pnpm --filter @ess-push/api test` (`18/18 PASS`), `pnpm --filter @ess-push/api build` (`PASS`)
- Admin Panel: `pnpm --filter @ess-push/admin typecheck` (`PASS`), `pnpm --filter @ess-push/admin build` (`PASS`)
- Unity Package & Block Grid Zen Pilot: Unity `6000.3.29f1` EditMode (`33/33 PASS`), PlayMode (`12/12 PASS`), Dev APK build (`BlockGridZen_PushPilot_Dev.apk`, `31.01 MB`, `aapt2`/DEX verified).

### Known Limitations & Pending Gates
1. **Play Integrity App Check on Release AAB (Phase D.3 / Pre-Production):** Physical Android QA on Samsung Galaxy S25 FE (`SM-S731B`, Android 17) passed end-to-end (live FID registration, encrypted PostgreSQL persistence, Admin Panel visibility, AdMob/UI regression check, and real Foreground + Background + Terminated-App FCM `FidMulticastMessage` delivery + `notification_received` telemetry) using the approved temporary Cloudflare HTTPS tunnel and non-production `X-ESS-Dev-Attestation`. Real Play Integrity App Check verification will run when a Play-signed Internal Testing AAB is uploaded to Google Play Console.
2. **Default FCM Notification Channel Polish:** Background/terminated FCM tray notifications displayed cleanly at Default importance via `fcm_fallback_notification_channel`; adding `<meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="ess_general_alerts" />` in `AndroidManifest.xml` for the next build / Phase E template will route default FCM tray alerts directly to `ess_general_alerts`.
3. **Production Contabo VPS Deployment (LIVE — Zero Impact on Other Projects):** Deployed to `/srv/apps/ess-push-admin/` on Contabo VPS (`95.111.242.173`) with 4 isolated Docker containers (`ess-push-postgres` `postgres:18-alpine`, `ess-push-redis` `redis:8-alpine` `noeviction`, `ess-push-api` on `127.0.0.1:4400`, `ess-push-admin` on `127.0.0.1:3400`), Let's Encrypt TLS on `https://push.emperorsmartsolutions.com` and `https://push-api.emperorsmartsolutions.com`, `ALLOW_DEV_UNATTESTED_REGISTRATION=false`, `COOKIE_SECURE=true`, daily `02:30 UTC` `pg_dump -Fc` cron (`/srv/backups/ess-push-admin/`), and **`FCM_DRY_RUN=false` live FCM HTTP v1 delivery enabled** (verified `2026-12-18T11:49:40Z`).
4. **Phase E (Remaining Games):** Held pending explicit approval; 12 of 17 game repos are not yet cloned locally; FLIPORA requires Git conflict review; Carrom Clash remains on `MIGRATION_HOLD`.

### Rollback Procedures
- **Block Grid Zen Pilot:** Restore the 4 pre-integration files from `C:\Users\SYSTEM3\.ess-vault\backups\phase_d_block_grid_zen_pre_integration_20261218\` and delete added `Assets/Scripts/Push/`, `Assets/Plugins/Android/google-services.json`, `baseProjectTemplate.gradle`, `launcherTemplate.gradle`, and `Assets/Resources/ESSNotificationSettings.asset`.
- **Backend / Database:** Roll back application container/build; Phase C migrations are strictly additive nullable columns/indexes and preserve 100% compatibility with existing data.

### Phase Reports Index
- [FIREBASE_MASTER_CREDENTIALS_AND_17_GAMES_REGISTRY.md](FIREBASE_MASTER_CREDENTIALS_AND_17_GAMES_REGISTRY.md)
- [FIREBASE_UNITY_COMPATIBILITY_AUDIT.md](FIREBASE_UNITY_COMPATIBILITY_AUDIT.md)
- [PHASE_B_UNITY_PACKAGE_IMPLEMENTATION_REPORT.md](PHASE_B_UNITY_PACKAGE_IMPLEMENTATION_REPORT.md)
- [PHASE_C_BACKEND_SECURITY_IMPLEMENTATION_REPORT.md](PHASE_C_BACKEND_SECURITY_IMPLEMENTATION_REPORT.md)
- [PHASE_D_BLOCK_GRID_ZEN_PILOT_REPORT.md](PHASE_D_BLOCK_GRID_ZEN_PILOT_REPORT.md)
- [FIREBASE_17_GAMES_INTEGRATION_MATRIX.md](FIREBASE_17_GAMES_INTEGRATION_MATRIX.md)

# 05 — Unity SDK Strategy, Contabo VPS Deployment & QA Test Plan (`docs/05-UNITY-SDK-DEPLOYMENT-AND-QA-PLAN.md`)

---

## 1. Reusable Unity Integration Strategy (`ESS.MultiGameNotifications`)

### 1.1 Package Structure (UPM Local/Git Package — Reusable Across All 18+ Games)

```text
packages/unity-sdk/ESS.MultiGameNotifications/
├── package.json                                   # com.emperorsmartsolutions.multigamenotifications (1.0.0)
├── Runtime/
│   ├── ESS.MultiGameNotifications.Runtime.asmdef
│   ├── NotificationConfiguration.cs               # ScriptableObject (GameSlug, PackageId, ApiBaseUrl, KeyId, ChannelId, AllowedDeepLinkSchemes, ForegroundMode)
│   ├── NotificationManager.cs                     # Singleton MonoBehaviour orchestrator (non-blocking async boot, DontDestroyOnLoad)
│   ├── FirebaseInitializer.cs                     # Native Android bridge init + readiness state + failure isolation (never blocks gameplay!)
│   ├── FCMTokenManager.cs                         # Token fetch, onNewToken refresh listener, topic subscribe/unsubscribe (`ess_game_<slug>_*`)
│   ├── InstallationRegistration.cs                # Persistent random UUID v4 (zero hardware IDs!), HMAC-SHA256 signed register/refresh/heartbeat/revoke + exponential backoff retry
│   ├── NotificationPermissionManager.cs           # Android 13+ (API 33+) POST_NOTIFICATIONS rationale-first prompt, granted/denied state tracking, zero nagging
│   ├── NotificationHandler.cs                     # Foreground/Background/Terminated dispatch, duplicate suppression, deduplicated telemetry emitter (`received`, `displayed`, `opened`, `action_clicked`)
│   ├── NotificationDeepLinkHandler.cs             # Strict allowlisted route parser (home / screen / tournament / rewards / feature) — blocks untrusted schemes & code execution
│   ├── NotificationPayload.cs                     # Immutable typed DTO (CampaignId, GameId, Title, Body, ImageUrl, DeepLink, Category, CustomData, PayloadVersion)
│   └── Plugins/Android/
│       ├── EssNotificationBridge.java             # JNI bridge: init, fetchToken, subscribeTopic, requestPermission, consumeLaunchNotificationExtras, showInAppOrSystemNotification
│       ├── EssFirebaseMessagingService.java       # Subclasses FirebaseMessagingService: onNewToken, onMessageReceived (foreground vs background/data, BigPicture image loading, channel routing, telemetry queue)
│       └── proguard-ess-notifications.pro         # Consumer ProGuard / R8 -keep rules (critical for Flipora minifyRelease=true!)
├── Editor/
│   ├── ESS.MultiGameNotifications.Editor.asmdef
│   ├── NotificationSetupValidator.cs              # Pre-build & Menu validator: checks google-services.json package_name match, Gradle plugin & BoM, POST_NOTIFICATIONS permission, zero leaked service account keys, AdMob preservation
│   └── EssNotificationsGradlePostProcessor.cs     # IPostGenerateGradleAndroidProject (callbackOrder=30): copies google-services.json to :launcher, safely merges POST_NOTIFICATIONS & EssFirebaseMessagingService into manifest without clobbering existing AdMob/OAuth/InkClash filters!
├── Tests/
│   ├── EditMode/                                  # Payload parser, DeepLink allowlist validator, HMAC signature determinism, Backoff scheduler, Setup validator tests
│   └── PlayMode/                                  # Registration retry on offline, Foreground/Background handler dispatch, Duplicate suppression tests
└── Documentation/
    └── UnityIntegrationGuide.md                   # Step-by-step integration checklist for adding any current or future Unity game
```

### 1.2 Unity 6 (`6000.3.29f1` / `6000.6.11f1`) + AGP `9.1.1` Technical Guarantees
1. **Zero EDM4U Conflict:** Uses Unity 6's native `plugins {}` DSL (`id 'com.google.gms.google-services' version '4.6.0' apply false` in `baseProjectTemplate.gradle`, `apply plugin: 'com.google.gms.google-services'` in `launcherTemplate.gradle`, and `implementation platform('com.google.firebase:firebase-bom:35.3.0')` + `implementation 'com.google.firebase:firebase-messaging'` in `mainTemplate.gradle` + `launcherTemplate.gradle`).
2. **100% 16KB Page-Size Safe:** Adds pure Java/Kotlin Android dependencies only — zero new C++ `.so` binaries!
3. **Coexistence With Existing Game Plugins:**
   - **AdMob (`Block Grid Zen`, `InkClash`, `Carrom Clash`, `Flipora`):** Never touches `com.google.android.gms.ads.APPLICATION_ID`, `play-services-ads:23.6.0`, or `user-messaging-platform:3.1.0`.
   - **Carrom Clash (`carrom_clash`):** Preserves `firebase-analytics`, `CarromFirebaseAnalyticsBridge.java`, `unity-ads:4.22.0`, `androidx.credentials:1.3.0`, and `carromclash://oauth` intent-filter (`EssNotificationBridge` only consumes intents carrying `ess_campaign_id` extra, leaving `carromclash://oauth` untouched!). Existing `CarromFirebaseGradlePostProcessor` (`callbackOrder=10`) runs cleanly alongside `EssNotificationsGradlePostProcessor` (`callbackOrder=30`).
   - **InkClash (`inkclash`):** Preserves `InkClashPushAndDeepLink.cs`, `InkClashBrandAudio.androidlib` FileProvider, `emperor_duel_alerts` channel with `brand_notify.wav`, and `InkClashAndroidPostProcess` (`callbackOrder=50`). Configures `default_channel_id = "emperor_duel_alerts"` so remote FCM pushes reuse InkClash's branded chime cleanly!
   - **Flipora (`flipora`):** Preserves `minifyRelease = true` via `proguard-ess-notifications.pro` (`-keep class com.emperorsmartsolutions.notifications.** { *; }`) and aligns local `ProjectSettings.asset` Android `applicationIdentifier` to verified Play Console ID `com.aviralshukla.flipora`.
   - **Ludo Vibe (`ludo_vibe`, Unity `6000.6.11f1`):** Prerequisite before Phase 6 build: install **Android Build Support** module for `6000.6.11f1` via Unity Hub and lock confirmed Play Store package ID.

### 1.3 Installation Identity, Permissions & App State Behavior
- **Installation UUID:** Generated once via `Guid.NewGuid().ToString("D")` and persisted in Android private app storage (`SharedPreferences` / `PlayerPrefs` scoped strictly to the app sandbox — NEVER `ANDROID_ID`, IMEI, MAC, or GAID). Reinstall generates a fresh UUID; old token auto-expires via FCM `UNREGISTERED` cleanup.
- **Android 13+ (`POST_NOTIFICATIONS`) UX:**
  - Never asks on frame 1 of splash/boot.
  - Exposes `NotificationPermissionManager.RequestPermissionWithRationale(...)` called after initial lobby load or first match completion (configurable per game).
  - Records `GRANTED` / `DENIED` / `NOT_DETERMINED` via heartbeat so Admin Panel Device Management accurately reflects permission status.
  - If denied, gameplay continues uninterrupted and SDK respects a cooldown (never asks repeatedly every launch).
- **Foreground / Background / Terminated Handling:**
  - **Foreground:** `EssFirebaseMessagingService.onMessageReceived()` forwards payload to Unity `NotificationHandler`; game either shows a non-intrusive in-game banner (suppressing duplicate OS tray alert) OR posts a local system notification if configured — NEVER both simultaneously! Emits `notification_received` + `notification_displayed`.
  - **Background:** Android displays OS notification with title, body, optional BigPicture image, and channel sound; tapping launches `UnityPlayerGameActivity` (`singleTask` → `onNewIntent`), extracts `ess_campaign_id` + `ess_deep_link` extras, emits `notification_opened`, and invokes `NotificationDeepLinkHandler`.
  - **Terminated (Cold Start):** Tapping notification starts `UnityPlayerGameActivity`; `EssNotificationBridge.consumeLaunchNotificationExtras()` caches launch intent extras until Unity `NotificationManager` finishes boot, then emits `notification_opened` and routes cleanly to target screen (e.g., `rewards`, `tournament`, `home`) once lobby is ready.

### 1.4 Rollout Sequence (Zero Big-Bang Risk)
1. **Phase 4 (Pilot — 1 Game Only):** Integrate **`Block Grid Zen`** (`com.emperorsmartsolutions.block_grid_zen_offline`), build signed/QA APK, run full device token registration + test push + deep link + telemetry checks.
2. **Phase 5 (Pilot Trio Physical QA — 3 Games × 3 Devices):** Add **`InkClash`** and **`The Snack & Ladder Multiplayer`**, execute all 14 mandatory physical Android QA checks across 3 physical devices proving strict zero cross-game leakage.
3. **Phase 6 (Remaining Local Games Individually):** Integrate `SlinkByte` → `Flipora` → `Carrom Clash` (backup `carrom-clash-c3efc` first!) → `Ludo Vibe` (after `6000.6.11f1` AndroidPlayer + package ID confirmation) → `AMAZING BRICKS` (if separate). Provide plug-and-play `UnityIntegrationGuide.md` for Wave-2 games once cloned locally.

---

## 2. Production Deployment Plan — Contabo VPS (`95.111.242.173`)

### 2.1 Verified Upstream Docker Images & Architecture (2026 Live-Checked)
| Service | Pinned Image / Base | Bind / Port | Memory Cap | Critical Configuration |
| :--- | :--- | :---: | :---: | :--- |
| **`push-postgres`** | `postgres:18-alpine` | Internal Docker net ONLY (zero public port!) | `512m` | Volume mounted at **`/var/lib/postgresql`** (PostgreSQL 18 convention!); dedicated least-privilege DB user `ess_push_app`; `UTC` timezone |
| **`push-redis`** | `redis:8-alpine` | Internal Docker net ONLY | `256m` | `--requirepass ${REDIS_PASSWORD} --maxmemory 200mb --maxmemory-policy noeviction --appendonly yes --appendfsync everysec` (**BullMQ-safe!**) |
| **`push-api`** | Custom multi-stage `node:22-alpine` (NestJS HTTP API + BullMQ Worker) | `127.0.0.1:4400` | `512m` | Non-root `node` user, `cap_drop: [ALL]`, `no-new-privileges:true`, read-only Firebase SA mount `/run/secrets/firebase-sa.json:ro` (`chmod 400`), healthcheck `/api/v1/health/ready` |
| **`push-admin`** | Custom multi-stage `node:22-alpine` (Next.js standalone) | `127.0.0.1:3400` | `384m` | Non-root `nextjs` user, `cap_drop: [ALL]`, `no-new-privileges:true`, calls internal API over Docker network for SSR + HTTPS public API for client mutations |

### 2.2 DNS, TLS, Proxy & Monitoring Integration
- **Hostinger DNS (`emperorsmartsolutions.com`):** Add two `A` records pointing to Contabo VPS `95.111.242.173` (TTL `300`, proxied via Cloudflare Full Strict if routed through CF):
  - `push.emperorsmartsolutions.com` → Nginx → `http://127.0.0.1:3400` (Next.js Admin Panel)
  - `push-api.emperorsmartsolutions.com` → Nginx → `http://127.0.0.1:4400` (NestJS API + Unity Client endpoints)
- **Nginx Hardening:** TLS 1.3 (Let's Encrypt / Cloudflare Origin Cert), HSTS, `server_tokens off`, `client_max_body_size 256k`, `proxy_set_header X-Forwarded-For $remote_addr`, `limit_req_zone` on `/api/v1/auth/` and `/api/v1/`.
- **Observability (Plugs Directly Into Existing Live ESS Stack!):**
  - **Uptime Kuma (`status.emperorsmartsolutions.com`):** 60-second monitors on `https://push.emperorsmartsolutions.com/login` and `https://push-api.emperorsmartsolutions.com/api/v1/health/ready`.
  - **Dozzle (`logs.emperorsmartsolutions.com`):** Real-time structured redacted JSON container logs (`max-size: 10m`, `max-file: 3`).
  - **Grafana / Prometheus (`monitor.emperorsmartsolutions.com`):** Host RAM/disk alerts (`>= 80%`) + BullMQ queue depth / failed-job count alerts.
- **Backups & Tested Rollback Strategy:**
  - Daily `02:30 UTC` cron: `pg_dump -Fc` compressed & encrypted → offsite backup volume / S3 bucket (7 daily / 4 weekly / 6 monthly retention) + mandatory restore drill into scratch DB before Phase 8 sign-off.
  - Deploy rollback: Every release tagged by Git SHA (`ess-push-api:<sha>`, `ess-push-admin:<sha>`). Additive-only Prisma migrations ensure rolling back container tags to `<prev-sha>` takes `< 30 seconds` with zero data loss.
- **All-In Incremental Monthly Cloud Cost Reality Check:**
  - Contabo VPS (`95.111.242.173`): **\$0 incremental** (existing ESS infrastructure host; verify free RAM/disk >= 2 GB RAM & >= 10 GB disk before Phase 7 deploy).
  - Firebase Cloud Messaging (FCM HTTP v1): **\$0 / month** (free unlimited FCM delivery under Firebase Spark/Blaze plan).
  - Hostinger DNS & Let's Encrypt TLS: **\$0 incremental** (existing `emperorsmartsolutions.com` zone).
  - *Capacity Trigger:* If active fleet exceeds `100,000+` active installations or VPS RAM > `75%`, move `push-postgres` + `push-api` to dedicated 4 GB VPS/AWS node (~`\$18–\$35/mo`).

---

## 3. Comprehensive Testing & Physical QA Plan

### 3.1 Automated Backend Test Suite (Jest / Vitest + Supertest against Live PostgreSQL 18 + Redis 8)
| Category | Mandatory Test Cases |
| :--- | :--- |
| **Auth & Session Security** | Argon2id login success/failure, progressive lockout on 5 failures, `HttpOnly` cookie issuance, refresh rotation, **refresh token family reuse revocation**, CSRF rejection on missing/mismatched token, logout invalidation |
| **RBAC & Access Control (Negative Tests)** | Verify `VIEWER` gets `403` on create/send/edit/delete; `CAMPAIGN_MANAGER` gets `403` on `/admins` and `/games` mutation; `ADMIN` gets `403` on `/admins`; unauthenticated gets `401` across all protected routes |
| **Game & Firebase Registry** | Register new game without engine changes, unique `(package_id, platform)` conflict `409`, game-to-firebase-app FK validation, disabling `targeting_enabled` excludes game immediately |
| **Installation & HMAC Security** | Reject missing/invalid/expired/replayed HMAC nonce (`401`); reject cross-game package spoofing (`403`); idempotent register upsert (zero duplicates); token refresh rotation; stale & duplicate detection; revoke excludes from targeting |
| **Targeting Engine (Zero Leakage)** | Single-game campaign selects ONLY Game A active valid tokens; Multi-game selects ONLY Games A+C (excludes B); All-games selects ONLY `targeting_enabled = true` games; Topic campaign enforces `ess_game_<slug>_*` namespace |
| **Campaigns, Scheduling & Retry** | Transactional campaign create + estimate; `ALL_GAMES` rejected without `confirmAllGames: true`; schedule UTC persistence + `Asia/Kolkata` display + PostgreSQL reconciler pickup + cancel stops worker mid-queue; permanent FCM error marks `token_status = UNREGISTERED` (0 retries); transient FCM error retries with backoff; Safe Retry skips already `FCM_ACCEPTED` deliveries (zero duplicates) |
| **Templates, Events & Analytics** | EN/HI template variable validation (reject invalid syntax/XSS); duplicate event `dedupe_key` ignored cleanly; honest analytics denominators verified against raw DB rows |
| **Red-Team Security Suite** | `X-Forwarded-For` spoof cannot bypass rate limit; mass-assignment rejected (`400`); SSRF `imageUrl` (`http://127.0.0.1`, `http://169.254.169.254`) rejected (`400`); SQLi payload rejected; raw FCM tokens & secrets never leak in responses or logs |

### 3.2 Unity Automated Tests (`ESS.MultiGameNotifications`)
- **EditMode:** Payload JSON parsing, strict DeepLink allowlist (allows `blockgrid://rewards`, rejects `javascript:alert(1)` & arbitrary schemes), HMAC-SHA256 request signing vector matching NestJS backend, exponential backoff delay calculation, `NotificationSetupValidator` catching package mismatch / missing `google-services.json`.
- **PlayMode:** Non-blocking initialization on offline network, queued registration retry when network restores, foreground duplicate suppression, cold-start cached deep-link replay.

### 3.3 Mandatory Physical Android QA Matrix (Phase 5 — Minimum 3 Real Phones × 3 Games)
> **Zero-Fabrication Gate:** Every row below MUST be executed on **3 real Android handsets** running **Game A (`Block Grid Zen`)**, **Game B (`InkClash`)**, and **Game C (`The Snack & Ladder Multiplayer`)**, with real campaign IDs, timestamps, ADB/device logs, and screenshots recorded in `docs/audits/PHYSICAL_ANDROID_QA_REPORT.md` before marking Phase 5 passed.

| # | Mandatory Physical QA Scenario | Expected Verified Result |
| :-: | :--- | :--- |
| 1 | Send campaign targeting **ONLY Game A (`Block Grid Zen`)** | Game A device(s) receive notification; delivery record `FCM_ACCEPTED` |
| 2 | Cross-game isolation check — **Game B (`InkClash`)** | Receives **ZERO** notifications from Game A campaign |
| 3 | Cross-game isolation check — **Game C (`The Snack & Ladder`)** | Receives **ZERO** notifications from Game A campaign |
| 4 | Send campaign targeting **All 3 Games** (via All-Games confirmation modal) | All 3 games receive notification cleanly on all eligible devices |
| 5 | Multi-select targeting (**Game A + Game C**, excluding Game B) | Games A & C receive; Game B receives zero |
| 6 | **Foreground delivery** (game actively open in match/lobby) | Handled gracefully in-app without breaking gameplay or posting duplicate notifications; `notification_displayed` logged |
| 7 | **Background delivery** (game minimized) | System notification appears with icon/channel/sound/image; tapping opens game and routes deep link; `notification_opened` logged |
| 8 | **Terminated app tap** (force-stopped / swiped away) | System notification arrives; tapping cold-launches game and navigates to deep-link destination; `notification_opened` logged |
| 9 | **Denied `POST_NOTIFICATIONS` permission** (Android 13+) | Game plays normally without crashes or repeated nagging; Admin Device panel displays permission `DENIED` |
| 10 | **Token refresh** (clear app data / force token rotation) | New FCM token sent via `PATCH /installations/token`; old token invalidated; subsequent push succeeds |
| 11 | **Offline → Reconnect behavior** | Airplane mode on launch queues registration retry; reconnecting completes registration automatically with backoff |
| 12 | **Duplicate prevention** | Repeated app launches and Safe Retry runs create zero duplicate installations and zero duplicate notifications |
| 13 | **Scheduled campaign** (`Asia/Kolkata` +2 min future schedule) | Fires on exact scheduled UTC time via BullMQ + PostgreSQL record; editing/cancelling before send prevents delivery |
| 14 | **Invalid / Unregistered token handling** | Uninstall game on 1 test device, send campaign → delivery recorded `FAILED_PERMANENT` (`UNREGISTERED`), installation marked `UNREGISTERED` automatically, zero infinite retries |

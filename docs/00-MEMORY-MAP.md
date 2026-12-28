# 00 — Master Project Memory Map (`docs/00-MEMORY-MAP.md`)
## ESS Multi-Game Push Notification Center

> **Single Source of Truth Index.** Read before any edit; update in the **same turn** whenever directories, routes, DB tables, BullMQ queues, SDK classes, or constants change.

- **Current Phase:** `Reconciled Production Analytics & Centralized Eligibility Service (TargetingService shared across /analytics, /send, /devices, /history + Zero Double-Counting Exclusion Breakdown + Exact Executed-Campaign Reconciliation + Sent-Based Primary CTR + Verified Repeat-Session Active Players Across All Installs + Clickable /devices Eligibility Filters) + Full Templates CRUD & Live Placeholder Auto-Fill + Unity SDK v1.4.1 (Zero-Login First-Launch Android 13–17 Allow-Sync Fix + Session Heartbeats + Native Android Background/Terminated Telemetry + Offline Telemetry Queue + Always-On iOS mutable-content) LIVE on Contabo VPS (push.emperorsmartsolutions.com + push-api.emperorsmartsolutions.com, FCM_DRY_RUN=false)`
- **Master & Phase Reports:** [PROJECT_ONE_PAGE_DOCUMENTATION.md](../PROJECT_ONE_PAGE_DOCUMENTATION.md) · [IOS_PUSH_SETUP_GUIDE.md](../IOS_PUSH_SETUP_GUIDE.md) · [MASTER_GAME_PUSH_INTEGRATION_GUIDE.md](../MASTER_GAME_PUSH_INTEGRATION_GUIDE.md) · [GAME_BY_GAME_PUSH_INTEGRATION_STATUS.md](../GAME_BY_GAME_PUSH_INTEGRATION_STATUS.md) · [MASTER_DOCUMENTATION.md](../MASTER_DOCUMENTATION.md) · [FIREBASE_17_GAMES_INTEGRATION_MATRIX.md](../FIREBASE_17_GAMES_INTEGRATION_MATRIX.md) · [FIREBASE_MASTER_CREDENTIALS_AND_17_GAMES_REGISTRY.md](../FIREBASE_MASTER_CREDENTIALS_AND_17_GAMES_REGISTRY.md) · [FIREBASE_UNITY_COMPATIBILITY_AUDIT.md](../FIREBASE_UNITY_COMPATIBILITY_AUDIT.md) · [PHASE_B_UNITY_PACKAGE_IMPLEMENTATION_REPORT.md](../PHASE_B_UNITY_PACKAGE_IMPLEMENTATION_REPORT.md) · [PHASE_C_BACKEND_SECURITY_IMPLEMENTATION_REPORT.md](../PHASE_C_BACKEND_SECURITY_IMPLEMENTATION_REPORT.md) · [PHASE_D_BLOCK_GRID_ZEN_PILOT_REPORT.md](../PHASE_D_BLOCK_GRID_ZEN_PILOT_REPORT.md)
- **Owning Firebase Project (LIVE):** `ESS-MULTIGAME-NOTIFICATIONS` (`ess-multigame-notifications`, Project # / Sender ID `403886749307`, sole Owner `emperorsmartsolutions@gmail.com`, `karanmack5356@gmail.com` = `Viewer` only, 19 Android apps + 10 iOS apps = 29/30 Spark slots)
- **Pilot Unity Game (Phase 4/5):** `Block Grid Zen` (`com.emperorsmartsolutions.block_grid_zen_offline`, Unity `6000.3.29f1`)
- **Production Host (LIVE — Isolated Docker Stack):** Contabo VPS (`95.111.242.173`, `/srv/apps/ess-push-admin/`) — `https://push.emperorsmartsolutions.com` (Admin Panel, `127.0.0.1:3400`) + `https://push-api.emperorsmartsolutions.com` (Central Push API, `127.0.0.1:4400`), isolated `postgres:18-alpine` + `redis:8-alpine` (`noeviction`), Let's Encrypt TLS 1.3, daily `02:30 UTC` `pg_dump -Fc` to `/srv/backups/ess-push-admin/`

---

## 1. Planned Repository Directory Ownership

```text
D:\push-admin\
├── AGENTS.md                                      # Project rules, stack, locked decisions
├── PROJECT_DISCOVERY_REPORT.md                    # Phase 0 read-only discovery & compatibility report
├── docs/
│   ├── 00-MEMORY-MAP.md                           # This 1-page master index
│   ├── 01-SCOPE-AND-SOP.md                        # Scope, 18+1 Play Console games roster, Firebase registration plan
│   ├── 02-ARCHITECTURE-AND-DATA.md                # System architecture, ER diagram, 17-table schema, API v1, security, FCM engine
│   ├── 03-DESIGN-AND-GEOMETRY.md                  # Top-5 benchmark, visual tokens, 9-page Sidebar IA, screen matrix, UX/copy rules
│   ├── 04-DECISIONS-AND-FIX-LOG.md                # ADRs (ADR-001..010) + Anti-Loophole Bug Ledger
│   ├── 05-UNITY-SDK-DEPLOYMENT-AND-QA-PLAN.md     # Unity Native FCM UPM strategy, Contabo VPS deploy plan, 3-device QA plan
│   └── audits/                                    # Phase 2–8 security, database, release-gate, and physical QA reports
├── packages/
│   ├── shared/                                    # Shared TypeScript enums, Zod schemas, error codes, template variable validator
│   └── com.ess.multigame-notifications/           # Reusable UPM package v1.3.0 (excluded from pnpm-workspace.yaml; Runtime C#, Runtime/Plugins/Android Java FID bridge, Runtime/Plugins/iOS Obj-C++ FCM/AppCheck bridge, Editor Android+iOS validator & Xcode postprocessor, 32 NUnit tests, Docs)
├── apps/
│   ├── api/                                       # NestJS Modular Monolith (REST /api/v1 + BullMQ Workers + Prisma)
│   │   ├── prisma/                                # schema.prisma + additive SQL migrations + seed.ts
│   │   └── src/
│   │       ├── common/                            # Guards, RBAC, RateLimiter, ExceptionFilter, Pino redacted logger, HMAC verifier
│   │       └── modules/                           # auth, games, firebase, installations, campaigns, targeting, schedules, delivery, templates, events, analytics, admins, audit, media, health
│   └── admin/                                     # Next.js App Router Admin Panel (Tailwind CSS + Server-Protected Cookies)
│       └── src/
│           ├── app/(auth)/                        # /login
│           ├── app/(app)/                         # /overview, /games, /send, /history, /history/[id], /devices, /campaigns, /scheduled, /templates, /analytics, /admins
│           ├── app/(legal)/                       # /privacy, /terms
│           └── components/                        # Sidebar, Topbar, Composer, Preview, DataTable, Drawers, Modals, CookieBanner
└── infra/
    ├── Dockerfile.api                             # Multi-stage non-root NestJS API + Worker image (node:22-alpine)
    ├── Dockerfile.admin                           # Multi-stage non-root Next.js standalone image (node:22-alpine)
    ├── docker-compose.prod.yml                    # Contabo VPS production stack (isolated network/volumes, loopback 3400/4400, cap_drop: ALL, healthchecks)
    ├── backup-postgres.sh                         # Daily 02:30 UTC compressed pg_dump -Fc to /srv/backups/ess-push-admin/ (7-day retention)
    └── nginx/                                     # push.emperorsmartsolutions.com.conf + push-api.emperorsmartsolutions.com.conf (Certbot TLS)
```

---

## 2. Database Tables Registry (PostgreSQL 18 / Prisma — 20 Normalized Tables + CHECK & Partial Indexes)

| # | Table Name | Purpose |
| :-: | :--- | :--- |
| 1 | `admin_users` | Studio admin accounts (Argon2id hash, status, last login, lockout metadata) |
| 2 | `roles` | Normalized roles (`SUPER_ADMIN`, `ADMIN`, `CAMPAIGN_MANAGER`, `VIEWER`) |
| 3 | `permissions` | Fine-grained permission keys (`campaigns:send`, `games:write`, `admins:manage`, etc.) |
| 4 | `role_permissions` | Junction table mapping `roles ↔ permissions` (3NF/BCNF) |
| 5 | `admin_refresh_tokens` | Hashed refresh token rotation + `family_id` reuse-detection revocation |
| 6 | `firebase_projects` | Firebase project metadata & secret-vault credential path ref (NEVER plaintext private keys) |
| 7 | `games` | Master game registry (`slug`, `display_name`, `package_id`, `platform`, `current_version`, `targeting_enabled`, `status`) |
| 8 | `firebase_android_apps` | Registered Android & iOS apps inside the Firebase project (`platform`, `mobilesdk_app_id`, `package_name`, `apple_team_id`; unique per `(project, package_name, platform)`) |
| 9 | `game_firebase_apps` | Strict validated mapping between `games` and `firebase_android_apps` (`platform`, 1 primary Android + 1 primary iOS per game enforced via partial unique index) |
| 10 | `game_sdk_keys` | Per-game hashed HMAC registration secret (`key_prefix`, `secret_hash` / encrypted key ref) for authenticating Unity installation calls |
| 11 | `device_installations` | Independent per-game installation UUID, `identifier_type` (`FID`/`FCM_TOKEN`), AES-256-GCM encrypted `firebase_installation_id_ciphertext` / `fcm_token_ciphertext`, SHA-256 hashes, masked preview, `sdk_version`, `attestation_status`, short-lived `installation_credential_hash`, `permission_status`, `token_status`, `status` |
| 12 | `game_topic_subscriptions` | Game-namespaced FCM topic subscriptions (`ess_game_<slug>_<topic>`) per installation |
| 13 | `notification_templates` | Reusable EN / HI / GU templates with `notification_type` (`TEXT`/`IMAGE`/`IMAGE_URL`), optional `deep_link`/`click_url` preserved on all types, `GET /api/v1/templates?notificationType=...` filter, and validated `{{var}}` schema |
| 14 | `notification_campaigns` | Campaigns with `notification_type` (`TEXT`/`IMAGE`/`IMAGE_URL`), `image_url`, `click_url`, `deep_link`, `target_installation_ids_json` (for `SPECIFIC_DEVICES`), status lifecycle, custom data payload, and idempotency key |
| 15 | `notification_targets` | Normalized campaign target rows (`ALL_GAMES`, `SINGLE_GAME`, `SELECTED_GAMES`, `SPECIFIC_DEVICES`, `TOPIC`, `SEGMENT`) linked via FK to `games` |
| 16 | `scheduled_notifications` | PostgreSQL source of truth for scheduled UTC timestamps, `Asia/Kolkata` display timezone, BullMQ `job_id`, reconciliation status |
| 17 | `notification_deliveries` | Per-installation (or topic-send) immutable delivery attempt log (`delivery_uuid`, `fcm_message_id`, `status`, `error_code`, `failure_class`, `attempt_count`, `retry_of_id`) |
| 18 | `notification_events` | Deduplicated client telemetry (`notification_received`, `notification_displayed`, `notification_opened`, `notification_action_clicked`) |
| 19 | `admin_audit_logs` | Append-only immutable compliance log of all admin & campaign mutations |
| 20 | `game_store_downloads` | Normalized daily store-reported downloads per `(game_id, platform, report_date)` from Google Play / App Store Connect / Manual Import (`downloads >= 0` CHECK) |

---

## 3. BullMQ Queues & Single-Source Constants

| Constant / Queue | Value | Rule |
| :--- | :--- | :--- |
| `API_PREFIX` | `/api/v1` | Strictly versioned REST API + authenticated WebSocket `/api/v1/ws/analytics` (native `ws` + Redis Pub/Sub `ess:realtime:analytics`) |
| `DEVICE_AUTH_MODES` | `X-Firebase-AppCheck` (production primary) · `Authorization: Bearer ess_inst_*` (scoped 24h cred) · `X-ESS-Game-Key` HMAC · `X-ESS-Dev-Attestation` (non-prod only, hard-blocked in prod) | Zero static secrets in APKs; server-verified Firebase App ID + Redis nonce anti-replay |
| `FIREBASE_ADMIN_SDK` | `firebase-admin@14.7.0` modular subpaths (`firebase-admin/app`, `messaging`, `app-check`) | Strict `FidMulticastMessage` (`fids[]`, `DeliveryChannel.FID`) vs `MulticastMessage` (`tokens[]`, `DeliveryChannel.TOKEN`) separation |
| `ADMIN_DEFAULT_TZ` | `Asia/Kolkata` | Display timezone in Admin UI; **all DB timestamps stored in UTC** |
| `FCM_MULTICAST_BATCH_SIZE` | `500` | Firebase Admin SDK `sendEachForMulticast` hard max per call |
| `TOPIC_NAMESPACE_PREFIX` | `ess_game_` | Format: `ess_game_<game_slug>_<topic_key>` (zero cross-game shared topics) |
| Queue: `campaign-scheduler` | Delayed BullMQ jobs + 60s PostgreSQL reconciler | PostgreSQL `scheduled_notifications` is source of truth; reconciler heals missed Redis jobs |
| Queue: `campaign-fanout` | Resolves verified targets → writes `notification_deliveries` → executes bounded 500-token FCM multicast batches | Enforces idempotency (`delivery_key`), mid-flight cancellation check, auto `UNREGISTERED`/`INVALID` cleanup, transient-only Safe Retry |
| Local Ports (Dev) | Admin `127.0.0.1:3400` · API `127.0.0.1:4400` · PG `5432` (`ess_push_center`) · Redis `6385` (`docker-compose.dev.yml`, `redis:8-alpine`, `noeviction`) | Non-colliding with existing ESS studio ports (`3100`, `3300`, `4100`, `4200–4250`, local Redis `6379`/`6380`/`6382`) |
| Contabo VPS Ports (Phase 7) | Admin `127.0.0.1:3400` · API `127.0.0.1:4400` · PG/Redis internal Docker network ONLY | Strictly loopback behind TLS reverse proxy |

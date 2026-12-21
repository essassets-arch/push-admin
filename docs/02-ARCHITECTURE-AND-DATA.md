# 02 — System Architecture, Database ER Schema, REST API & Security (`docs/02-ARCHITECTURE-AND-DATA.md`)

---

## 1. High-Level System Architecture (Modular Monolith)

```mermaid
flowchart TD
    subgraph AdminUI["Next.js App Router Admin Panel (apps/admin :3400)"]
        Login["Admin Login (HttpOnly Cookie + CSRF)"]
        Pages["9 Core Modules: Overview, Games, Send, Devices, Campaigns, Scheduled, Templates, Analytics, Admins"]
    end

    subgraph Edge["Contabo VPS Edge (Cloudflare WAF + Nginx TLS)"]
        Proxy["Nginx Reverse Proxy\n(TLS 1.3 · Rate Limits · X-Forwarded-For Overwrite)"]
    end

    subgraph Backend["NestJS Modular Monolith (apps/api :4400)"]
        direction TB
        API["HTTP REST Layer (/api/v1)\nGlobal ValidationPipe · Helmet · Redacted Pino Logger"]
        AuthMod["Auth & RBAC Module\n(Argon2id · Short JWT · Rotating Refresh · 4 Roles)"]
        RegMod["Game & Firebase Registry Module"]
        InstMod["Installation & Token Module\n(HMAC Game Key Auth · Dedup · Rotation · Revoke)"]
        CampMod["Campaign, Template & Schedule Module"]
        TgtEng["Targeting Engine\n(Strict Game->App->Installation FK Join)"]
        AnalMod["Honest Analytics & Event Telemetry Module\n(Deduplicated Received/Displayed/Opened)"]
        AuditMod["Immutable Admin Audit Log Module"]
        Worker["BullMQ Delivery & Scheduler Workers\n(Fan-Out · 500-Token FCM Batches · Retry w/ Jitter · PG Reconciler)"]
    end

    subgraph Data["Dedicated Persistent Infrastructure"]
        PG[("PostgreSQL 18\n(19 Normalized Tables · UTC Timestamps)")]
        Redis[("Redis 8 (noeviction + AOF)\nBullMQ Queues + Distributed Rate Limits")]
        Vault["Read-Only Secret File\n(/opt/ess-push/secrets/firebase-sa.json)"]
    end

    subgraph Firebase["ONE Firebase Project: ESS-MULTIGAME-NOTIFICATIONS"]
        FCM["Firebase Cloud Messaging HTTP v1 API\n(via firebase-admin SDK)"]
        Apps["18+ Isolated Android App Registrations\n(Each with own Package ID & google-services.json)"]
    end

    subgraph Games["Unity Android Games (ESS.MultiGameNotifications UPM)"]
        G1["Block Grid Zen (Pilot)"]
        G2["InkClash · Snack & Ladder · SlinkByte · Flipora · Carrom Clash ..."]
    end

    AdminUI -->|HTTPS| Proxy
    Games -->|HTTPS + X-ESS-Game-Key + HMAC| Proxy
    Proxy --> API
    API --> AuthMod & RegMod & InstMod & CampMod & AnalMod & AuditMod
    CampMod --> TgtEng
    CampMod -->|Enqueue| Redis
    Worker -->|Consume| Redis
    AuthMod & RegMod & InstMod & CampMod & TgtEng & AnalMod & AuditMod & Worker --> PG
    Worker -->|Read Creds Once| Vault
    Worker -->|sendEachForMulticast <= 500 / Topic Send| FCM
    FCM --> Apps
    Apps -->|FCM Push| Games
    Games -->|POST /api/v1/events/ingest| Proxy
```

### Architectural Invariants
1. **Zero Cross-Game Audience Leakage:** Targeting NEVER queries `device_installations` by raw `package_name` string. It resolves `notification_targets.game_id` → verifies `games.targeting_enabled = true` AND active `game_firebase_apps` link → filters `device_installations` strictly by `game_id`, `status = 'ACTIVE'`, `token_status = 'VALID'`, `deleted_at IS NULL`.
2. **PostgreSQL Is Source of Truth for Scheduling:** Every scheduled campaign writes a durable row in `scheduled_notifications` (UTC `scheduled_for_utc`, display TZ `Asia/Kolkata`, status `SCHEDULED`) **inside the same transaction** before enqueueing a BullMQ delayed job. A 60-second PostgreSQL reconciler worker catches any missed/stalled jobs if Redis ever restarts, guaranteeing zero lost schedules and zero double-sends via atomic status transitions (`SCHEDULED → QUEUED`).
3. **Strict Modular Separation (Zero Microservice Bloat):** Both HTTP API and BullMQ Workers live inside `apps/api`, sharing Prisma models, Targeting Engine, and DTOs. In production, we can run `MODE=all` (single process on low traffic) or `MODE=api` + `MODE=worker` containers from the same Docker image with zero code duplication.

---

## 2. Database ER Diagram (PostgreSQL 18 + Prisma — 3NF / BCNF)

```mermaid
erDiagram
    roles ||--o{ role_permissions : has
    permissions ||--o{ role_permissions : grants
    roles ||--o{ admin_users : assigned_to
    admin_users ||--o{ admin_refresh_tokens : owns
    admin_users ||--o{ admin_audit_logs : records
    admin_users ||--o{ notification_campaigns : creates
    admin_users ||--o{ notification_templates : creates

    firebase_projects ||--o{ firebase_android_apps : contains
    games ||--o{ game_firebase_apps : maps_to
    firebase_android_apps ||--o{ game_firebase_apps : mapped_by
    games ||--o{ game_sdk_keys : authenticates_with
    games ||--o{ device_installations : owns
    firebase_android_apps ||--o{ device_installations : registered_under
    device_installations ||--o{ game_topic_subscriptions : subscribes
    games ||--o{ game_topic_subscriptions : namespaces

    games ||--o{ notification_templates : optional_scope
    notification_templates ||--o{ notification_campaigns : optional_source
    notification_campaigns ||--o{ notification_targets : targets
    games ||--o{ notification_targets : targeted_game
    notification_campaigns ||--o| scheduled_notifications : schedules
    notification_campaigns ||--o{ notification_deliveries : dispatches
    device_installations ||--o{ notification_deliveries : receives
    games ||--o{ notification_deliveries : belongs_to
    notification_campaigns ||--o{ notification_events : tracks
    device_installations ||--o{ notification_events : emits
    games ||--o{ notification_events : scopes
```

---

## 3. Normalized Table Specification, Constraints & Indexing Plan

All 19 tables enforce:
- **UUID v4 Primary Keys** (`@id @default(uuid()) @db.Uuid`)
- **UTC Timestamps** (`@db.Timestamptz(6)`)
- **Explicit Foreign Key `onDelete` Semantics** (`Restrict` on games/campaigns/deliveries/audit logs to prevent accidental history wipes; `Cascade` only on tightly owned child rows like `role_permissions` & `admin_refresh_tokens`)
- **PostgreSQL `CHECK` Constraints & Partial Unique Indexes** applied via additive Prisma SQL migrations

| Table | Key Columns | Mandatory Constraints (`UNIQUE`, `CHECK`, Partial Index) | Query-Driven Indexes |
| :--- | :--- | :--- | :--- |
| `roles` | `id`, `code` (`SUPER_ADMIN`\|`ADMIN`\|`CAMPAIGN_MANAGER`\|`VIEWER`), `name`, `description` | `UNIQUE(code)` | PK on `id` |
| `permissions` | `id`, `code` (e.g., `campaigns:send`, `games:write`, `devices:revoke`), `module`, `description` | `UNIQUE(code)` | `INDEX(module)` |
| `role_permissions` | `role_id`, `permission_id` | Composite PK `(role_id, permission_id)`, `FK CASCADE` | `INDEX(permission_id)` |
| `admin_users` | `id`, `email`, `full_name`, `password_hash` (Argon2id), `role_id`, `status` (`ACTIVE`\|`DISABLED`\|`LOCKED`), `failed_login_count`, `locked_until`, `last_login_at`, `deleted_at` | Partial `UNIQUE(LOWER(email)) WHERE deleted_at IS NULL`; `CHECK(failed_login_count >= 0)` | `INDEX(role_id, status)` |
| `admin_refresh_tokens` | `id`, `admin_user_id`, `family_id`, `token_hash` (SHA-256), `expires_at`, `used_at`, `revoked_at`, `ip_hash`, `user_agent_hash` | `UNIQUE(token_hash)` | `INDEX(admin_user_id, revoked_at)`, `INDEX(family_id)` |
| `firebase_projects` | `id`, `project_id`, `project_number`, `display_name`, `credential_vault_ref` (file path/env key ONLY — **NEVER raw JSON**), `is_default`, `status` | `UNIQUE(project_id)` | `INDEX(status)` |
| `games` | `id`, `slug`, `name`, `package_id`, `platform` (`ANDROID`\|`IOS`), `current_version`, `targeting_enabled`, `status` (`ACTIVE`\|`PAUSED`\|`DRAFT`\|`ARCHIVED`), `default_channel_id`, `deep_link_scheme`, `last_activity_at`, `deleted_at` | Partial `UNIQUE(slug) WHERE deleted_at IS NULL`; Partial `UNIQUE(package_id, platform) WHERE deleted_at IS NULL` | `INDEX(status, targeting_enabled)`, `INDEX(created_at DESC)` |
| `firebase_android_apps` | `id`, `firebase_project_id`, `firebase_app_id` (`1:xxx:android:yyy`), `package_name`, `display_name`, `status` | `UNIQUE(firebase_app_id)`; `UNIQUE(firebase_project_id, package_name)` | `INDEX(firebase_project_id)` |
| `game_firebase_apps` | `id`, `game_id`, `firebase_android_app_id`, `is_primary`, `verified_at` | `UNIQUE(game_id, firebase_android_app_id)`; Partial `UNIQUE(game_id) WHERE is_primary = true` | `INDEX(firebase_android_app_id)` |
| `game_sdk_keys` | `id`, `game_id`, `key_id` (public prefix e.g. `essgk_live_...`), `secret_ciphertext` (AES-256-GCM encrypted HMAC signing secret, key-versioned), `status` (`ACTIVE`\|`ROTATING`\|`REVOKED`), `expires_at`, `last_used_at` | `UNIQUE(key_id)` | `INDEX(game_id, status)` |
| `device_installations` | `id`, `game_id`, `firebase_android_app_id`, `installation_uuid` (client-generated UUID v4), `platform`, `app_version`, `os_version`, `device_model`, `locale`, `timezone`, `fcm_token`, `fcm_token_hash` (SHA-256 for fast index/dedup), `fcm_token_masked` (e.g., `fK9a...7xQ2`), `token_status` (`VALID`\|`STALE`\|`INVALID`\|`UNREGISTERED`), `permission_status` (`GRANTED`\|`DENIED`\|`NOT_DETERMINED`\|`UNKNOWN`), `status` (`ACTIVE`\|`DISABLED`\|`REVOKED`), `last_token_updated_at`, `last_heartbeat_at`, `last_activity_at`, `deleted_at` | Partial `UNIQUE(game_id, installation_uuid) WHERE deleted_at IS NULL`; `CHECK(LENGTH(installation_uuid) >= 16)` | `INDEX(game_id, status, token_status, deleted_at)` (Targeting hot path!); `INDEX(game_id, fcm_token_hash)` (Duplicate detection); `INDEX(game_id, app_version)`; `INDEX(last_activity_at DESC)` |
| `game_topic_subscriptions` | `id`, `game_id`, `installation_id`, `topic_name` (`ess_game_<slug>_<name>`), `subscribed`, `synced_at` | `UNIQUE(installation_id, topic_name)`; `CHECK(topic_name LIKE 'ess_game_%')` | `INDEX(game_id, topic_name, subscribed)` |
| `notification_templates` | `id`, `game_id` (nullable = general), `name`, `language` (`en`\|`hi`\|ISO code), `title`, `body`, `image_url`, `deep_link`, `custom_payload_json`, `variables_schema_json`, `created_by_id`, `deleted_at` | Partial `UNIQUE(name, language, COALESCE(game_id, '00000000-0000-0000-0000-000000000000')) WHERE deleted_at IS NULL` | `INDEX(game_id, language, deleted_at)` |
| `notification_campaigns` | `id`, `name`, `template_id` (nullable), `title`, `body`, `image_url`, `icon_config_json`, `category`, `deep_link`, `custom_data_json`, `language`, `priority` (`NORMAL`\|`HIGH`), `target_mode` (`ALL_GAMES`\|`SINGLE_GAME`\|`SELECTED_GAMES`\|`TOPIC`\|`SEGMENT`), `segment_filter_json`, `status` (`DRAFT`\|`SCHEDULED`\|`QUEUED`\|`PROCESSING`\|`COMPLETED`\|`PARTIALLY_FAILED`\|`FAILED`\|`CANCELLED`), `idempotency_key`, `estimated_target_count`, `submitted_count`, `fcm_accepted_count`, `failed_count`, `created_by_id`, `submitted_at`, `completed_at`, `cancelled_at`, `deleted_at` | `UNIQUE(idempotency_key)`; `CHECK(estimated_target_count >= 0 AND submitted_count >= 0 AND fcm_accepted_count >= 0 AND failed_count >= 0)` | `INDEX(status, created_at DESC)`, `INDEX(created_by_id, created_at DESC)` |
| `notification_targets` | `id`, `campaign_id`, `game_id` (FK to `games` — always explicitly materialized even for `ALL_GAMES` snapshot!), `topic_name` (nullable), `segment_filter_json` (nullable), `estimated_installations` | `UNIQUE(campaign_id, game_id, COALESCE(topic_name, ''))` | `INDEX(game_id, campaign_id)` |
| `scheduled_notifications` | `id`, `campaign_id`, `scheduled_for_utc`, `display_timezone` (default `Asia/Kolkata`), `bullmq_job_id`, `status` (`SCHEDULED`\|`ENQUEUED`\|`EXECUTED`\|`CANCELLED`\|`FAILED`), `executed_at`, `cancelled_at`, `updated_by_id` | `UNIQUE(campaign_id)` | Partial `INDEX(scheduled_for_utc) WHERE status = 'SCHEDULED'` (Reconciler hot path!) |
| `notification_deliveries` | `id`, `delivery_key` (deterministic `campaign_id:installation_id:attempt_group` idempotency key), `campaign_id`, `game_id`, `installation_id` (nullable ONLY for topic-level sends), `delivery_channel` (`TOKEN`\|`TOPIC`), `topic_name` (nullable), `fcm_message_id`, `status` (`QUEUED`\|`SUBMITTED`\|`FCM_ACCEPTED`\|`FAILED_TRANSIENT`\|`FAILED_PERMANENT`\|`CANCELLED`), `error_code`, `error_message`, `attempt_count`, `retry_of_delivery_id`, `sent_at` | `UNIQUE(delivery_key)`; `CHECK(attempt_count >= 0)` | `INDEX(campaign_id, status)`, `INDEX(campaign_id, game_id, status)`, `INDEX(installation_id, sent_at DESC)`, Partial `INDEX(campaign_id) WHERE status = 'FAILED_TRANSIENT'` |
| `notification_events` | `id`, `dedupe_key` (`campaign_id:installation_id:event_type`), `campaign_id`, `game_id`, `installation_id`, `event_type` (`notification_received`\|`notification_displayed`\|`notification_opened`\|`notification_action_clicked`), `payload_version`, `occurred_at_utc`, `received_at_utc`, `metadata_json` | `UNIQUE(dedupe_key)` (Strict deduplication!) | `INDEX(campaign_id, event_type)`, `INDEX(game_id, event_type, occurred_at_utc DESC)`, `INDEX(installation_id, occurred_at_utc DESC)` |
| `admin_audit_logs` | `id`, `actor_admin_id` (nullable for system worker), `actor_email`, `actor_role`, `action`, `resource_type`, `resource_id`, `before_json` (redacted), `after_json` (redacted), `ip_hash`, `user_agent`, `request_id`, `created_at` | Append-only (zero `UPDATE`/`DELETE` service methods!) | `INDEX(resource_type, resource_id, created_at DESC)`, `INDEX(actor_admin_id, created_at DESC)`, `INDEX(created_at DESC)` |

> **Why `notification_targets` materializes explicit `game_id` rows even for `ALL_GAMES`:** When an operator triggers an `ALL_GAMES` campaign, the backend snapshots every eligible active game at send time into `notification_targets`. That ensures historical campaign audits show the **exact list of games targeted on that date**, even if new games are onboarded later!

---

## 4. Versioned REST API Specification (`/api/v1`)

All endpoints enforce global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`, standardized JSON error envelopes (`{ statusCode, code, message, requestId }`), bounded payload size limits (`<= 256 KB`), and server-side pagination (`page` default `1`, `limit` default `25`, strict max `100`, allowlisted `sortBy`/`sortOrder`).

### 4.1 Authentication & Admin Session (`/api/v1/auth`)
| Method & Path | Auth / Role | Purpose & Security Controls |
| :--- | :--- | :--- |
| `POST /api/v1/auth/login` | Public (Strict Redis Rate Limit `5/15m IP+Email`, `20/1h Email`, progressive lockout) | Verifies Argon2id password, sets `HttpOnly; Secure; SameSite=Lax` access (`15m`) + refresh (`7d`) cookies + readable CSRF double-submit cookie, writes audit log |
| `POST /api/v1/auth/refresh` | Refresh Cookie + CSRF | Rotates refresh token within `family_id`; **reuse of a previously rotated token immediately revokes the entire token family** & logs security alert |
| `POST /api/v1/auth/logout` | Admin Cookie + CSRF | Revokes active refresh token family in PostgreSQL, clears cookies, writes audit log |
| `GET /api/v1/auth/me` | Admin Cookie | Returns authenticated admin profile, role, effective permissions array (never returns password hash or secrets) |

### 4.2 Games & Firebase Registry (`/api/v1/games`, `/api/v1/firebase`)
| Method & Path | Role | Purpose |
| :--- | :--- | :--- |
| `GET /api/v1/games` | `VIEWER+` | Paginated, searchable, filterable (`status`, `targetingEnabled`, `platform`) list of registered games with live counts (installations, active tokens, last activity) |
| `POST /api/v1/games` | `ADMIN+` | Registers a new game + links its verified `firebase_android_app_id` + generates an initial per-game HMAC SDK key (plaintext shown ONCE on creation!) |
| `GET /api/v1/games/:id` | `VIEWER+` | Full game detail including Firebase Project ID, Firebase Android App ID, Package ID, masked SDK key prefixes, and topic namespaces |
| `PATCH /api/v1/games/:id` | `ADMIN+` | Updates display name, version, `targetingEnabled`, status, default channel, deep-link scheme (package ID locked once active installations exist unless `SUPER_ADMIN` with explicit confirmation) |
| `GET /api/v1/games/:id/statistics` | `VIEWER+` | Real DB-backed game stats (total/active/stale installations, permission granted %, campaigns sent, FCM accepted/failed, displayed/opened events) with date range filter |
| `POST /api/v1/games/:id/sdk-keys/rotate` | `ADMIN+` | Rotates per-game HMAC key with overlap grace period (`ROTATING`) so live APKs don't break mid-rollout |
| `GET /api/v1/firebase/projects` | `ADMIN+` | Lists configured Firebase projects & registered Android apps (zero service-account credentials returned) |
| `POST /api/v1/firebase/android-apps` | `SUPER_ADMIN` | Registers a Firebase Android App metadata entry (`firebaseAppId`, `packageName`) under the configured Firebase project |

### 4.3 Device Installations & Unity Client Telemetry (`/api/v1/installations`, `/api/v1/events`)

> **Zero Unauthenticated Token Injection:** Every Unity client call (`/installations/register`, `/installations/token`, `/installations/heartbeat`, `/installations/revoke`, `/events/ingest`) MUST authenticate via per-game **HMAC-SHA256 Request Signature**:
> - Headers: `X-ESS-Game-Key: <key_id>`, `X-ESS-Timestamp: <unix_sec>`, `X-ESS-Nonce: <uuid>`, `X-ESS-Signature: hmac_sha256(secret, method + "\n" + path + "\n" + timestamp + "\n" + nonce + "\n" + sha256(body))`
> - Server checks: valid active `game_sdk_keys` record → binds request strictly to `key.game_id` (client cannot forge another game's `gameId` or `packageId`!) → rejects timestamps `> ±300s` → rejects replayed `nonce` via Redis `SET NX EX 600` → verifies signature via `crypto.timingSafeEqual`!

| Method & Path | Auth | Purpose |
| :--- | :--- | :--- |
| `POST /api/v1/installations/register` | Unity Game HMAC Key | Idempotent upsert on `(game_id, installation_uuid)`: validates `packageId` matches `game.package_id` and active `game_firebase_apps`, stores token + hash + masked display (`fK9a...7xQ2`), records `appVersion`, `permissionStatus`, `locale`, `timezone`; flags duplicate FCM tokens on older installations of the same game |
| `PATCH /api/v1/installations/token` | Unity Game HMAC Key | Updates rotated FCM token for `(game_id, installation_uuid)`, resets `token_status = 'VALID'`, updates `last_token_updated_at` |
| `POST /api/v1/installations/heartbeat` | Unity Game HMAC Key | Lightweight session heartbeat updating `app_version`, `permission_status`, `last_heartbeat_at`, `last_activity_at` (rate-limited per installation) |
| `POST /api/v1/installations/revoke` | Unity Game HMAC Key OR `ADMIN+` | Marks installation `REVOKED`, invalidates token from targeting |
| `GET /api/v1/installations` | `VIEWER+` | Paginated device registry (search by installation UUID/app version; filter by `gameId`, `appVersion`, `tokenStatus`, `permissionStatus`, `status`, `onlyStale`, `onlyDuplicates`). **Always returns masked FCM tokens only!** |
| `GET /api/v1/installations/:id` | `VIEWER+` | Full installation detail + recent deliveries + topic subscriptions (FCM token masked) |
| `PATCH /api/v1/installations/:id/disable` | `ADMIN+` | Admin disables/re-enables installation for targeting (audit logged) |
| `POST /api/v1/events/ingest` | Unity Game HMAC Key | Deduplicated (`dedupe_key`) ingestion of `notification_received`, `notification_displayed`, `notification_opened`, `notification_action_clicked` — verifies `campaign_id` & `installation_id` belong to authenticated `game_id`! |

### 4.4 Campaigns, Targeting Preview, Scheduling, Templates & Analytics
| Method & Path | Role | Purpose |
| :--- | :--- | :--- |
| `POST /api/v1/campaigns/estimate` | `CAMPAIGN_MANAGER+` | Real-time server-side target estimation returning exact affected games list + active eligible installation count before send |
| `POST /api/v1/campaigns` | `CAMPAIGN_MANAGER+` | Creates Draft (or Scheduled) campaign inside a DB transaction; validates all target games exist & have `targeting_enabled = true` |
| `GET /api/v1/campaigns` | `VIEWER+` | Paginated campaign history with status, game, and date-range filters + real delivery/open summary counts |
| `GET /api/v1/campaigns/:id` | `VIEWER+` | Campaign detail + per-game breakdown + paginated delivery attempt logs (`GET /api/v1/campaigns/:id/deliveries`) |
| `PATCH /api/v1/campaigns/:id` | `CAMPAIGN_MANAGER+` | Edits `DRAFT` or `SCHEDULED` campaigns only (rejects edits once `QUEUED`/`PROCESSING`/`COMPLETED`) |
| `POST /api/v1/campaigns/:id/send` | `CAMPAIGN_MANAGER+` | Validates `Idempotency-Key`, verifies non-empty valid targets (requires explicit `confirmAllGames: true` for `ALL_GAMES`), atomically transitions `DRAFT → QUEUED`, enqueues `campaign-fanout` |
| `POST /api/v1/campaigns/:id/test` | `CAMPAIGN_MANAGER+` | Sends a real single-device test FCM notification to 1 explicitly selected test `installationId` (marked clearly as test, never mutates campaign broadcast state) |
| `POST /api/v1/campaigns/:id/cancel` | `CAMPAIGN_MANAGER+` | Cancels `SCHEDULED` / `QUEUED` / `PROCESSING` campaign (removes BullMQ delayed job, sets DB status `CANCELLED`; workers re-check status before every batch!) |
| `POST /api/v1/campaigns/:id/retry` | `CAMPAIGN_MANAGER+` | Safely retries **ONLY** `FAILED_TRANSIENT` deliveries (never retries `FCM_ACCEPTED` or `FAILED_PERMANENT`!) using new deterministic `delivery_key` linked via `retry_of_delivery_id` |
| `GET/POST/PATCH/DELETE /api/v1/templates` | `VIEWER+` / `CAMPAIGN_MANAGER+` | Full CRUD for reusable Hindi/English templates with strict `{{variable}}` allowlist validation (blocks script injection / malformed placeholders) |
| `GET/POST/PATCH /api/v1/schedules`, `POST /api/v1/schedules/:id/cancel` | `VIEWER+` / `CAMPAIGN_MANAGER+` | Manage persistent PostgreSQL + BullMQ scheduled notifications (input accepts ISO UTC or `Asia/Kolkata` + TZ, stored strictly UTC) |
| `GET /api/v1/analytics/overview`, `/games`, `/campaigns`, `/deliveries` | `VIEWER+` | Date-filtered (`today`, `yesterday`, `7d`, `30d`, `custom`) honest analytics with transparent denominators |
| `GET/POST/PATCH /api/v1/admins`, `GET /api/v1/audit-logs` | `SUPER_ADMIN` (`audit-logs`: `ADMIN+`) | Admin account & role management + paginated searchable immutable audit log viewer |
| `GET /api/v1/health`, `GET /api/v1/health/ready` | Public (minimal response) | Liveness + readiness (verifies PostgreSQL + Redis + Firebase Admin SDK initialized) |

---

## 5. Firebase Delivery Engine, Batching & Failure Classification

1. **Fan-Out & Batching (`campaign-fanout` → `fcm-delivery-batch`):**
   - Cursor-paginates eligible `device_installations` in chunks of **`500`** (strict FCM multicast limit — NEVER loads all rows into RAM!).
   - Before each batch, re-checks `notification_campaigns.status !== 'CANCELLED'`.
   - Inserts `notification_deliveries` rows with deterministic `delivery_key` (`ON CONFLICT DO NOTHING` prevents duplicate sends on worker crash/restart).
   - Calls `admin.messaging().sendEachForMulticast(multicastMessage)` with Android priority (`high`/`normal`), `notification` + `data` payload (`campaign_id`, `game_id`, `deep_link`, `payload_version: "1"`, custom key-values validated to string-only FCM rules), `android.notification.channelId` (`game.default_channel_id`), and `imageUrl` (optional HTTPS-validated URL).
   - Maps **every single `BatchResponse.responses[i]`** back to its exact `installation_id` and records `fcm_message_id` or exact FCM error code.
2. **Topic Messaging:**
   - Strictly namespaced as `ess_game_<game_slug>_<topic_key>` (e.g., `ess_game_block_grid_zen_announcements`).
   - Calls `admin.messaging().send({ topic, ... })` and stores a dedicated `delivery_channel = 'TOPIC'` record — clearly labeled in Analytics as **Topic Broadcast (individual recipient device IDs not enumerated by FCM)**.
3. **FCM Error Classification Matrix:**
   | Classification | FCM Error Codes | Automatic Action |
   | :--- | :--- | :--- |
   | **Permanent — Unregistered / Invalid Token** | `messaging/registration-token-not-registered`, `messaging/invalid-registration-token` | Mark delivery `FAILED_PERMANENT` (zero retries); **immediately mark `device_installations.token_status = 'UNREGISTERED'` / `'INVALID'`** so future campaigns automatically skip dead tokens |
   | **Permanent — Config / Payload Error** | `messaging/mismatched-credential`, `messaging/sender-id-mismatch`, `messaging/invalid-argument`, `messaging/payload-size-limit-exceeded`, `messaging/third-party-auth-error` | Mark delivery `FAILED_PERMANENT` (zero retries); surface actionable diagnostic alert on Campaign Detail & Admin Audit Log |
   | **Transient — Retryable** | `messaging/unavailable`, `messaging/internal-error`, `messaging/quota-exceeded`, `messaging/server-unavailable`, network `ETIMEDOUT`/`ECONNRESET` | Mark delivery `FAILED_TRANSIENT`; BullMQ retries with **exponential backoff + jitter** (`30s → 120s → 480s`, max `3` automatic attempts); after max attempts, remains eligible for explicit operator Safe Retry |

---

## 6. Transparent Notification Analytics Metric Definitions

Every KPI card and Analytics chart in the Admin Panel displays an info tooltip defining its exact real denominator:

| Metric | Exact Source | Exact Formula / Caveat |
| :--- | :--- | :--- |
| **Messages Submitted** | `COUNT(notification_deliveries WHERE status != 'CANCELLED')` | Exact installation messages queued & submitted to FCM |
| **FCM Accepted** | `COUNT(notification_deliveries WHERE status = 'FCM_ACCEPTED')` | Accepted by Firebase servers (`fcm_message_id` returned). **Explicitly labeled "Accepted by FCM" — NOT guaranteed device delivery** |
| **FCM Acceptance Rate** | `FCM Accepted / Messages Submitted` | `0%` when `Messages Submitted = 0` |
| **Send Failures (Perm / Trans)** | `COUNT(notification_deliveries WHERE status IN ('FAILED_PERMANENT', 'FAILED_TRANSIENT'))` | Split by error code in Diagnostics panel |
| **Confirmed Displayed** | `COUNT(DISTINCT installation_id)` in `notification_events` where `event_type = 'notification_displayed'` | Reported by Unity Android bridge when app process displays notification (best-effort telemetry; offline devices report when online) |
| **Confirmed Opened** | `COUNT(DISTINCT installation_id)` in `notification_events` where `event_type = 'notification_opened'` | Reported when player taps notification into Unity game |
| **Open Rate (vs. FCM Accepted)** | `Confirmed Opened / FCM Accepted` | Denominator explicitly stated (`Opened ÷ FCM Accepted`) so metrics are never inflated or fabricated |

---

## 7. 5-Layer Security Architecture (ESS Security Fortress Level 3–4)

1. **Layer 1 — Edge & Proxy Defense (Cloudflare + Nginx on Contabo VPS):**
   - TLS 1.3 enforced; HSTS; `server_tokens off`; `client_max_body_size 256k`; `proxy_set_header X-Forwarded-For $remote_addr` (destroys spoofed client `XFF` headers!); Nginx `limit_req_zone` on `/api/v1/auth/` (`5r/m`) and `/api/v1/` (`30r/s`).
2. **Layer 2 — Distributed Redis Rate Limiting (`rate-limiter-flexible`):**
   - `app.set('trust proxy', 1)` matching single Nginx hop.
   - Login: composite `IP + Email` (`5/15m` → progressive lockout `15m → 1h → 24h`) + `Email Global` (`20/1h`) + `IP Spray` (`50/15m`) — **Fail-Closed** with tight local `insuranceLimiter` if Redis blips.
   - Installation Register / Heartbeat / Events: `IP` + `installation_uuid` + `game_id` token bucket (`30/min` register, `60/min` events).
   - Admin Campaign Send: `10/min` per admin + distributed Redis lock per `campaignId` to prevent double-click race sends.
3. **Layer 3 — Zero-Trust Auth, Sessions & RBAC:**
   - Default-deny global `JwtAuthGuard` + `PermissionsGuard` (only `@Public()` on `/auth/login`, `/auth/refresh`, `/health`, and `@GameHmacAuth()` on Unity endpoints).
   - **Argon2id** password hashing (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`).
   - Short-lived `15m` JWT access token + `7d` rotating refresh token in `HttpOnly; Secure; SameSite=Lax` cookies + CSRF double-submit token validation on all state-mutating admin requests (`POST/PATCH/PUT/DELETE`).
   - **4 Roles (`SUPER_ADMIN`, `ADMIN`, `CAMPAIGN_MANAGER`, `VIEWER`)** enforced server-side on every endpoint + role-scoped UI visibility.
4. **Layer 4 — Payload, SSRF & Crypto Hardening:**
   - Helmet security headers + strict CSP + explicit CORS allowlist (`https://push.emperorsmartsolutions.com`).
   - Strict `imageUrl` & `deepLink` validation: `imageUrl` must be valid `https://` public URL (rejects `javascript:`, `data:`, `file:`, private RFC-1918/loopback/metadata IPs `127.0.0.1`, `169.254.169.254`, `10.0.0.0/8`); `deepLink` must match allowlisted game scheme (`<scheme>://...`) or approved `https://` route.
   - `game_sdk_keys.secret_ciphertext` encrypted at rest with **AES-256-GCM** using versioned `APP_ENCRYPTION_KEY` from environment secrets.
   - Redacted Pino JSON logs automatically stripping `password`, `fcmToken`, `authorization`, `cookie`, `private_key`, `signature`.
5. **Layer 5 — Container & Secret Hardening:**
   - Non-root Docker users, `cap_drop: [ALL]`, `no-new-privileges:true`, Postgres & Redis strictly on isolated internal Docker network (zero public `5432`/`6379` ports), Firebase service-account JSON mounted read-only (`:ro`, `chmod 400`).

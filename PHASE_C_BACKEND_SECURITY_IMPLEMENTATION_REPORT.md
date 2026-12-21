# Phase C — Backend, FID Delivery Engine, Attestation & Security Implementation Report

**Date:** 2026-12-18  
**Workspace:** `D:\push-admin\apps\api` & `D:\push-admin\apps\admin`  
**Database:** PostgreSQL 18 (`ess_push_center` — 19 tables preserved, 0 destructive changes)  
**Queue / Rate Limit Store:** Redis 8 (`127.0.0.1:6385`, `noeviction`, `appendonly=yes`)  
**Phase C Acceptance Status:** **PASSED (18/18 API Integration & Security Tests + 4/4 Shared Tests + Next.js Build + Live Health Verified)**

---

## 1. Verified Firebase Admin SDK Upgrade (`^13.2.0` → `14.7.0`)

Live verification against npm (`npm view firebase-admin version engines`) and installed TypeScript declarations (`node_modules/firebase-admin/lib/messaging/messaging-api.d.ts`, `lib/app/index.d.ts`, `lib/app-check/index.d.ts`):

- **Installed Version:** `firebase-admin@14.7.0`
- **Node.js Compatibility:** Requires `>=22`; verified running on local Node `v22.23.5`.
- **Breaking Modular Import Migration Handled:** `firebase-admin@14.x` removes the legacy `import * as admin from 'firebase-admin'` namespace. `FirebaseMessagingService` was cleanly migrated to official modular subpaths:
  - `firebase-admin/app` (`initializeApp`, `getApps`, `cert`, `SDK_VERSION`, `App`, `ServiceAccount`)
  - `firebase-admin/messaging` (`getMessaging`, `FidMulticastMessage`, `AndroidConfig`, `BatchResponse`)
  - `firebase-admin/app-check` (`getAppCheck`)
- **Verified FID Targeting Semantics:**
  - `FidMulticastMessage` (`{ fids: string[], notification, data, android }`) via `getMessaging(app).sendEachForMulticast(message)` strictly targets genuine Firebase Installation IDs (`FID`).
  - Legacy `MulticastMessage` (`{ tokens: string[], ... }`) strictly targets legacy FCM registration tokens (`FCM_TOKEN`).
  - `DeliveryService` splits every <= 500 batch cleanly by `identifierType` (`FID` → `sendFidMulticast`, `FCM_TOKEN` → `sendMulticast`) and records `DeliveryChannel.FID` vs `DeliveryChannel.TOKEN` separately. **FIDs and FCM tokens are never mixed or interchanged.**
- **Service Account Vault Verification:** Loaded exclusively from `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json`, with startup assertion confirming `serviceAccount.project_id === FIREBASE_PROJECT_ID` (`ess-multigame-notifications`). Zero secrets inside repository, database, Admin frontend, or Unity package.

---

## 2. Additive PostgreSQL / Prisma Migrations (Zero Data Loss)

Two strictly additive, reversible migrations were created and applied to `ess_push_center`:

1. **`20261218101232_phase_c_fid_attestation`:**
   - Added enums `RegistrationIdentifierType ('FID', 'FCM_TOKEN')` and `AttestationStatus ('UNVERIFIED', 'DEV_BYPASS', 'APP_CHECK_VERIFIED', 'PLAY_INTEGRITY_VERIFIED', 'HMAC_VERIFIED', 'FAILED')`.
   - Extended `DeliveryChannel` enum with `'FID'`.
   - Added columns to `device_installations`: `identifier_type`, `firebase_installation_id_ciphertext` (`VARCHAR(512)`), `firebase_installation_id_hash` (`VARCHAR(64)`), `fcm_token_ciphertext` (`VARCHAR(1024)`), `sdk_version`, `attestation_status`, `attestation_verified_at`, `installation_credential_hash`, `installation_credential_expires_at`, `disabled_at`, `revoked_at`.
   - Added 4 indexes on `(game_id, identifier_type, status, token_status, deleted_at)`, `(game_id, firebase_installation_id_hash)`, `(attestation_status)`, and `(installation_credential_hash)`.
2. **`20261218102100_phase_c_fid_delivery_check`:**
   - Updated PostgreSQL CHECK constraint `chk_deliveries_channel_target` on `notification_deliveries` so `delivery_channel IN ('TOKEN', 'FID')` enforces `topic_name IS NULL`, while `delivery_channel = 'TOPIC'` continues enforcing `topic_name LIKE 'ess_game_%'`.
   - **Rollback Strategy:** Reversible by reverting application deploy and dropping the newly added nullable columns/indexes if ever needed; zero existing rows or tables were dropped or altered destructively.

### Encryption at Rest for Registration Identifiers
- Every newly registered FID is encrypted via **AES-256-GCM** (`v1:<iv>:<tag>:<ciphertext>`) inside `firebase_installation_id_ciphertext`, and every newly registered FCM token inside `fcm_token_ciphertext`.
- Plaintext `fcm_token` stores `'[ENCRYPTED]'` (preserving legacy `NOT NULL` compatibility while ensuring zero raw FIDs or FCM tokens are stored in plaintext).
- SHA-256 hashes support duplicate detection and mid-flight rotation protection without revealing raw identifiers.

---

## 3. Zero-Static-Secret Attestation, Scoped Credentials & Versioned Registration API

### Unified Multi-Mode Authentication (`GameHmacGuard` / `DeviceClientAuthGuard`)
1. **Firebase App Check (`X-Firebase-AppCheck` — Production Primary):** Server calls `getAppCheck(app).verifyToken(token)` to verify Google's cryptographic signature and extracts authoritative `app_id`. Backend looks up `FirebaseAndroidApp → GameFirebaseApp → Game`, validates exact match with submitted `packageName`, `firebaseAppId`, and `firebaseProjectId`, enforces optional Redis single-use `X-ESS-Nonce` replay guard, and records `APP_CHECK_VERIFIED`.
2. **Short-Lived Scoped Installation Credential (`Authorization: Bearer ess_inst_...`):** Issued on verified `/register` (default TTL 24h, configurable via `INSTALLATION_CREDENTIAL_TTL_SEC`), stored only as SHA-256 hash (`installation_credential_hash`), strictly bound to `(gameId, installationUuid)`, rotated on `/refresh`, and wiped on `/unregister` / `/revoke` / Admin revoke.
3. **Signed Per-Game HMAC (`X-ESS-Game-Key`, `X-ESS-Timestamp`, `X-ESS-Nonce`, `X-ESS-Signature`):** Preserved intact with ±300s clock skew check, constant-time compare, and 600s Redis single-use nonce guard (`HMAC_VERIFIED`).
4. **Isolated Development-Only Attestation (`X-ESS-Dev-Attestation`):** Opt-in via `ALLOW_DEV_UNATTESTED_REGISTRATION=true` + 24+ char `DEV_ATTESTATION_TOKEN`; **hard-crashes on startup if `NODE_ENV=production`** so it can never silently become a production bypass (`DEV_BYPASS`). Client-supplied booleans such as `isVerified: true` are completely ignored.

### Versioned Device Endpoints (`/api/v1/installations/*` & `/api/v1/events/ingest`)
- `POST /api/v1/installations/register` — Supports both Unity UPM (`packageName`, `firebaseAppId`, `firebaseProjectId`, `installationId`, `registrationType`, `notificationPermission`, `sdkVersion`) and legacy payload shapes; rejects FID/token format confusion (`INVALID_FID_FORMAT`, `IDENTIFIER_TYPE_MISMATCH`).
- `POST /api/v1/installations/refresh` (+ legacy `PATCH /api/v1/installations/token`) — Rotates encrypted FID/token + rotates scoped credential + marks duplicate same-game identifier hashes `STALE`.
- `POST /api/v1/installations/heartbeat` — Updates permission state, app/SDK version, timezone, and activity timestamps.
- `GET /api/v1/installations/status` — Returns authenticated installation's masked status without exposing raw identifiers.
- `POST /api/v1/installations/unregister` (+ legacy `POST /api/v1/installations/revoke`) — Marks `REVOKED` + `UNREGISTERED`, records `revoked_at`, and wipes scoped credential hash.
- `POST /api/v1/events/ingest` — Accepts `packageName`, validates against authenticated game & bound installation scope, and deduplicates telemetry honestly (`notification_received`, `notification_displayed`, `notification_opened`, `notification_action_clicked`).

---

## 4. Admin Panel Alignment (`apps/admin`)

- Updated `apps/admin/src/lib/types.ts` and `apps/admin/src/app/(app)/devices/page.tsx` to display real `FID` / `FCM` registration type pills, masked identifiers, SDK versions, and human-friendly verification badges (`App Verified`, `Play Verified`, `Signed Key`, `Dev Test`, `Unverified`) directly from live `/api/v1/installations` responses.
- Fixed `GET /api/v1/installations/:id` to return top-level `recentDeliveries` matching the Devices slide-over inspection drawer.

---

## 5. Observed Verification & Security Test Results

| Check / Suite | Exact Command | Observed Result |
| :--- | :--- | :--- |
| **Prisma Additive Migrations** | `pnpm prisma migrate deploy` | **PASS (3/3 migrations applied, 0 resets, 0 data loss)** |
| **API TypeScript Strict Check & Build** | `pnpm --filter @ess-push/api typecheck` & `build` | **PASS (0 errors)** |
| **Shared Validator Tests** | `pnpm --filter @ess-push/shared test` | **PASS (4/4 passed)** |
| **Suite 01: Auth, CSRF, Refresh Reuse, RBAC, Brute Force & XFF** | `pnpm --filter @ess-push/api test` (`test/01-*.test.ts`) | **PASS (5/5 passed)** |
| **Suite 02: Games, Firebase Mapping, HMAC & Token Masking** | `pnpm --filter @ess-push/api test` (`test/02-*.test.ts`) | **PASS (3/3 passed)** |
| **Suite 03: Targeting Isolation, Retries, Schedules & Analytics** | `pnpm --filter @ess-push/api test` (`test/03-*.test.ts`) | **PASS (5/5 passed)** |
| **Suite 04: Phase C FID, App Check, Scoped Creds & Dual Delivery** | `pnpm --filter @ess-push/api test` (`test/04-*.test.ts`) | **PASS (5/5 passed)** |
| **Admin Panel Typecheck & Production Build** | `pnpm --filter @ess-push/admin typecheck` & `build` | **PASS (Next.js 16.5.3 Turbopack compiled cleanly, 15 routes)** |
| **Total Automated Backend/Shared Tests** | Combined Vitest + Node test runner | **22/22 PASSED, 0 FAILED** |

### Defect Caught & Resolved During Phase C Testing
- **PostgreSQL `chk_deliveries_channel_target` CHECK Constraint Rejection on `'FID'`:** First Phase C dual-channel delivery test immediately caught that Phase 2's raw SQL CHECK constraint only whitelisted `('TOKEN', 'TOPIC')`, and that `DeliveryService`'s `catch` handler previously called `recomputeCampaignTotalsAndStatus` which marked 0-submitted crashed campaigns `COMPLETED`. Added migration `20261218102100_phase_c_fid_delivery_check` allowing `IN ('TOKEN', 'FID')` and hardened the `catch` handler to transition crashed campaigns to `FAILED`. Re-run passed `18/18`.

---

## 6. Environment Variable Names Added (Zero Secret Values Logged)

- `ALLOW_DEV_UNATTESTED_REGISTRATION` *(Optional, defaults to `false`; forbidden in `production`)*
- `DEV_ATTESTATION_TOKEN` *(Optional, required `>=24 chars` only when `ALLOW_DEV_UNATTESTED_REGISTRATION=true`)*
- `INSTALLATION_CREDENTIAL_TTL_SEC` *(Optional, defaults to `86400`)*

---

## 7. Operational Safety Verification
- `FCM_DRY_RUN=true` remains active locally; **0 real push notifications sent**.
- **0 production VPS deployments or restarts performed.**
- **Carrom Clash** (`targetingEnabled=false`), **SlinkByte** (`targetingEnabled=false`), **Squad Breach**, **Apex Trail**, **Playzo Bowling**, and **Sniper: Shadow Protocol** remain disabled for campaign targeting.

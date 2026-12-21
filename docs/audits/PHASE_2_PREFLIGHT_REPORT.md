# Phase 2 Read-Only Preflight Audit Report
## ESS Multi-Game Push Notification Center (`D:\push-admin`)

- **Audit Date:** `2026-12-18`
- **Audit Scope:** Strictly read-only inspection of Firebase IAM correction, existing workspace scaffolding (`38` files), secret hygiene, and local PostgreSQL 18 / Redis 8 environment readiness.
- **Authorization Boundary:** **STOPPED** — Zero new backend code written, zero dependencies installed, zero database migrations executed, zero real FCM sends.

---

## 1. Firebase IAM Discrepancy Resolution (Verified Live Post-Reload)

| Check | BEFORE Correction | Action Taken | AFTER Correction (Hard-Reload Verified) |
| :--- | :--- | :--- | :--- |
| **`emperorsmartsolutions@gmail.com`** | Active — **Owner** | Untouched | Active — **Owner** *(Sole Project Owner)* |
| **`karanmack5356@gmail.com`** | Pending — **Invited to Owner** | Revoked pending Owner invitation → added member strictly as **Viewer** | Active — **Viewer** *(Zero Owner/Editor privileges)* |
| **Pending Invitations** | `1` (Owner) | Cleared | **`0`** |
| **Registered Android Apps & Other Projects** | `17` approved (+ `SlinkByte` draft) | Untouched | Untouched (`carrom-clash-c3efc` preserved) |

---

## 2. Read-Only Inventory of Existing Workspace Scaffolding (`28` Non-Doc Files)

Before the Phase 1.5B stop condition was received, early monorepo and backend core scaffolding had already been created (`0` packages installed, `0` Prisma migrations generated/applied, `0` domain modules written):

| Area | Files Present | Preflight Inspection Status |
| :--- | :--- | :--- |
| **Monorepo Root (`5` files)** | `.gitignore`, `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` | Clean. `.gitignore` explicitly excludes `.env`, `*.jks`, `*.keystore`, `*firebase-adminsdk*.json`, `firebase-service-account.json`, `google-services*.json`, `secrets/`. |
| **Shared Package (`4` files)** | `packages/shared/{package.json,tsconfig.json,src/index.ts,src/validators.test.ts}` | Clean. Implements 4 roles / 20 permissions matrix, FCM token masking, `ess_game_<slug>_*` topic namespace validator, template variable & XSS validator, SSRF & deep-link allowlist validator + unit tests. |
| **API Config & Prisma (`6` files)** | `apps/api/{package.json,tsconfig.json,nest-cli.json,.env.example,prisma/schema.prisma,prisma/seed.ts}` | **2 Preflight Corrections Required at Start of Phase 2 (see Section 3).** |
| **API Core Guards & Infra (`13` files)** | `apps/api/src/config/env.ts`, `src/common/{common.module,prisma/*,redis/*,crypto/*,logger/*,filters/*,rate-limit/*,decorators/*,guards/*}` | Clean. Default-deny `JwtAuthGuard` (+ CSRF double-submit), `PermissionsGuard`, cryptographic `GameHmacGuard` (timestamp ±300s + nonce replay + AES-256-GCM decrypted game secret + timing-safe HMAC), redacted Pino logger, standardized `AllExceptionsFilter`, distributed `RateLimitService`. |

---

## 3. Exact Preflight Findings to Fix First Upon Phase 2 Approval

| # | Severity | File | Observed Issue | Planned Fix (Step 1 of Approved Phase 2) |
| :-: | :---: | :--- | :--- | :--- |
| 1 | **HIGH** | `apps/api/prisma/seed.ts` | Five games currently have `targetingEnabled: true` in the early draft seed despite mandatory rules: **`carrom_clash`** (preserved/not migrated), **`playzo_bowling`** (Draft), **`apex_trail`** (Draft), **`squad_breach`** (Draft), and **`slinkbyte`** (Draft). | Set `targetingEnabled: false` for **`carrom_clash`** AND all Draft/Rejected games (`playzo_bowling`, `apex_trail`, `squad_breach`, `sniper_shadow_protocol`, `slinkbyte`). |
| 2 | **HIGH** | `apps/api/.env.example` | Sets `FCM_DRY_RUN=false` as example default. | Change default to **`FCM_DRY_RUN=true`** so local dev & automated backend tests can NEVER dispatch real FCM messages by accident even when `FIREBASE_SERVICE_ACCOUNT_PATH` points to the vault key. |
| 3 | **MEDIUM** | `apps/api/prisma/schema.prisma` | Standard `UNIQUE` constraints on soft-deletable `admin_users.email`, `games.slug`, `games.package_id`; PostgreSQL `CHECK` constraints not yet attached via migration SQL. | Include PostgreSQL partial unique indexes (`WHERE deleted_at IS NULL`) and `CHECK` constraints (`failed_login_count >= 0`, `topic_name LIKE 'ess_game_%'`, non-negative campaign/delivery counters) inside the initial additive SQL migration. |
| 4 | **MEDIUM** | Local Dev Infrastructure | **PostgreSQL 18** (`127.0.0.1:5432`) is `Running`, but **Redis (`6379`/`6380`) is NOT running** and **Docker Desktop (`com.docker.service`) is `Stopped`**. Git is not initialized yet (`D:\push-admin\.git` absent). | During Phase 2, create an isolated local DB (`ess_push_center`) in PostgreSQL 18 via additive Prisma migrations (zero impact on other DBs) and start a local `noeviction` Redis 8 container (or WSL2 Redis on `127.0.0.1:6380`) for live BullMQ + rate-limit integration tests. |

---

## 4. Secret Hygiene & Environment Readiness Check

- **Secret Scan Across All 38 Files in `D:\push-admin`:** **`0` leaked secrets** (`0` private keys, `0` `AIzaSy` keys, `0` service-account JSONs).
- **Vault Service Account Path:** Verified present **outside Git** at `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json`.
- **Workstation Runtime:** Node `v22.23.5`, pnpm `12.11.2`, PostgreSQL 18 (`Running`, port `5432`), ports `4400` (API) & `3400` (Admin) both free.

---

## 5. Locked Scope If You Approve Phase 2

Approving **Phase 2** authorizes **ONLY**:
1. Fixing the 4 preflight items above (`seed.ts` `targetingEnabled = false` defaults, `FCM_DRY_RUN=true` default, partial unique + `CHECK` constraints in additive migration, local DB + `noeviction` Redis test setup).
2. Completing the **NestJS Modular Monolith Backend (`apps/api`)**: Auth + Argon2id + Refresh Rotation + CSRF + RBAC, Game Registry, Firebase Registry, HMAC-Protected Installations & Token Rotation, Strict Game-Scoped Targeting Engine, Campaigns + Templates + Persistent PostgreSQL/BullMQ Schedules, FCM Delivery Worker (`FCM_DRY_RUN=true` / mockable transport during dev — **zero real pushes**), Deduplicated Event Telemetry, Honest Analytics, Audit Logs, Health endpoints.
3. Executing and reporting the complete **Automated Backend & Red-Team Security Test Suite** against live local PostgreSQL 18 + Redis.

**Strictly EXCLUDED from Phase 2 approval (remain paused for separate future approvals):**
- Phase 3 (Next.js Admin Panel)
- Phase 4/5/6 (Unity SDK & any Unity game modifications)
- Phase 7 (Contabo VPS production deployment or restarting any existing VPS/AWS service)
- Any real FCM notification campaigns

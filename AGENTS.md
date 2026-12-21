# AGENTS.md — ESS Multi-Game Push Notification Center (`D:\push-admin`)

> **Repository Role:** Centralized, independent Firebase Push Notification Management Platform serving **18+ Google Play Unity Android Games** (plus upcoming titles like Ludo Vibe) through **ONE Firebase Project** (`ESS-MULTIGAME-NOTIFICATIONS`), **ONE NestJS Modular Monolith Backend**, **ONE PostgreSQL 18 Database**, **ONE BullMQ-Safe Redis 8 (`noeviction`) Instance**, and **ONE Next.js App Router Admin Panel**.

---

## 1. Non-Negotiable Architecture & Phase Boundaries

1. **Read Memory Map First:** Before editing code or schema, read [docs/00-MEMORY-MAP.md](docs/00-MEMORY-MAP.md) and [docs/04-DECISIONS-AND-FIX-LOG.md](docs/04-DECISIONS-AND-FIX-LOG.md). Update `docs/00-MEMORY-MAP.md` in the **same turn** whenever routes, DB tables, queues, env vars, or SDK contracts change.
2. **One Firebase Project, Isolated Per-Game Audiences:** All games register as distinct Android apps inside **ONE Firebase project** (`ESS-MULTIGAME-NOTIFICATIONS`, owned by `emperorsmartsolutions@gmail.com` with `karanmack5356@gmail.com` as Owner). Never mix FCM tokens across games; never query tokens by an unverified package-name string.
3. **Zero Firebase Admin Secrets in APKs or Database Plaintext:** Firebase Admin SDK service-account credentials live strictly on the backend (mounted read-only secret file / vault path, never committed to Git, never stored plaintext in PostgreSQL, never inside any Unity repo).
4. **Honest Telemetry Law (Zero Fabricated Metrics):** Never equate FCM API acceptance (`ACCEPTED_BY_FCM`) with device delivery or display. Distinguish strictly across `CREATED → SUBMITTED → FCM_ACCEPTED → DELIVERED (telemetry) → DISPLAYED (telemetry) → OPENED (telemetry)`.
5. **Unity Non-Destructive Integration Law:**
   - Never alter game gameplay, UI layout, existing AdMob `APPLICATION_ID`/unit IDs, release keystores, or Android `applicationId`s.
   - Always back up existing `google-services.json` (especially `Carrom Clash` `carrom-clash-c3efc`) before replacing.
   - Integrate **1 Pilot Game first** (`Block Grid Zen` — `com.emperorsmartsolutions.block_grid_zen_offline`), verify on physical Android devices, then roll out individually.
6. **Zero BullMQ Eviction Risk:** BullMQ Redis MUST run with `--maxmemory-policy noeviction --appendonly yes`. Never attach BullMQ to an `allkeys-lru` cache instance.
7. **2-Failure Anti-Loophole Circuit Breaker:** If any bug, Gradle build issue, or test fails twice, stop patching blindly; inspect the single source of truth, write a failing regression test, fix the root cause once, and log in `docs/04-DECISIONS-AND-FIX-LOG.md`.
8. **Zero Technical Jargon in Admin UI Copy:** Keep all user-facing Admin Panel text crisp, human, and outcome-oriented (no `RBAC`, `JWT`, `HttpOnly`, `Prisma`, `PostgreSQL`, `Redis`, `AES-256`, `API`, or `v1.x Enterprise` jargon in UI labels/banners).

---

## 2. Locked Technology Stack

| Layer | Technology | Version / Policy |
| :--- | :--- | :--- |
| **Monorepo** | pnpm workspaces (`apps/api`, `apps/admin`, `packages/shared`, `packages/unity-sdk`) | Node `22 LTS` (matches local `v22.23.5`) · pnpm `12.x` |
| **Backend API & Worker** | NestJS (TypeScript strict) + Prisma ORM + BullMQ + `firebase-admin` + `rate-limiter-flexible` | Modular monolith (API + BullMQ Worker cleanly toggleable via env/entrypoint) |
| **Database** | PostgreSQL `18` (`postgres:18-alpine` in Docker; volume mounted at `/var/lib/postgresql`) | Normalized 3NF/BCNF, UUID PKs, UTC `TIMESTAMPTZ`, additive migrations only |
| **Queue & Rate-Limit Store** | Redis `8` (`redis:8-alpine`, `--maxmemory-policy noeviction --appendonly yes`) | Persistent scheduling truth stays in PostgreSQL; Redis executes BullMQ delayed jobs & distributed rate limits |
| **Admin Frontend** | Next.js App Router + TypeScript + Tailwind CSS | Dark navy sidebar + clean light workspace; 9 core pages + `/privacy` & `/terms`; server-protected cookies |
| **Unity SDK** | `ESS.MultiGameNotifications` (UPM package) | Native Android Gradle `com.google.gms.google-services:4.6.0` + `firebase-bom:35.3.0` + `firebase-messaging` + Java Bridge (Unity `6000.3.29f1` / `6000.6.11f1` + AGP `9.1.1` + 16KB page-size safe) |
| **Production Host (Phase 7)** | Contabo Ubuntu VPS (`vps-contabo-main`, `95.111.242.173`) + Hostinger DNS (`emperorsmartsolutions.com`) | Dedicated Docker Compose stack, `127.0.0.1` bindings behind TLS reverse proxy + Cloudflare/WAF + Dozzle/Uptime Kuma/Grafana |

---

## 3. Standard Commands (Populated in Phase 2/3)

- `pnpm install` — Install workspace dependencies
- `pnpm --filter @ess-push/api prisma migrate dev` — Run additive local Prisma migration
- `pnpm --filter @ess-push/api test` — Run NestJS unit, integration, targeting, idempotency, and security tests
- `pnpm --filter @ess-push/admin build` — Verify Next.js production build & TypeScript strict checks
- `pnpm typecheck && pnpm lint && pnpm test` — Full workspace quality gate

# 01 — Locked Scope, SOP & Firebase Registration Plan (`docs/01-SCOPE-AND-SOP.md`)

---

## 1. Project Objective & Locked Decisions

Build **ESS Multi-Game Push Notification Center** — a centralized, production-ready Firebase Cloud Messaging management platform enabling studio operators to manage, target, schedule, deliver, and analyze push notifications across **all 18 Google Play Console Android games** (plus **Ludo Vibe** once its package ID is assigned, and any future games added via Admin UI without code changes).

### Approved Phase 0 → Phase 1 Decisions
1. **Sequence:** Complete **Phase 1 — System Blueprint** review first → execute **Browser Firebase Console creation & app registration** after approval → implement **Phase 2 (Backend)**, **Phase 3 (Admin Panel)**, **Phase 4 (Unity SDK + Pilot)**, **Phase 5 (Physical 3-Device QA)**, **Phase 6 (Remaining Games)**, **Phase 7 (Contabo VPS Production Deploy)**, **Phase 8 (Final Production QA)**.
2. **Firebase Account Ownership:** Single unified Firebase project **`ESS-MULTIGAME-NOTIFICATIONS`** owned under **`emperorsmartsolutions@gmail.com`**, with **`karanmack5356@gmail.com`** added as Project Owner.
3. **Game Roster Scope:** Register **all 18 active/draft Google Play Console Android games** inside `ESS-MULTIGAME-NOTIFICATIONS` and seed them into PostgreSQL, plus **Ludo Vibe** as soon as its final Play Store package ID is confirmed. Begin Unity SDK integration with local repositories starting with **`Block Grid Zen`** as Pilot.
4. **Carrom Clash Consolidation:** Preserve existing backup (`C:\Users\SYSTEM3\.ess-vault\carrom_google-services.json`, project `carrom-clash-c3efc`), then migrate `Carrom Clash` (`com.emperorsmartsolutions.carromclash`) into `ESS-MULTIGAME-NOTIFICATIONS` while keeping `firebase-analytics` active inside the unified project.
5. **Unity FCM Approach:** **Option A (Approved)** — Native Android Gradle `com.google.gms.google-services:4.6.0` + `firebase-bom:35.3.0` + `firebase-messaging` + Java Bridge inside reusable UPM package `ESS.MultiGameNotifications` (100% AGP `9.1.1` / Gradle `9.3.1` / 16KB page-size safe, zero EDM4U clashes).
6. **Pilot Game & Deployment Target:** **Pilot:** `Block Grid Zen` (`com.emperorsmartsolutions.block_grid_zen_offline`, Unity `6000.3.29f1`) · **Production Host:** **Contabo Ubuntu VPS (`95.111.242.173`)** with dedicated `noeviction` BullMQ Redis 8 + PostgreSQL 18.

---

## 2. Explicit Non-Goals (Scope Guardrails)

- **No 10+ separate Firebase projects:** Strictly ONE Firebase project for all Android games.
- **No modifications to existing game gameplay, UI, AdMob units, or release keystores.**
- **No fake/mock dashboard analytics, simulated delivery counts, or fabricated QA sign-offs.**
- **No non-game Play Console apps** (`Mandap Builder`, `Rudra PG`, `PulseDM`, `Penta pure`, etc.) in Wave-1 Unity rollout (though the architecture allows onboarding any Android app later via `POST /api/v1/games`).
- **No microservices sprawl:** Single modular monolithic NestJS codebase (HTTP API + BullMQ worker runnable in one container or split horizontally from the same image).
- **No iOS APNs native bridge in Wave-1** (schema includes `platform` enum `ANDROID | IOS` for future readiness; Wave-1 Unity integration targets Android Unity games).

---

## 3. Master Firebase Registration Plan (`ESS-MULTIGAME-NOTIFICATIONS`)

### 3.1 Firebase Project Specification
- **Display Name:** `ESS-MULTIGAME-NOTIFICATIONS`
- **Target Project ID:** `ess-multigame-notifications` *(or Firebase auto-suffixed variant if globally taken)*
- **Primary Owner Google Account:** `emperorsmartsolutions@gmail.com`
- **Co-Owner Google Account:** `karanmack5356@gmail.com` *(added immediately via Firebase IAM → Users & Permissions → Owner)*
- **Google Analytics:** Enabled (creates unified Studio GA4 property so Carrom Clash & future games retain Firebase Analytics alongside FCM).
- **Firebase Admin SDK Service Account:**
  - Dedicated IAM service account (e.g., `ess-push-backend@<project-id>.iam.gserviceaccount.com`) restricted to **Firebase Cloud Messaging API Admin** (`roles/firebase.sdkAdminServiceAgent` or minimal `roles/cloudmessaging.admin` + `firebase.projects.get`).
  - JSON private key downloaded directly to local vault (`C:\Users\SYSTEM3\.ess-vault\ess_multigame_fcm_service_account.json`, `chmod 600` on VPS `/opt/ess-push/secrets/firebase-sa.json`) — **NEVER committed to Git, NEVER stored in DB plaintext, NEVER bundled into APKs**.

### 3.2 Complete Android App Registration Matrix (18 Play Console Games + 2 Local Unsubmitted Games)

> **CRITICAL PACKAGE-ID INTEGRITY RULE:** Every package ID below is verified verbatim from Google Play Console (`Emperor Smart Solutions`, Account `5145311255474142610`) or local Unity `ProjectSettings.asset`. **DO NOT "auto-correct" quirks** like `tictalctoe`, `snack`, or singular `emperorsmartsolution`!

| Wave | # | Game Slug | Display Name | Exact Android Package ID | Play Status | Local Repo Status | Unity Integration Order |
| :--- | :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| **Wave 1 (Local Repos)** | 1 | `block_grid_zen` | Block Grid Zen | `com.emperorsmartsolutions.block_grid_zen_offline` | Production | `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline` (`6000.3.29f1`) | **#1 PILOT (Phase 4/5)** |
| **Wave 1 (Local Repos)** | 2 | `inkclash` | InkClash: Nonogram Duel | `com.emperorsmartsolutions.nonogramduelstudio` | Production | `D:\projects\admob100\unity\games\game_001_nonogram_duel_studio` (`6000.3.29f1`) | **#2 Pilot Trio (Phase 5)** |
| **Wave 1 (Local Repos)** | 3 | `snack_and_ladder` | The Snack & Ladder Multiplayer | `com.emperorsmartsolutions.snackandladdermultiplayer` | Production | `D:\Snakes and ladders\The Snack & Ladder` (`6000.3.29f1`) | **#3 Pilot Trio (Phase 5)** |
| **Wave 1 (Local Repos)** | 4 | `slinkbyte` | SlinkByte | `com.emperorsmartsolutions.slinkbyte` | Draft | `D:\projects\snakes\Snakes` (`6000.3.29f1`) | Phase 6 (#4) |
| **Wave 1 (Local Repos)** | 5 | `flipora` | FLIPORA – Classic Card Game | `com.aviralshukla.flipora` | Production | `D:\projects\admob100\Flipora` (`6000.3.29f1`) | Phase 6 (#5 — align local `ProjectSettings.asset` to `com.aviralshukla.flipora`, preserve R8 ProGuard) |
| **Wave 1 (Local Repos)** | 6 | `carrom_clash` | Carrom Clash | `com.emperorsmartsolutions.carromclash` | Production | `D:\projects\admob100\unity\games\game_021_carrom_clash` (`6000.3.29f1`) | Phase 6 (#6 — backup `carrom-clash-c3efc`, preserve `firebase-analytics` + `carromclash://oauth` + AdMob) |
| **Wave 2 (Play Console — Repo Clone Needed)** | 7 | `playzo_bowling` | Playzo Bowling | `com.emperorsmartsolutions.playzobowling` | Draft *(In review)* | Missing (`D:\Playzo\My project` removed) | Register in Firebase & Admin DB now; integrate Unity when repo cloned |
| **Wave 2 (Play Console)** | 8 | `obsidrop` | Obsidrop: Tower Smash 3D | `com.obsidrop.game` | Production | Not on `D:\` | Register in Firebase & Admin DB now; integrate Unity when repo available |
| **Wave 2 (Play Console)** | 9 | `tic_tac_toe` | Tic Tac Toe | `com.emperorsmartsolutions.com.tictalctoe` | Production | Not on `D:\` | Register in Firebase & Admin DB now *(exact typo preserved)* |
| **Wave 2 (Play Console)** | 10 | `chess_arena` | Chess Arena | `com.emperorsmartsolutions.com` | Production | Not on `D:\` | Register in Firebase & Admin DB now |
| **Wave 2 (Play Console)** | 11 | `smack_sprint` | Smack Sprint | `com.smacksprint.runner` | Production | Not on `D:\` | Register in Firebase & Admin DB now |
| **Wave 2 (Play Console)** | 12 | `twist_and_timber` | Twist & Timber | `com.emperorsmartsolution.com` | Production | Not on `D:\` | Register in Firebase & Admin DB now *(singular `solution` preserved)* |
| **Wave 2 (Play Console)** | 13 | `fruit_slash` | Fruit Slash | `com.emperorsmartsolutions.fruitslash` | Production *(In review)* | Not on `D:\` | Register in Firebase & Admin DB now |
| **Wave 2 (Play Console)** | 14 | `neon_ball_runner` | Neon Ball Runner 3D | `com.emperorsmartsolutions.neonballrunner` | Production | Not on `D:\` | Register in Firebase & Admin DB now |
| **Wave 2 (Play Console)** | 15 | `brick_glide` | Brick Glide | `com.brickrush.game` | Production | Not on `D:\` *(distinct from `D:\bricks`)* | Register in Firebase & Admin DB now |
| **Wave 2 (Play Console)** | 16 | `apex_trail` | Apex Trail | `com.emperorsmartsolutions.apextrail` | Draft *(In review)* | Not on `D:\` | Register in Firebase & Admin DB now |
| **Wave 2 (Play Console)** | 17 | `squad_breach` | Squad Breach: Bridge War 3D | `com.emperorsmartsolutions.squadbreach` | Draft *(In review)* | Not on `D:\` | Register in Firebase & Admin DB now |
| **Wave 2 (Play Console)** | 18 | `sniper_shadow_protocol` | Sniper: Shadow Protocol | `com.emperorsmartsolutions.shadowprotocol` | Draft *(Rejected)* | Not on `D:\` | Register in Firebase & Admin DB now (targeting disabled by default until approved) |
| **Wave 3 (Local — Pending Play Listing)** | 19 | `ludo_vibe` | Ludo Vibe | **PENDING CONFIRMATION** *(currently unset in `D:\LudoVibe`)* | Not submitted | `D:\LudoVibe` (`6000.6.11f1` — needs `AndroidPlayer` install) | Register in Firebase immediately once final package ID is confirmed |
| **Wave 3 (Local — Optional)** | 20 | `amazing_bricks` | AMAZING BRICKS | `com.amazingbricks.game` | Not submitted | `D:\bricks` (`6000.3.29f1`) | Register if shipping separately from `Brick Glide` (`com.brickrush.game`) |

### 3.3 `google-services.json` Handling & Backup SOP
- Because all 18+ Android apps live in **ONE** Firebase project, Firebase Console's `google-services.json` contains a `client[]` array. When downloaded per app (or containing all apps), **each game MUST receive a cleanly scoped `google-services.json` validated to contain its exact `package_name`**, stored at `Assets/Plugins/Android/google-services.json` (gitignored where vault-backed, with backup copies in `C:\Users\SYSTEM3\.ess-vault\push-firebase\<game_slug>_google-services.json`).
- **Pre-Swap Backup Mandate:** Before touching any existing `google-services.json` (such as `Carrom Clash`), copy the existing file with timestamp into `C:\Users\SYSTEM3\.ess-vault\backups\firebase\<game_slug>_<YYYYMMDD_HHMMSS>_google-services.json`.

---

## 4. Phase Execution Gates & Final Acceptance Criteria

| Phase | Deliverable | Gate Requirement Before Next Phase |
| :--- | :--- | :--- |
| **Phase 0** | `PROJECT_DISCOVERY_REPORT.md` | **DONE** — Read-only local + live Play/Firebase Console discovery complete |
| **Phase 1** | `AGENTS.md` + `docs/00`–`05` System Blueprint | **CURRENT** — User reviews & approves Blueprint before Browser Firebase creation or coding |
| **Phase 1.5 (Browser)** | Create `ESS-MULTIGAME-NOTIFICATIONS` in Firebase Console + register all 18 Play Console Android apps + download scoped `google-services.json` files & Service Account JSON to local vault | Zero leaked secrets; all 18 Firebase App IDs verified in vault inventory |
| **Phase 2** | NestJS Modular Monolith API + Prisma 18-table schema + BullMQ Workers + Automated Tests | `tsc --noEmit`, unit/integration/targeting/idempotency/Red-Team security tests PASS against live local Postgres 18 + Redis 8 |
| **Phase 3** | Next.js App Router Admin Panel (9 core modules + `/privacy` + `/terms`) | Zero mock/hardcoded data, 100% wired to live NestJS API, live Chrome DevTools desktop (`1440px`) + mobile (`375px`) visual QA PASS |
| **Phase 4** | Reusable Unity UPM Package `ESS.MultiGameNotifications` + Pilot Integration in `Block Grid Zen` | Clean IL2CPP Android APK/AAB build, zero AdMob/manifest regressions, token registration verified |
| **Phase 5** | Pilot & 3-Game Physical Android QA (`Block Grid Zen`, `InkClash`, `The Snack & Ladder` across 3 physical devices) | All 14 physical QA test cases executed with real device evidence (cross-game isolation, foreground/background/terminated, denied permission, retry, schedule, invalid token) |
| **Phase 6** | Individual Integration of remaining local Unity games (`SlinkByte`, `Flipora`, `Carrom Clash`, `Ludo Vibe`, `AMAZING BRICKS`) + Wave-2 onboarding guide | Each game verified individually with zero gameplay/AdMob/signing regressions |
| **Phase 7** | Production Deployment to Contabo VPS (`push.emperorsmartsolutions.com` + `push-api.emperorsmartsolutions.com`) | TLS verified, `noeviction` Redis, automated Postgres backup + restore drill, Uptime Kuma/Grafana monitoring, Cloudflare/Nginx rate limits |
| **Phase 8** | Final End-to-End Production QA & 7 Required Compliance Reports | All 12 ESS Release Quality Gates green; zero unresolved Critical/High issues |

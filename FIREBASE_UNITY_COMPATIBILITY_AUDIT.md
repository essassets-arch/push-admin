# FIREBASE_UNITY_COMPATIBILITY_AUDIT.md
## Phase A — Read-Only Compatibility Audit (`com.ess.multigame-notifications`)

- **Audit Date:** `2026-12-18`
- **Phase Executed:** **Phase A ONLY (100% Strictly Read-Only)**
- **Companion Reference:** [FIREBASE_MASTER_CREDENTIALS_AND_17_GAMES_REGISTRY.md](FIREBASE_MASTER_CREDENTIALS_AND_17_GAMES_REGISTRY.md)
- **Preservation Verification:** **`0` Unity project files modified**, **`0` backend/Prisma/Admin files modified**, **`0` Firebase/IAM/credential changes**, **`0` notifications sent**, **`Carrom Clash` untouched on `carrom-clash-c3efc`**.
- **Stop Condition:** Execution stops at the end of Phase A awaiting explicit approval before Phase B, C, D, or E.

---

## 1. Existing Infrastructure Findings

Inspected directly against `D:\push-admin`, live local services, PostgreSQL 18, Redis 8, and `C:\Users\SYSTEM3\.ess-vault\push-firebase\`:

| Layer | Audited Path / Endpoint | Current Verified State | Compatibility Gap for Phases B–D |
| :--- | :--- | :--- | :--- |
| **NestJS Backend (`apps/api`)** | `D:\push-admin\apps\api` (`http://127.0.0.1:4400/api/v1`) | **RUNNING (`HTTP 200 /health/ready`)** · Node `v22.23.5` · NestJS `11.x` · 13/13 integration & security tests passing · `FCM_DRY_RUN=true` · Routes active under `/api/v1/installations/*` (HMAC-SHA256 `GameHmacGuard`), `/api/v1/campaigns/*`, `/api/v1/schedules/*`, `/api/v1/games/*`, `/api/v1/events/ingest`, `/api/v1/analytics/*`. | 1. Installed `firebase-admin` is **`13.10.0`** (supports legacy `tokens` only — **NO `fid`/`fids` support**; upgrade to **`^14.7.0`** needed for native FID targeting).<br>2. Existing route is `POST /api/v1/installations/register` (not `/api/v1/notifications/installations/register` — keep unified or alias cleanly in Phase C).<br>3. Currently uses static per-game HMAC secrets (`game_sdk_keys`); must add **Play Integrity / Firebase App Check** attestation in Phase C so **no permanent secret ships in release APKs**. |
| **PostgreSQL 18 + Prisma (`apps/api/prisma`)** | `ess_push_center` (Prisma `6.19.3`) | **RUNNING (`database: "ok"`)** · 19 normalized 3NF/BCNF tables (`games`, `firebase_projects`, `firebase_android_apps`, `game_firebase_apps`, `game_sdk_keys`, `device_installations`, `notification_campaigns`, `notification_targets`, `scheduled_notifications`, `notification_deliveries`, `notification_events`, `notification_templates`, `game_topic_subscriptions`, `admin_*`), 6 `CHECK` constraints, 4 partial indexes, 18 games seeded. | `device_installations` currently stores `fcm_token` / `fcm_token_hash` / `fcm_token_masked` without an explicit `registration_type` (`FID` \| `FCM_TOKEN`) or dedicated `firebase_installation_id` column. Additive migration needed in Phase C (zero data loss, zero duplicate tables). |
| **Redis 8 + BullMQ** | `ess-push-local-redis` (`127.0.0.1:6385`, `docker-compose.dev.yml`) | **RUNNING (`redis: "ok"`, `bullmq: "active"`)** · Redis `8.12.2` (`redis:8-alpine`), `maxmemory-policy = noeviction`, `appendonly = yes`, BullMQ `5.49.1` queues (`campaign-scheduler`, `campaign-fanout`) + 60s PostgreSQL reconciler. | **Ready as-is.** |
| **Next.js Admin Panel (`apps/admin`)** | `D:\push-admin\apps\admin` (`http://127.0.0.1:3400`) | **RUNNING (`HTTP 200 /login`)** · Next.js `16.5.3` App Router + Tailwind 4 · All 9 operational pages (`/overview`, `/games`, `/games/[id]`, `/send`, `/devices`, `/campaigns`, `/campaigns/[id]`, `/scheduled`, `/templates`, `/analytics`, `/admins`) + `/privacy` & `/terms`, live Chrome desktop/mobile QA passed (only 2 tiny polish items noted: missing `favicon.ico` + `whitespace-nowrap` on cookie modal badge). | Add `registrationType` badge (`FID` / `FCM Token`) to `/devices` once Phase C additive columns land. |
| **Unity Package Directory (`D:\push-admin\packages\`)** | `D:\push-admin\packages\` | Contains **only `shared/`** (`@ess-push/shared`). **`com.ess.multigame-notifications` does not exist yet.** *(Windows NTFS note: `packages/` and `Packages/` resolve to the same folder on Windows; keep `com.ess.multigame-notifications` excluded from `pnpm-workspace.yaml` so pnpm does not treat the Unity UPM `package.json` as an npm workspace package.)* | Create in **Phase B**. |
| **Central Firebase Project & Service Account** | `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json` | **`ess-multigame-notifications`** (`403886749307`, Owner `emperorsmartsolutions@gmail.com`, `karanmack5356@gmail.com` = `Viewer`). Service account exists outside Git, valid JSON, RSA-2048 private key verified cryptographically (zero bytes printed), strict NTFS ACLs (`SYSTEM`, `Administrators`, `SYSTEM3` only), loaded cleanly by NestJS (`firebaseAdmin: "initialized"`). | Live Google OAuth mint & FCM HTTP v1 network send remain unverified until approved single-device QA in Phase D (`FCM_DRY_RUN=true`). |

---

## 2. All 17 Approved Firebase Configuration Verification Results

Every approved game's `google-services.json` in `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\google-services.json` was verified directly on disk (**17 / 17 PASS**):

- **Existence & JSON Validity:** `17 / 17` exist and parse cleanly.
- **Single-Client Isolation:** `17 / 17` contain strictly `1` Android client (`client.length === 1`).
- **Central Project Match:** `17 / 17` match `project_id = ess-multigame-notifications` and `project_number = 403886749307`.
- **Exact Package ID Match:** `17 / 17` match the approved registry verbatim (including `com.emperorsmartsolutions.com.tictalctoe`, `com.emperorsmartsolutions.com`, `com.emperorsmartsolution.com`, `com.aviralshukla.flipora`).
- **Backup & SHA-256 Match:** `17 / 17` match `C:\Users\SYSTEM3\.ess-vault\backups\firebase_17games_registered_20261218\` and `SHA256_CHECKSUMS.txt` bit-for-bit, and match PostgreSQL `firebase_android_apps` `17 / 17`.
- **Carrom Clash Preservation:** Live `D:\projects\admob100\unity\games\game_021_carrom_clash\Assets\Plugins\Android\google-services.json` remains untouched on `carrom-clash-c3efc` (`861368550885`, SHA-256 `6ED643AC...`, bit-for-bit identical to `carrom_google-services.json` vault backup).
- **Excluded Apps Verified Untouched:** `SlinkByte` (`com.emperorsmartsolutions.slinkbyte`, `targeting_enabled = false`, outside approved 17-game rollout), `Ludo Vibe` (unregistered), `AMAZING BRICKS` (`com.amazingbricks.game`, unregistered).

*(Full 17-row table of `mobilesdk_app_id`s and full 64-char SHA-256 hashes is maintained in [FIREBASE_MASTER_CREDENTIALS_AND_17_GAMES_REGISTRY.md](FIREBASE_MASTER_CREDENTIALS_AND_17_GAMES_REGISTRY.md).)*

---

## 3. Unity Compatibility Matrix (All 17 Approved Games)

### 3.1 Installed Unity Editors & Android Toolchains
- **Unity `6000.3.29f1`** (`D:\Unity\Editors\6000.3.29f1\Editor\Unity.exe`): **AndroidPlayer INSTALLED** · Bundled **Gradle `9.3.1`** · Bundled **AGP `9.1.1`** (`plugins {}` DSL + `PREFER_SETTINGS`) · Android SDK `34–37` · JDK `17.0.10`. Used by **all 5 local approved Unity projects**.
- **Unity `6000.6.11f1`**: AndroidPlayer **NOT installed** (only used by excluded `Ludo Vibe`).

### 3.2 Per-Game Unity Compatibility Matrix

| # | Game | Exact Android Package ID | Local Workspace Path | Unity / Gradle / AGP | Min / Target SDK | Existing Android Templates & Plugins | AdMob / Ads / OAuth / Notifications to Preserve | Calculated Local UPM Path (to `D:\push-admin\packages\com.ess.multigame-notifications`) | Status |
| :-: | :--- | :--- | :--- | :--- | :---: | :--- | :--- | :--- | :---: |
| 1 | **Obsidrop: Tower Smash 3D** | `com.obsidrop.game` | *Not on local disk* | Unknown (clone needed) | Unknown | Unknown | Unknown | TBD on clone | **`BLOCKED`** |
| 2 | **Carrom Clash** | `com.emperorsmartsolutions.carromclash` | `D:\projects\admob100\unity\games\game_021_carrom_clash` | `6000.3.29f1` / `9.3.1` / `9.1.1` | `25` / Auto | `AndroidManifest.xml`, `baseProjectTemplate.gradle`, `launcherTemplate.gradle`, `mainTemplate.gradle`, `proguard-user.txt`, 3 Java bridges, `google-services.json` (`carrom-clash-c3efc`) | **LIVE PROD:** `carrom-clash-c3efc` GA4 (`firebase-bom:35.3.0`), `carromclash://oauth`, AdMob `23.6.0` (`~5335114277`), UMP `3.1.0`, Unity Ads `4.22.0`, Credential Manager `1.3.0`, `com.unity.mobile.notifications: 2.4.2` | *(Do not add — Migration Hold)* | **`MIGRATION_HOLD`** |
| 3 | **Tic Tac Toe** | `com.emperorsmartsolutions.com.tictalctoe` | *Not on local disk* | Unknown | Unknown | Unknown | Unknown | TBD on clone | **`BLOCKED`** |
| 4 | **Chess Arena** | `com.emperorsmartsolutions.com` | *Not on local disk* | Unknown | Unknown | Unknown | Unknown *(external `chess-arena-b9391` download exists in `Downloads`)* | TBD on clone | **`BLOCKED`** |
| 5 | **Smack Sprint** | `com.smacksprint.runner` | *Not on local disk* | Unknown | Unknown | Unknown | Unknown | TBD on clone | **`BLOCKED`** |
| 6 | **Twist & Timber** | `com.emperorsmartsolution.com` | *Not on local disk* | Unknown | Unknown | Unknown | Unknown | TBD on clone | **`BLOCKED`** |
| 7 | **Fruit Slash** | `com.emperorsmartsolutions.fruitslash` | *Not on local disk* | Unknown | Unknown | Unknown | Unknown | TBD on clone | **`BLOCKED`** |
| 8 | **FLIPORA – Classic Card Game** | `com.aviralshukla.flipora` | `D:\projects\admob100\Flipora` | `6000.3.29f1` / `9.3.1` / `9.1.1` | `25` / Auto | `AndroidManifest.xml`, `mainTemplate.gradle`, **UNRESOLVED `UU ProjectSettings/ProjectSettings.asset`** | AdMob `23.6.0` (**TEST App ID** `3940256099942544~3347511713`), UMP `3.1.0`, `usesCleartextTraffic="false"`, `minifyRelease=true` (R8), `Keystore/flipora-release.jks` absent locally | `file:../../../push-admin/packages/com.ess.multigame-notifications` | **`BLOCKED`** |
| 9 | **The Snack & Ladder Multiplayer** | `com.emperorsmartsolutions.snackandladdermultiplayer` | `D:\Snakes and ladders\The Snack & Ladder` | `6000.3.29f1` / `9.3.1` / `9.1.1` | `25` / Auto | Unity default templates (none in `Assets/Plugins/Android`) | Netcode `2.14.0`, UGS Multiplayer `2.5.1`, `SnackProjectBuilder.cs`, 1 dirty font asset | `file:../../push-admin/packages/com.ess.multigame-notifications` | **`READY`** |
| 10 | **Neon Ball Runner 3D** | `com.emperorsmartsolutions.neonballrunner` | *Not on local disk* | Unknown | Unknown | Unknown | Unknown | TBD on clone | **`BLOCKED`** |
| 11 | **Block Grid Zen** *(PILOT)* | `com.emperorsmartsolutions.block_grid_zen_offline` | `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline` | `6000.3.29f1` / `9.3.1` / `9.1.1` | `25` / Auto | `AndroidManifest.xml`, `mainTemplate.gradle` (clean Git subtree; `baseProject`/`launcher` use Unity defaults) | **PROD AdMob** `23.6.0` (`~8154172127`), UMP `3.1.0`, `usesCleartextTraffic="false"`, `UnityPlayerGameActivity`, `BlockGridAndroidBuilder.ValidateAndroidManifestOrThrow()` | `file:../../../../../push-admin/packages/com.ess.multigame-notifications` | **`READY`** |
| 12 | **InkClash: Nonogram Duel** | `com.emperorsmartsolutions.nonogramduelstudio` | `D:\projects\admob100\unity\games\game_001_nonogram_duel_studio` | `6000.3.29f1` / `9.3.1` / `9.1.1` | `25` / Auto | `AndroidManifest.xml`, `mainTemplate.gradle`, `InkClashBrandAudio.androidlib` (`FileProvider` + `brand_notify.wav`) | **PROD AdMob** `23.6.0` (`~1335674414`), UMP `3.1.0`, `com.unity.mobile.notifications: 2.4.2`, `InkClashPushAndDeepLink.cs` (`emperor_duel_alerts`), `InkClashAndroidPostProcess.cs` (`callbackOrder=50`, `inkclash://` + App Links) | `file:../../../../../push-admin/packages/com.ess.multigame-notifications` | **`READY_WITH_CHANGES`** |
| 13 | **Brick Glide** | `com.brickrush.game` | *Not on local disk* *(Note: `D:\bricks` is `com.amazingbricks.game`)* | Unknown | Unknown | Unknown | Unknown | TBD on clone | **`BLOCKED`** |
| 14 | **Squad Breach: Bridge War 3D** | `com.emperorsmartsolutions.squadbreach` | *Not on local disk* | Unknown | Unknown | Unknown | Play Console Draft (`targeting_enabled=false`) | TBD on clone | **`BLOCKED`** |
| 15 | **Apex Trail** | `com.emperorsmartsolutions.apextrail` | *Not on local disk* | Unknown | Unknown | Unknown | Play Console Draft (`targeting_enabled=false`) | TBD on clone | **`BLOCKED`** |
| 16 | **Playzo Bowling** | `com.emperorsmartsolutions.playzobowling` | *Not on local disk* | Unknown | Unknown | Unknown | Play Console Draft (`targeting_enabled=false`) | TBD on clone | **`BLOCKED`** |
| 17 | **Sniper: Shadow Protocol** | `com.emperorsmartsolutions.shadowprotocol` | *Not on local disk* | Unknown | Unknown | Unknown | Play Console Rejected (`targeting_enabled=false`) | TBD on clone | **`BLOCKED`** |

---

## 4. Missing Dependencies

| Missing Dependency | Where Needed | Exact Resolution |
| :--- | :--- | :--- |
| **Firebase Unity SDK (`v14.3.0` `.tgz` / `.unitypackage`)** | Optional if using official Firebase Unity C# SDK instead of (or alongside) native Android `firebase-messaging` Gradle bridge | **0 archives found locally on disk.** Either (a) use our native Android Gradle `firebase-messaging` bridge (`firebase-bom` matched per Unity version — zero EDM4U conflict on AGP 9.1.1), OR (b) download official Firebase Unity SDK `v14.3.0` UPM tarballs (`com.google.firebase.app`, `com.google.firebase.messaging`) from GitHub Releases and verify EDM4U template mode on `Block Grid Zen`. |
| **`firebase-admin` `^14.7.0` (FID support)** | `D:\push-admin\apps\api\package.json` | Currently installed: **`13.10.0`** (verified `.d.ts` has no `fid`/`fids` targeting). Upgrade to `^14.7.0` in Phase C (Node 22 compatible). |
| **Physical Android 13+ Test Handset** | Phase D (`Block Grid Zen` Pilot QA) | `adb devices` currently lists **`0` devices attached**. Connect at least 1 physical Android 13+ device (and 3 devices for multi-game verification) before Phase D testing. |
| **12 Approved Unity Source Repositories** | Phase E expansion | Not cloned on this workstation (`Obsidrop`, `Tic Tac Toe`, `Chess Arena`, `Smack Sprint`, `Twist & Timber`, `Fruit Slash`, `Neon Ball Runner 3D`, `Brick Glide`, `Squad Breach`, `Apex Trail`, `Playzo Bowling`, `Sniper: Shadow Protocol`). |

---

## 5. Technical Blockers & Critical Architecture Decisions

1. **FID vs. Legacy FCM Registration Token Compatibility (Honest SDK Alignment — Sec. 7 & 11):**
   - **Never conflate or mislabel FIDs and FCM tokens.**
   - Under Firebase Android BoM `35.3.0` / Unity SDK `v14.3.0`: enabling `<meta-data android:name="firebase_messaging_installation_id_enabled" android:value="true" />` activates FID registration (`FirebaseMessaging.RegistrationReceived` / `RegisterAsync()` in Unity SDK `v14.3.0`, or `FirebaseMessagingService.onRegistered(String installationId)` / `FirebaseMessaging.getInstance().register()` in Android Java) and **disables legacy `getToken()` calls app-wide**.
   - On the backend, FID targeting requires **`firebase-admin >= 14.1.0` (`^14.7.0`)** using `getMessaging().send({ fid })` / `sendEachForMulticast({ fids })`, whereas current installed `firebase-admin 13.10.0` only supports legacy `tokens`.
   - **Proposed Resolution:** Build `com.ess.multigame-notifications` with a clean `ESSFirebaseService` abstraction supporting **both** native Android FID (`AndroidNativeFidBridge`, zero EDM4U/AGP 9 conflict, works immediately with zero `.tgz` download) **and** `#if ESS_FIREBASE_UNITY_SDK` (`FirebaseMessaging.RegistrationReceived` / `RegisterAsync()` when Firebase Unity SDK `v14.3.0` is imported), and explicitly report `registrationType: "FID"` vs `"FCM_TOKEN"` honestly — never labeling a token as an FID!
2. **Gradle / AGP Version Respect (Sec. 13):**
   - Do **not** blindly force AGP `9.1.1` / Gradle `9.3.1` / BoM `35.3.0` onto games running different Unity versions when the 12 off-disk repos are later inspected. Detect each game's Unity version and existing Gradle template syntax first, preserving existing AdMob, UMP, Unity Ads, OAuth, and deep-link entries.
3. **Zero Static APK Secrets (Sec. 9):**
   - Current Phase 2 backend uses per-game HMAC-SHA256 keys (`game_sdk_keys`). Embedding a permanent HMAC secret in a release APK violates Section 9. Phase C will add **Play Integrity / Firebase App Check attestation** exchanging a verified device/app attestation token for a short-lived installation credential (plus a strictly non-production QA mode for local Development APK testing).
4. **HTTPS Requirement on `Block Grid Zen` (`usesCleartextTraffic="false"`):**
   - `Block Grid Zen` blocks HTTP cleartext traffic in `AndroidManifest.xml`. Phase D physical Android testing requires an HTTPS backend URL (reverse proxy / tunnel / staging TLS) rather than cleartext `http://127.0.0.1:4400`.
5. **FLIPORA Pre-Existing Repo Blockers (Phase E):**
   - Unresolved Git conflict `UU ProjectSettings/ProjectSettings.asset`, Google Test AdMob App ID (`3940256099942544~3347511713`), `minifyRelease = true` (needs R8 `-keep`), missing local `Keystore/flipora-release.jks`.
6. **Premature Targeting Activation Guard (Sec. 14/16):**
   - Local dev DB currently has `targeting_enabled = true` on the 12 published games (`carrom_clash` + 5 draft/rejected are `false`). Phase C will add `integration_status` and enforce keeping unintegrated games disabled for production campaigns until physical QA passes.

---

## 6. Proposed Implementation Plan (Awaiting Approval)

- **Phase B — Reusable Unity Package (`D:\push-admin\packages\com.ess.multigame-notifications\`):**
  - Build the exact requested package architecture (`package.json`, `ESSMultiGameNotifications.asmdef`, `Core/`, `Models/`, `Networking/`, `Handlers/`, `Utilities/`, `Android/` Java FID bridge + R8 consumer rules, `Editor/` settings inspector + `google-services.json` validator, `Documentation/` [`INSTALLATION.md`, `CONFIGURATION.md`, `TROUBLESHOOTING.md`], and `Tests/Editor` + `Tests/Runtime`).
  - Zero edits to any Unity game project during Phase B.
- **Phase C — Backend & Admin FID Alignment (`D:\push-admin\apps\api` + `apps\admin`):**
  - Upgrade `firebase-admin` `13.10.0` → `^14.7.0` with native `fid` / `fids` (`FidMulticastMessage`) + legacy `tokens` strict separation (never interchanged) + startup `project_id` match assertion.
  - Additive Prisma migration adding `registration_type` (`FID` | `FCM_TOKEN`), `firebase_installation_id` (unique per `game_id`), `first_registered_at`, `last_notification_at`, `unregistered_at` on `device_installations`, and `play_console_status`, `integration_status`, `last_verified_at` on `games`.
  - Expose verified registration route (supporting `/api/v1/installations/register` and/or `/api/v1/notifications/installations/register` cleanly) backed by Play Integrity / Firebase App Check attestation + rate limiting (no static APK secret).
  - Run full backend integration & security tests (`0` real sends) and display `registrationType` cleanly in Admin Panel `/devices`.
- **Phase D — `Block Grid Zen` Pilot Only (`com.emperorsmartsolutions.block_grid_zen_offline`):**
  - Back up `AndroidManifest.xml`, `mainTemplate.gradle`, and `Packages/manifest.json` before editing.
  - Add UPM package + verified `block_grid_zen/google-services.json` + `ESSNotificationSettings.asset` + compatible Unity `6000.3.29f1` Gradle templates + `POST_NOTIFICATIONS` & `firebase_messaging_installation_id_enabled = true` while passing `BlockGridAndroidBuilder.ValidateAndroidManifestOrThrow()` and `BlockGridEngineTests`.
  - Build Development APK and run full physical Android QA matrix on real handset(s).
- **Phase E — Remaining Games Individually (After Pilot QA Approval):**
  - Roll out `The Snack & Ladder Multiplayer`, `InkClash` (coexisting with `InkClashAndroidPostProcess` & `emperor_duel_alerts`), `FLIPORA` (after resolving its Git conflict), and the 12 off-disk games once cloned. Keep `Carrom Clash` untouched on `MIGRATION_HOLD` until separate approval.

---

## 7. Exact Files That Would Be Created or Modified in Later Phases

> **None of the files below have been created or modified yet.** Listed strictly for review prior to Phase B/C/D approval.

### Phase B — New Files ONLY (Isolated in `D:\push-admin\packages\com.ess.multigame-notifications\`)
- `package.json`
- `Runtime/ESSMultiGameNotifications.asmdef`
- `Runtime/Core/{ESSNotificationManager.cs, ESSNotificationInitializer.cs, ESSNotificationSettings.cs, ESSFirebaseService.cs, ESSInstallationRegistrar.cs}`
- `Runtime/Models/{ESSInstallationRegistration.cs, ESSNotificationPayload.cs, ESSNotificationResult.cs}`
- `Runtime/Networking/ESSNotificationApiClient.cs`
- `Runtime/Handlers/{ESSForegroundNotificationHandler.cs, ESSNotificationOpenHandler.cs}`
- `Runtime/Utilities/ESSNotificationLogger.cs`
- `Runtime/Android/{ESSAndroidNotificationBridge.java, ESSFirebaseMessagingService.java, proguard-ess-notifications.pro}`
- `Editor/{ESSMultiGameNotifications.Editor.asmdef, ESSNotificationSettingsEditor.cs, ESSNotificationValidator.cs}`
- `Documentation/{INSTALLATION.md, CONFIGURATION.md, TROUBLESHOOTING.md}`
- `Tests/Editor/ESSNotificationValidatorTests.cs` & `Tests/Runtime/ESSNotificationPayloadAndRegistrarTests.cs`
- Docs: `D:\push-admin\ESS_MULTIGAME_NOTIFICATIONS_ARCHITECTURE.md`, `ESS_MULTIGAME_NOTIFICATIONS_INSTALLATION.md`

### Phase C — Additive Backend & Admin Updates (`D:\push-admin\apps\`)
- `apps/api/package.json` (`firebase-admin: ^14.7.0`)
- `apps/api/prisma/schema.prisma` + new additive SQL migration under `apps/api/prisma/migrations/`
- `apps/api/src/modules/firebase/firebase-messaging.service.ts` (FID `fid`/`fids` + strict token separation + `project_id` match check)
- `apps/api/src/modules/installations/{installations.dto.ts, installations.service.ts, installations.controller.ts}` + attestation guard
- `apps/api/src/modules/delivery/delivery.service.ts` & `apps/api/src/modules/targeting/targeting.service.ts` (route FID installs via `sendMulticastFids`, legacy tokens via `sendMulticastTokens`, never mixed)
- `apps/api/test/*.test.ts` (FID targeting, attestation, and anti-confusion regression tests)
- `apps/admin/src/app/(app)/devices/page.tsx` + `apps/admin/src/lib/types.ts` (display `registrationType` + `app/icon.svg` favicon polish)
- Docs: `ESS_MULTIGAME_NOTIFICATIONS_API.md`, `ESS_MULTIGAME_NOTIFICATIONS_SECURITY.md`, `ESS_MULTIGAME_NOTIFICATIONS_TEST_REPORT.md`

### Phase D — Pilot Game ONLY (`D:\projects\admob100\unity\games\game_011_block_grid_zen_offline\`)
- `Packages/manifest.json` (add `com.ess.multigame-notifications` local UPM ref)
- `Assets/Plugins/Android/google-services.json` (copied strictly from verified vault `per-game/block_grid_zen/google-services.json`)
- `Assets/Plugins/Android/AndroidManifest.xml` (additive `POST_NOTIFICATIONS` + `firebase_messaging_installation_id_enabled = true`; zero changes to AdMob or `UnityPlayerGameActivity`)
- `Assets/Plugins/Android/{baseProjectTemplate.gradle, launcherTemplate.gradle, mainTemplate.gradle, proguard-user.txt}` (additive Firebase BoM + messaging + Google Services plugin; existing AdMob/UMP lines preserved verbatim)
- `Assets/Resources/ESSNotificationSettings.asset` (pilot ScriptableObject config — zero secrets)
- `Assets/Scripts/BlockGridNotificationBootstrap.cs` (thin non-gameplay bootstrap hook if needed)
- Docs: `ESS_MULTIGAME_NOTIFICATIONS_ROLLOUT.md` (recording pilot QA evidence)

### Strictly Untouched Across Phases A–D
- `D:\projects\admob100\unity\games\game_021_carrom_clash` (`Carrom Clash` — `MIGRATION_HOLD`)
- `D:\projects\snakes\Snakes` (`SlinkByte` — out of scope)
- `D:\LudoVibe`, `D:\bricks` (excluded)
- Contabo VPS (`95.111.242.173`), AWS EC2 (`13.54.107.62`), and Hostinger DNS (no production deployment or restarts)

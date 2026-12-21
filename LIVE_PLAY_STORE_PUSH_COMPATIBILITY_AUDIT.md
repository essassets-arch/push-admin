# LIVE_PLAY_STORE_PUSH_COMPATIBILITY_AUDIT.md
## Mandatory Stage 1 — Strictly Read-Only Release Audit (All 17 Approved Google Play Games)

- **Audit Date:** `2026-12-18`
- **Audit Mode:** **100% Strictly Read-Only** — `0` Unity repositories modified, `0` manifests/Gradle/keystores altered, `0` Firebase projects/IAM changed, `0` notifications sent, `0` Play Console uploads, `Carrom Clash` untouched on `carrom-clash-c3efc`, and `SlinkByte` / `Ludo Vibe` / `AMAZING BRICKS` excluded.
- **Central Firebase Project:** `ESS-MULTIGAME-NOTIFICATIONS` (`ess-multigame-notifications`, Project # / Sender ID `403886749307`)
- **Shared Unity Package:** `D:\push-admin\packages\com.ess.multigame-notifications` (`com.ess.multigame-notifications` `v1.0.0`, namespace `ESS.MultiGameNotifications`)
- **Central Backend Contracts Verified:** `POST /api/v1/installations/register`, `POST /api/v1/installations/refresh`, `POST /api/v1/installations/unregister` (`D:\push-admin\apps\api\src\modules\installations\installations.controller.ts`)
- **Stop Condition:** This document completes Stage 1 ONLY. **No game integration or Play Store release build will begin until explicit user approval.**

---

## 1. Executive Summary (Hard Forensic Truth)

**Can ANY currently published Google Play Store game register with the central push backend right now?**  
**NO — `0 / 17` live Play Store builds can register today.** Even though all `17 / 17` Android apps are registered in Firebase project `ess-multigame-notifications` and seeded in PostgreSQL `ess_push_center`, forensic binary inspection of every available published Play Store `.aab` proves that **zero currently published Play Store builds contain Firebase Cloud Messaging (`FirebaseMessaging`), FID registration, or `com.ess.multigame-notifications`**.

### Status Distribution Across All 17 Approved Games

| Assigned Status | Count | Games |
| :--- | :---: | :--- |
| **`READY_FOR_CENTRAL_BACKEND`** | **0** | *(None — zero live Play Store builds contain FCM + central backend registration yet)* |
| **`REQUIRES_BACKEND_CONFIGURATION`** | **0** | *(Backend routes, PostgreSQL 18 schema, AES-256-GCM encryption, `firebase-admin@14.7.0` FID delivery, and App Check verifier are already implemented)* |
| **`REQUIRES_APP_UPDATE`** | **3** | `#11 Block Grid Zen` *(Phase D pilot integrated locally, NOT yet published on Play Store)* · `#12 InkClash: Nonogram Duel` *(clean local repo)* · `#9 The Snack & Ladder Multiplayer` *(local repo ready)* |
| **`BLOCKED`** | **2** | `#8 FLIPORA – Classic Card Game` *(unresolved `UU ProjectSettings.asset` Git conflict, test AdMob ID, missing release keystore, repo behind live `v1.0.6`)* · `#17 Sniper: Shadow Protocol` *(Play Console rejected — 3 policy issues + source repo not on workstation)* |
| **`MIGRATION_HOLD`** | **1** | `#2 Carrom Clash` *(live GA4 Analytics on `carrom-clash-c3efc` — permanently held untouched until separate migration approval)* |
| **`NOT_AUDITED`** | **11** | `#1 Obsidrop: Tower Smash 3D`, `#3 Tic Tac Toe`, `#4 Chess Arena`, `#5 Smack Sprint`, `#6 Twist & Timber`, `#7 Fruit Slash`, `#10 Neon Ball Runner 3D`, `#13 Brick Glide`, `#14 Squad Breach: Bridge War 3D`, `#15 Apex Trail`, `#16 Playzo Bowling` *(Unity source repositories & release AAB/APK artifacts are NOT present on this workstation)* |

---

## 2. Critical Production Release Prerequisite Discovered During Read-Only Audit

1. **Native Android Firebase App Check (`Play Integrity`) Bridge Required Before Any Play Store AAB:**
   - The NestJS backend (`GameHmacGuard`) already verifies `X-Firebase-AppCheck` JWTs via `firebase-admin/app-check` and **hard-blocks** `ALLOW_DEV_UNATTESTED_REGISTRATION=true` in `NODE_ENV=production` (zero static HMAC secrets in APKs).
   - Forensic inspection of `ESSAndroidNotificationBridge.java` and `BlockGridZen_PushPilot_Dev.apk` (`APP_CHECK=False`) confirmed that `com.ess.multigame-notifications v1.0.0` exposes the C# `IESSAttestationProvider` hook, **but does not yet bundle the native Android `com.google.firebase:firebase-appcheck-playintegrity` token fetcher**.
   - **Action required before Play Internal Testing AAB builds:** Add a native `FirebaseAppCheck` (`PlayIntegrityAppCheckProviderFactory`) provider to `com.ess.multigame-notifications`, declare `com.google.firebase:firebase-appcheck-playintegrity` under `firebase-bom:35.3.0`, and register each game's Play App Signing SHA-256 in Firebase Console App Check.
2. **Default FCM Notification Channel Metadata Polish:**
   - Add `<meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="<game_channel>" />` to each game's `AndroidManifest.xml` so background/terminated tray alerts route directly to each game's branded channel (e.g., `ess_block_grid_alerts`, `emperor_duel_alerts`) instead of Android's `fcm_fallback_notification_channel`.
3. **Production vs. Local `FCM_DRY_RUN` Safety Notice (Transparent Disclosure):**
   - **Local Backend (`http://127.0.0.1:4400/api/v1`):** Confirmed **`FCM_DRY_RUN=true`** (locked safe).
   - **Contabo VPS Production Backend (`https://push-api.emperorsmartsolutions.com/api/v1`):** Currently running **`FCM_DRY_RUN=false`** (set earlier on explicit `"yes enable"` instruction; `0` devices registered in production DB; NOT modified during this read-only audit). If you want Contabo VPS reverted to `FCM_DRY_RUN=true` until Stage 2/3 completes, confirm and it can be toggled in ~10 seconds.

---

## 3. Complete 17-Game Read-Only Compatibility Matrix

| # | Game | Exact Android Package ID | Verified Firebase Android App ID (`ess-multigame-notifications`) | Live Play Store Status / Version (Verified `play.google.com`) | Published Play `versionCode` | Local Unity Repo | Published Play AAB Audited? | FCM / FID in Published Play AAB? | Can Live Users Register Today? | Assigned Status |
|---:|---|---|---|---|---|---|---|---|---|---|
| 1 | **Obsidrop: Tower Smash 3D** | `com.obsidrop.game` | `1:403886749307:android:d1ef977f7ab863a996d4de` | Live (`HTTP 200`) · `v1.0.5` (`Dec 18, 2026`) | `UNVERIFIED` *(Play Console)* | Missing on disk | No (absent) | `UNVERIFIED` | No evidence | **`NOT_AUDITED`** |
| 2 | **Carrom Clash** | `com.emperorsmartsolutions.carromclash` | `1:403886749307:android:ee1e52da3229272296d4de` *(vault only — NOT active in game)* | Live (`HTTP 200`) · `v1.0.16` (`Dec 18, 2026`) | **`17`** *(verified AAB & ProjectSettings)* | `D:\projects\admob100\unity\games\game_021_carrom_clash` | **Yes** (`CarromClash_v1.0.16_b17_VERIFIED.aab`) | **NO** (`FCM=False`; Analytics only on `carrom-clash-c3efc`) | **NO** | **`MIGRATION_HOLD`** |
| 3 | **Tic Tac Toe** | `com.emperorsmartsolutions.com.tictalctoe` | `1:403886749307:android:16a2b18306e4620796d4de` | Live (`HTTP 200`) · `v1.0.5` (`Dec 18, 2026`) | `UNVERIFIED` *(Play Console)* | Missing on disk | No (absent) | `UNVERIFIED` | No evidence | **`NOT_AUDITED`** |
| 4 | **Chess Arena** | `com.emperorsmartsolutions.com` | `1:403886749307:android:73ddd2fa3420a93996d4de` | Live (`HTTP 200`) · `v1.0.7` (`Dec 17, 2026`) | `UNVERIFIED` *(Play Console)* | Missing on disk *(note: `Downloads/google-services (6).json` hints legacy `chess-arena-b9391`)* | No (absent) | `UNVERIFIED` | No evidence | **`NOT_AUDITED`** |
| 5 | **Smack Sprint** | `com.smacksprint.runner` | `1:403886749307:android:a85543acf553842596d4de` | Live (`HTTP 200`) · `v1.0.8` (`Dec 17, 2026`) | `UNVERIFIED` *(Play Console)* | Missing on disk | No (absent) | `UNVERIFIED` | No evidence | **`NOT_AUDITED`** |
| 6 | **Twist & Timber** | `com.emperorsmartsolution.com` | `1:403886749307:android:b481cc152a09bf6796d4de` | Live (`HTTP 200`) · `v1.0.7` (`Dec 17, 2026`) | `UNVERIFIED` *(Play Console)* | Missing on disk | No (absent) | `UNVERIFIED` | No evidence | **`NOT_AUDITED`** |
| 7 | **Fruit Slash** | `com.emperorsmartsolutions.fruitslash` | `1:403886749307:android:c8543460fc942eee96d4de` | Live (`HTTP 200`) · `v1.0.0` (`Dec 5, 2026`) | `UNVERIFIED` *(Play Console)* | Missing on disk | No (absent) | `UNVERIFIED` | No evidence | **`NOT_AUDITED`** |
| 8 | **FLIPORA – Classic Card Game** | `com.aviralshukla.flipora` | `1:403886749307:android:2131a7b50011b61796d4de` | Live (`HTTP 200`) · `v1.0.6` (`Dec 15, 2026`) | `UNVERIFIED` *(local repo conflicted at `b1`)* | `D:\projects\admob100\Flipora` *(BROKEN `UU` Git conflict)* | No (0 AAB/APK on disk) | **NO** in local repo (`FCM=False`, `google-services.json=NONE`) | **NO** | **`BLOCKED`** |
| 9 | **The Snack & Ladder Multiplayer** | `com.emperorsmartsolutions.snackandladdermultiplayer` | `1:403886749307:android:1efc5c0c0117d12e96d4de` | Live (`HTTP 200`) · `v1.0.0` (`Dec 12, 2026`) | **`1`** *(verified AAB & ProjectSettings)* | `D:\Snakes and ladders\The Snack & Ladder` | **Yes** (`TheSnackAndLadderMultiplayer.aab`) | **NO** (`FCM=False`, `FB_INIT=False`, `POST_NOTIF=False`) | **NO** | **`REQUIRES_APP_UPDATE`** |
| 10 | **Neon Ball Runner 3D** | `com.emperorsmartsolutions.neonballrunner` | `1:403886749307:android:d2788a196ded220696d4de` | Live (`HTTP 200`) · `v1.0.1` (`Dec 12, 2026`) | `UNVERIFIED` *(Play Console)* | Missing on disk | No (absent) | `UNVERIFIED` | No evidence | **`NOT_AUDITED`** |
| 11 | **Block Grid Zen** *(Pilot)* | `com.emperorsmartsolutions.block_grid_zen_offline` | `1:403886749307:android:84e86a26eebf5b0a96d4de` | Live (`HTTP 200`) · `v1.1.1` (`Dec 8, 2026`) | **`3`** *(verified AAB & ProjectSettings)* | `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline` | **Yes** (`BlockGridZen_v1.1.1_b3_VERIFIED.aab` + local `BlockGridZen_PushPilot_Dev.apk`) | **NO in published AAB (`b3`)** · **YES in local Dev APK** *(missing Play Integrity App Check)* | **NO** *(published `b3` has zero FCM)* | **`REQUIRES_APP_UPDATE`** |
| 12 | **InkClash: Nonogram Duel** | `com.emperorsmartsolutions.nonogramduelstudio` | `1:403886749307:android:23ab97e7aa02b11c96d4de` | Live (`HTTP 200`) · `v2.2.2` (`Dec 8, 2026`) | **`7`** *(verified AAB & ProjectSettings)* | `D:\projects\admob100\unity\games\game_001_nonogram_duel_studio` | **Yes** (`InkClash_v2.2.2_b7_VERIFIED.aab`) | **NO** (`FCM=False`, `FB_INIT=False`; local notifs only) | **NO** | **`REQUIRES_APP_UPDATE`** |
| 13 | **Brick Glide** | `com.brickrush.game` | `1:403886749307:android:c55a7f0774f7afe596d4de` | Live (`HTTP 200`) · `v1.0.1` (`Dec 4, 2026`) | `UNVERIFIED` *(Play Console)* | Missing on disk *(`D:\bricks` is excluded `AMAZING BRICKS`)* | No (absent) | `UNVERIFIED` | No evidence | **`NOT_AUDITED`** |
| 14 | **Squad Breach: Bridge War 3D** | `com.emperorsmartsolutions.squadbreach` | `1:403886749307:android:7ff000f4ecd7318496d4de` | Unpublished (`HTTP 404` · Play Console Draft) | Unpublished | Missing on disk | No (absent) | `UNVERIFIED` | **NO** | **`NOT_AUDITED`** |
| 15 | **Apex Trail** | `com.emperorsmartsolutions.apextrail` | `1:403886749307:android:e720b21da1eb415696d4de` | Unpublished (`HTTP 404` · Play Console Draft) | Unpublished | Missing on disk | No (absent) | `UNVERIFIED` | **NO** | **`NOT_AUDITED`** |
| 16 | **Playzo Bowling** | `com.emperorsmartsolutions.playzobowling` | `1:403886749307:android:aa0a857e2af1a4d796d4de` | Unpublished (`HTTP 404` · Play Console Draft) | Unpublished | Missing on disk *(stale Hub ref `D:\Playzo\My project`)* | No (absent) | `UNVERIFIED` | **NO** | **`NOT_AUDITED`** |
| 17 | **Sniper: Shadow Protocol** | `com.emperorsmartsolutions.shadowprotocol` | `1:403886749307:android:9e849c067004847296d4de` | Unpublished (`HTTP 404` · Play Console **Rejected — 3 policy issues**) | Unpublished | Missing on disk | No (absent) | `UNVERIFIED` | **NO** | **`BLOCKED`** |

---

## 4. Forensic Binary Inspection of Available Production `.aab` / `.apk` Artifacts

All artifacts below were inspected strictly read-only via `aapt2` (`build-tools 37.0.0`), `.NET ZipFile`, DEX symbol scans, `base/manifest/AndroidManifest.xml`, `base/resources.pb`, and `META-INF` signing certificates. **`0` secrets or service-account files leaked in any artifact.**

### 4.1 Block Grid Zen (`com.emperorsmartsolutions.block_grid_zen_offline`) — `REQUIRES_APP_UPDATE`
- **Live Play Store AAB (`BlockGridZen_v1.1.1_b3_VERIFIED.aab`, `32.88 MB`, Dec 8, 2026):**
  - SHA-256: `8EB3F95AC5F3CFEF14853104635290BF7A20DF6274E9D41C9658F4ECE64C30A2`
  - Signing cert: `META-INF/BLOCKGRI.SF`, `META-INF/BLOCKGRI.RSA` (`C:\Users\SYSTEM3\.ess-vault\blockgrid_upload.jks` exists)
  - DEX / Manifest / Resources: `FCM=False`, `ESS_BRIDGE=False`, `FB_INIT=False`, `FB_ANALYTICS=False`, `APP_CHECK=False`, `ADMOB=True` (`ca-app-pub-9661048212416719~8154172127`), `UNITY_ADS=False`, `PLAY_BILLING=False`, `POST_NOTIFICATIONS=False`, `SECRET_LEAKS=0`.
- **Local Unpublished Pilot Dev APK (`BlockGridZen_PushPilot_Dev.apk`, `36.73 MB`, Dec 18, 2026):**
  - SHA-256: `4230EFF88FF859DD0067345FEDD228EFFD3A5BD194C0D18C90E25FB60314ECA4`
  - Verified live on physical Samsung Galaxy S25 FE (`SM-S731B`, Android 17): `FCM=True`, `ESS_BRIDGE=True`, `FB_INIT=True`, `POST_NOTIFICATIONS=True`, `firebase_messaging_installation_id_enabled=True`, `project_id=ess-multigame-notifications`, `gcm_defaultSenderId=403886749307`, `google_app_id=1:403886749307:android:84e86a26eebf5b0a96d4de`, `usesCleartextTraffic=false`, `ADMOB=True`, `APP_CHECK=False` *(needs `firebase-appcheck-playintegrity` before signed Play Store AAB `v1.1.2` / `b4`)*.
- **Preserve:** Production AdMob `ca-app-pub-9661048212416719~8154172127`, `play-services-ads:23.6.0`, `user-messaging-platform:3.1.0`, `UnityPlayerGameActivity`, `usesCleartextTraffic="false"`, `BlockGridAndroidBuilder.ValidateAndroidManifestOrThrow()`, `blockgrid_upload.jks`.

### 4.2 InkClash: Nonogram Duel (`com.emperorsmartsolutions.nonogramduelstudio`) — `REQUIRES_APP_UPDATE`
- **Live Play Store AAB (`InkClash_v2.2.2_b7_VERIFIED.aab`, `74.73 MB`, Dec 8, 2026):**
  - SHA-256: `C827EA4F767E303936BC89BA28757D0C0F70EE629E4F8C38B24D22890A252049`
  - Signing cert: `META-INF/NONOGRAM.SF`, `META-INF/NONOGRAM.RSA` (`C:\Users\SYSTEM3\.ess-vault\nonogram_upload.jks` exists)
  - DEX / Manifest / Resources: `FCM=False`, `ESS_BRIDGE=False`, `FB_INIT=False`, `FB_ANALYTICS=False`, `APP_CHECK=False`, `ADMOB=True` (`ca-app-pub-9661048212416719~1335674414`), `UNITY_ADS=False`, `PLAY_BILLING=False`, `POST_NOTIFICATIONS=True` *(merged from `com.unity.mobile.notifications: 2.4.2`)*, `inkclash` deep-link scheme present, `SECRET_LEAKS=0`.
- **Local Repo (`game_001_nonogram_duel_studio`):** Clean Git tree (`0` uncommitted files), Unity `6000.3.29f1` (Gradle `9.3.1` / AGP `9.1.1`), `mainTemplate.gradle` only (`baseProjectTemplate`/`launcherTemplate` use Unity defaults), no `google-services.json`.
- **Preserve & Coexistence Guards:** `com.unity.mobile.notifications: 2.4.2`, `InkClashPushAndDeepLink.cs`, `InkClashBrandAudio.androidlib` (`FileProvider` + `brand_notify.wav`), `emperor_duel_alerts` channel, `InkClashAndroidPostProcess.cs` (`callbackOrder=50`, `inkclash://` + `https://nonogram.emperorsmartsolutions.com/r`), AdMob `~1335674414`, `usesCleartextTraffic="false"`, `NonogramAndroidBuilder.ValidateAndroidManifestOrThrow()`, `nonogram_upload.jks`.

### 4.3 The Snack & Ladder Multiplayer (`com.emperorsmartsolutions.snackandladdermultiplayer`) — `REQUIRES_APP_UPDATE`
- **Live Play Store AAB (`TheSnackAndLadderMultiplayer.aab`, `45.89 MB`, Dec 12, 2026):**
  - SHA-256: `8E2706810690BBA6BBD2034E0E65C05B3EF5F98D29031E7302DEC2BDCFBFA60A`
  - Signing cert: `META-INF/SNACK_UP.SF`, `META-INF/SNACK_UP.RSA` (`D:\Snakes and ladders\Keys\snack_upload.keystore` exists)
  - DEX / Manifest / Resources: `FCM=False`, `ESS_BRIDGE=False`, `FB_INIT=False`, `FB_ANALYTICS=False`, `APP_CHECK=False`, `ADMOB=False`, `UNITY_ADS=False`, `PLAY_BILLING=False`, `POST_NOTIFICATIONS=False`, `SECRET_LEAKS=0`.
- **Local Repo (`D:\Snakes and ladders\The Snack & Ladder`):** Unity `6000.3.29f1`, `1` pre-existing modified asset (`Assets/Resources/Fonts/SnackGameFont SDF.asset` — must NOT be reverted/overwritten), zero custom Android plugins (`Assets/Plugins/Android/` does not exist yet), uses Netcode `2.14.0` + UGS Multiplayer `2.5.1` + `SnackProjectBuilder.cs`.
- **Preserve:** Netcode/UGS multiplayer setup, `SnackProjectBuilder.cs`, `snack_upload.keystore`, existing font modification.

### 4.4 FLIPORA – Classic Card Game (`com.aviralshukla.flipora`) — `BLOCKED`
- **Live Play Store:** Publicly live `v1.0.6` (`Dec 15, 2026`). `0` `.aab` or `.apk` artifacts exist on local disk; exact Play Store `versionCode` is `UNVERIFIED`.
- **Local Repo (`D:\projects\admob100\Flipora`):** Unity `6000.3.29f1`, `10` modified/conflicted files including **unresolved `UU ProjectSettings/ProjectSettings.asset`** (corrupted `PackageId`, stale `versionName=1.0`, `versionCode=1`), `AndroidManifest.xml` currently holds **Google Test AdMob ID (`ca-app-pub-3940256099942544~3347511713`)**, `Keystore/flipora-release.jks` is **missing from disk**, `minifyRelease=true` (requires R8 ProGuard `-keep` rules), zero Firebase config or FCM in repo.
- **Unblock Requirements:** Resolve `UU ProjectSettings/ProjectSettings.asset` with canonical `com.aviralshukla.flipora` and synced `v1.0.6+` source/versionCode, restore real production AdMob App ID, and provide `flipora-release.jks`.

### 4.5 Carrom Clash (`com.emperorsmartsolutions.carromclash`) — `MIGRATION_HOLD`
- **Live Play Store AAB (`CarromClash_v1.0.16_b17_VERIFIED.aab`, `73.31 MB`, Dec 18, 2026):**
  - SHA-256: `C8BE3527EA2C145FEAD22199CCFF42F88A1A8C6A2B4D304A23EF306F5B936C65`
  - Signing cert: `META-INF/CARROM_U.SF`, `META-INF/CARROM_U.RSA` (`C:\Users\SYSTEM3\.ess-vault\carrom_clash_upload.jks` exists)
  - DEX / Manifest / Resources: `FCM=False`, `ESS_BRIDGE=False`, `FB_INIT=True`, **`FB_ANALYTICS=True`** (`carrom-clash-c3efc`, Sender ID `861368550885`, App ID `1:861368550885:android:c69f0b3bfee30832935b0c`), `APP_CHECK=False`, `ADMOB=True` (`~5335114277`), `UNITY_ADS=True`, `PLAY_BILLING=False`, `carromclash://oauth` present, `POST_NOTIFICATIONS=False`, `SECRET_LEAKS=0`.
- **Policy Lock:** Remains **`MIGRATION_HOLD`** and **100% untouched** (`targetingEnabled = false` in backend DB).

---

## 5. Excluded Applications Verified Untouched

| App | Package ID | Local Path | Audit Confirmation |
| :--- | :--- | :--- | :--- |
| **SlinkByte** | `com.emperorsmartsolutions.slinkbyte` | `D:\projects\snakes\Snakes` | Excluded from 17-game rollout; `targetingEnabled = false` in DB; `0` changes made. |
| **Ludo Vibe** | Local `com.emperorsmartsolutions.ludora` *(unconfirmed in Play Console)* | `D:\LudoVibe` (`Unity 6000.6.11f1`, no AndroidPlayer) | Excluded; unregistered in Firebase/DB; `0` changes made. |
| **AMAZING BRICKS** | `com.amazingbricks.game` *(distinct from `Brick Glide` `com.brickrush.game`)* | `D:\bricks` | Excluded; unregistered in Firebase/DB; `0` changes made. |

*(Note: `C:\Users\SYSTEM3\Downloads\app-release.apk` was inspected and confirmed to be unrelated Flutter app `com.tripsplit.app.tripsplit`, NOT one of the 17 games.)*

---

## 6. Central Backend & Vault Verification (Read-Only)

- **Vault Single-Client `google-services.json` Files:** `17 / 17` verified present under `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\google-services.json`, matching `ess-multigame-notifications` (`403886749307`) and exact Play Console package IDs.
- **Database 17-Game Registry (`ess_push_center`):** `17 / 17` approved games seeded with verified `mobilesdk_app_id` pairs (`Carrom Clash`, `SlinkByte`, and all 4 draft/rejected games locked `targetingEnabled = false`).
- **Central API Endpoints Verified Present (`apps/api/src/modules/installations/installations.controller.ts`):**
  - `POST /api/v1/installations/register`
  - `POST /api/v1/installations/refresh`
  - `POST /api/v1/installations/unregister`
  - All protected by `GameHmacGuard` (`X-Firebase-AppCheck` primary for production APKs/AABs, short-lived `Authorization: Bearer ess_inst_*`, signed HMAC, and non-prod-only `X-ESS-Dev-Attestation`).

---

## 7. Recommended Sequential Rollout Plan (Awaiting Explicit User Approval)

**STOPPED HERE — NO CODE OR UNITY FILES MODIFIED.** Recommended order once you approve Stage 2:

1. **Pre-Release SDK Enhancement (Shared Package Only):** Add native Android `FirebaseAppCheck` (`PlayIntegrityAppCheckProviderFactory`) support + `default_notification_channel_id` helper to `com.ess.multigame-notifications` (`v1.1.0`) so Play Store release builds authenticate cleanly with `https://push-api.emperorsmartsolutions.com` (`ALLOW_DEV_UNATTESTED_REGISTRATION=false`, zero static secrets).
2. **Game #11 — `Block Grid Zen` (First Play Store Internal Testing Release Candidate):** Wire Play Integrity App Check + `ess_block_grid_alerts` channel metadata, verify tests & Dev APK, then (after separate release approval) build signed AAB `v1.1.2` (`versionCode 4`) using `blockgrid_upload.jks` and prepare Internal Testing release notes.
3. **Game #12 — `InkClash: Nonogram Duel`:** Integrate `com.ess.multigame-notifications` coexisting cleanly with `com.unity.mobile.notifications: 2.4.2`, `emperor_duel_alerts`, `InkClashBrandAudio.androidlib`, and `InkClashAndroidPostProcess.cs` (`callbackOrder=50`); verify tests & Dev APK on physical S25 FE.
4. **Game #9 — `The Snack & Ladder Multiplayer`:** Integrate `com.ess.multigame-notifications` on its clean Android template slate while preserving Netcode/UGS and the existing dirty font asset; verify tests & Dev APK on physical S25 FE.
5. **Unblock `#8 FLIPORA` & Clone Missing `11` Off-Disk Repos:** After you resolve Flipora's Git conflict/keystore and provide repository locations for the `11` `NOT_AUDITED` games (plus Play Console policy fix for `#17 Sniper: Shadow Protocol`), audit and integrate each one individually.
6. **`#2 Carrom Clash`:** Keep permanently untouched until separate migration approval.

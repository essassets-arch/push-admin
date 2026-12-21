# UNITY_FIREBASE_COMPATIBILITY_AUDIT.md
## Gate A — Read-Only Unity 6 & Firebase FID Compatibility Audit

- **Audit Date:** `2026-12-18`
- **Execution Gate:** **Gate A ONLY (100% Read-Only)**
- **Central Firebase Project (Verified Live):** `ESS-MULTIGAME-NOTIFICATIONS` (`ess-multigame-notifications`, Project Number / Sender ID `403886749307`, Primary Owner `emperorsmartsolutions@gmail.com`, `karanmack5356@gmail.com` = `Viewer` only, FCM HTTP v1 API **Enabled**)
- **Preservation Verification:** **`0` Unity project files modified**, **`0` Gradle/manifest files altered**, **`0` backend files modified**, **`0` real FCM messages sent**, **`Carrom Clash` untouched on `carrom-clash-c3efc`**.
- **Stop Condition:** This report completes **Gate A**. Execution stops here awaiting explicit approval before **Gate B (Reusable Unity Package in isolated workspace)**.

---

## 1. Executive Summary & Classification Rollup (All 17 Approved Games)

| Classification | Count | Games | Summary Reason |
| :--- | :-: | :--- | :--- |
| **`READY`** | **2** | **Block Grid Zen** *(Pilot)*, **The Snack & Ladder Multiplayer** | Unity `6000.3.29f1` + AndroidPlayer installed, exact Play Console package ID matches `ProjectSettings.asset`, clean Firebase slate, verified vault `google-services.json`, clean repo state for integration. |
| **`READY_WITH_CHANGES`** | **1** | **InkClash: Nonogram Duel** | Unity `6000.3.29f1` + exact package ID + verified vault config, **but** requires explicit coexistence wiring with existing `com.unity.mobile.notifications: 2.4.2`, `InkClashPushAndDeepLink.cs` (`emperor_duel_alerts` + `brand_notify.wav`), `InkClashBrandAudio.androidlib`, and `InkClashAndroidPostProcess.cs` (`callbackOrder = 50`). |
| **`MIGRATION_HOLD`** | **1** | **Carrom Clash** | Live Production on `carrom-clash-c3efc` (GA4 Property `570370143`, `carromclash://oauth` Google/Snapchat/Facebook login, `play-services-ads:23.6.0`, `unity-ads:4.22.0`, 10 active uncommitted local changes). **MUST NOT be modified during this rollout.** |
| **`BLOCKED`** | **13** | **FLIPORA** *(local repo defects)* + **12 games absent from local disk** (`Obsidrop`, `Tic Tac Toe`, `Chess Arena`, `Smack Sprint`, `Twist & Timber`, `Fruit Slash`, `Neon Ball Runner 3D`, `Brick Glide`, `Squad Breach`, `Apex Trail`, `Playzo Bowling`, `Sniper: Shadow Protocol`) | **FLIPORA** has an unresolved Git merge conflict (`UU ProjectSettings/ProjectSettings.asset`), Google Test AdMob App ID in manifest, missing local release keystore, and `minifyRelease = true`. The other **12 approved games** all have verified vault `google-services.json` files under `ess-multigame-notifications`, **but their Unity source repositories are not present on this local machine** (and 4 of them are Draft/Rejected on Play Console). |

### Explicitly Excluded / Out-of-Scope Applications (Verified Untouched)
- **`SlinkByte`** (`com.emperorsmartsolutions.slinkbyte`, local at `D:\projects\snakes\Snakes`, Unity `6000.3.29f1`): Previously registered in `ess-multigame-notifications` (`1:403886749307:android:7bfa85e55b0c276e96d4de`), **outside approved 17-game scope**, targeting disabled (`false`). Will NOT be integrated without separate approval.
- **`Ludo Vibe`** (local at `D:\LudoVibe`, Unity `6000.6.11f1` — `AndroidPlayer` **NOT installed**): Unregistered in Play Console & Firebase, Android package ID unset (`Standalone: com.DefaultCompany.2D-URP`). Excluded.
- **`AMAZING BRICKS`** (local at `D:\bricks`, Unity `6000.3.29f1`, `com.amazingbricks.game`): Separate package ID from Play Console's `Brick Glide` (`com.brickrush.game`); unregistered in Play Console & Firebase. Excluded.

---

## 2. Workstation Unity & Android Toolchain Audit

| Component | Verified Value | Compatibility Assessment |
| :--- | :--- | :--- |
| **Unity `6000.3.29f1`** | `D:\Unity\Editors\6000.3.29f1\Editor\Unity.exe` | **AndroidPlayer INSTALLED** — used by **all 5 local approved games**. |
| **Unity `6000.6.11f1`** | `D:\Unity\Editors\6000.6.11f1\Editor\Unity.exe` | **AndroidPlayer MISSING** (only used by excluded `Ludo Vibe`). |
| **Bundled Gradle (`6000.3.29f1`)** | **Gradle `9.3.1`** (`gradle-launcher-9.3.1.jar`) | Uses modern `plugins {}` DSL + `PREFER_SETTINGS` repository resolution. |
| **Bundled AGP (`6000.3.29f1`)** | **Android Gradle Plugin `9.1.1`** (`id 'com.android.application' version '9.1.1'`) | Strict AGP 9 DSL (legacy `proguard-android.txt` & old EDM4U `buildscript {}` injection break AGP 9). |
| **Android SDK (`C:\Android\Sdk`)** | Platforms `android-34`, `35`, `36`, `37` · Build-Tools `34.0.0`–`37.0.0` · JDK `17.0.10` | Fully compliant with Google Play API 35/36 targeting & 16KB page-size rules. |
| **Physical ADB Devices** | `adb devices` → **`0` devices attached** | **Action needed before Gate D physical QA:** connect at least 1 Android 13+ physical handset via USB Debugging (and 3 distinct handsets for multi-game physical QA). |

---

## 3. Complete 17-Game Compatibility Matrix

| # | Game | Exact Verified Android Package ID | Play Status | Local Unity Repo | Unity / AndroidPlayer | Firebase App ID (`ess-multigame-notifications`) & Vault Config | Current Targeting | Classification | Primary Blockers / Required Changes |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| 1 | **Obsidrop: Tower Smash 3D** | `com.obsidrop.game` | Production | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:d1ef977f7ab863a996d4de` · Vault OK (`6FE107C5…`) | Active in DB *(hold until QA)* | **`BLOCKED`** | Clone/provide Unity source repository path before Gate E. |
| 2 | **Carrom Clash** | `com.emperorsmartsolutions.carromclash` | Production | `D:\projects\admob100\unity\games\game_021_carrom_clash` | `6000.3.29f1` / YES | `1:403886749307:android:ee1e52da3229272296d4de` · Vault OK (`D1A24CD8…`) *(Live repo stays on `carrom-clash-c3efc`)* | **DISABLED (`false`)** | **`MIGRATION_HOLD`** | **DO NOT MODIFY.** Live `carrom-clash-c3efc` GA4 Analytics, `carromclash://oauth`, AdMob, Unity Ads, and 10 local uncommitted changes require separate migration audit & approval. |
| 3 | **Tic Tac Toe** | `com.emperorsmartsolutions.com.tictalctoe` | Production | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:16a2b18306e4620796d4de` · Vault OK (`4830FB27…`) | Active in DB *(hold until QA)* | **`BLOCKED`** | Clone/provide Unity source repository path. Preserve exact `tictalctoe` spelling. |
| 4 | **Chess Arena** | `com.emperorsmartsolutions.com` | Production | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:73ddd2fa3420a93996d4de` · Vault OK (`83683413…`) | Active in DB *(hold until QA)* | **`BLOCKED`** | Clone/provide Unity source repository path. Note prior downloaded external config (`chess-arena-b9391`) — inspect repo once cloned before replacing. |
| 5 | **Smack Sprint** | `com.smacksprint.runner` | Production | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:a85543acf553842596d4de` · Vault OK (`1F0A004F…`) | Active in DB *(hold until QA)* | **`BLOCKED`** | Clone/provide Unity source repository path. |
| 6 | **Twist & Timber** | `com.emperorsmartsolution.com` | Production | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:b481cc152a09bf6796d4de` · Vault OK (`BEBCE305…`) | Active in DB *(hold until QA)* | **`BLOCKED`** | Clone/provide Unity source repository path. Preserve exact singular `solution`. |
| 7 | **Fruit Slash** | `com.emperorsmartsolutions.fruitslash` | Production *(In review)* | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:c8543460fc942eee96d4de` · Vault OK (`09D8835B…`) | Active in DB *(hold until QA)* | **`BLOCKED`** | Clone/provide Unity source repository path. |
| 8 | **FLIPORA – Classic Card Game** | `com.aviralshukla.flipora` | Production | `D:\projects\admob100\Flipora` | `6000.3.29f1` / YES | `1:403886749307:android:2131a7b50011b61796d4de` · Vault OK (`C8672557…`) | Active in DB *(hold until QA)* | **`BLOCKED`** | **3 Local Repo Blockers:** (1) Unresolved Git merge conflict `UU ProjectSettings/ProjectSettings.asset` (blank Android package ID), (2) Google Test AdMob App ID (`3940256099942544~3347511713`) in manifest, (3) `minifyRelease = true` requires R8 `-keep` rules + missing local `Keystore/flipora-release.jks`. |
| 9 | **The Snack & Ladder Multiplayer** | `com.emperorsmartsolutions.snackandladdermultiplayer` | Production | `D:\Snakes and ladders\The Snack & Ladder` | `6000.3.29f1` / YES | `1:403886749307:android:1efc5c0c0117d12e96d4de` · Vault OK (`9641B3AD…`) | Active in DB *(hold until QA)* | **`READY`** | Clean Firebase slate, exact package ID verified, Netcode `2.14.0` + UGS `2.5.1`. Needs standard Android manifest/Gradle templates + preserve dirty `SnackGameFont SDF.asset`. |
| 10 | **Neon Ball Runner 3D** | `com.emperorsmartsolutions.neonballrunner` | Production | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:d2788a196ded220696d4de` · Vault OK (`6BD7C08A…`) | Active in DB *(hold until QA)* | **`BLOCKED`** | Clone/provide Unity source repository path. |
| 11 | **Block Grid Zen** *(APPROVED PILOT)* | `com.emperorsmartsolutions.block_grid_zen_offline` | Production | `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline` | `6000.3.29f1` / YES | `1:403886749307:android:84e86a26eebf5b0a96d4de` · Vault OK (`2BE7C519…`) | Active in DB *(Pilot target)* | **`READY`** | **Cleanest Pilot Candidate.** Clean Git subtree, verified Prod AdMob ID (`~8154172127`), clean Firebase slate, exact package ID. Preserve `BlockGridAndroidBuilder.ValidateAndroidManifestOrThrow()` guards & `usesCleartextTraffic="false"`. |
| 12 | **InkClash: Nonogram Duel** | `com.emperorsmartsolutions.nonogramduelstudio` | Production | `D:\projects\admob100\unity\games\game_001_nonogram_duel_studio` | `6000.3.29f1` / YES | `1:403886749307:android:23ab97e7aa02b11c96d4de` · Vault OK (`B325E558…`) | Active in DB *(hold until QA)* | **`READY_WITH_CHANGES`** | Must coexist cleanly with `com.unity.mobile.notifications: 2.4.2`, `InkClashPushAndDeepLink.cs` (`emperor_duel_alerts` + `brand_notify.wav`), `InkClashBrandAudio.androidlib` (`FileProvider`), and `InkClashAndroidPostProcess.cs` (`callbackOrder = 50`). |
| 13 | **Brick Glide** | `com.brickrush.game` | Production | **NOT ON DISK** *(Note: `D:\bricks` is `com.amazingbricks.game`)* | N/A (repo missing) | `1:403886749307:android:c55a7f0774f7afe596d4de` · Vault OK (`0F234308…`) | Active in DB *(hold until QA)* | **`BLOCKED`** | Clone/provide Unity source repository for `com.brickrush.game` (do NOT confuse with `D:\bricks`). |
| 14 | **Squad Breach: Bridge War 3D** | `com.emperorsmartsolutions.squadbreach` | Draft *(In review)* | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:7ff000f4ecd7318496d4de` · Vault OK (`0C3CF0C1…`) | **DISABLED (`false`)** | **`BLOCKED`** | Repo not on local disk + Play Console Draft status (keep targeting disabled). |
| 15 | **Apex Trail** | `com.emperorsmartsolutions.apextrail` | Draft *(In review)* | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:e720b21da1eb415696d4de` · Vault OK (`EBBDCC05…`) | **DISABLED (`false`)** | **`BLOCKED`** | Repo not on local disk + Play Console Draft status (keep targeting disabled). |
| 16 | **Playzo Bowling** | `com.emperorsmartsolutions.playzobowling` | Draft *(In review)* | **NOT ON DISK** *(Hub trace `D:\Playzo\My project` deleted)* | N/A (repo missing) | `1:403886749307:android:aa0a857e2af1a4d796d4de` · Vault OK (`068F54A1…`) | **DISABLED (`false`)** | **`BLOCKED`** | Restore/clone Unity repo + Play Console Draft status (keep targeting disabled). |
| 17 | **Sniper: Shadow Protocol** | `com.emperorsmartsolutions.shadowprotocol` | Draft *(Rejected — 3 policy issues)* | **NOT ON DISK** | N/A (repo missing) | `1:403886749307:android:9e849c067004847296d4de` · Vault OK (`99EBB41C…`) | **DISABLED (`false`)** | **`BLOCKED`** | Repo not on local disk + Play Console Rejected status (keep targeting disabled). |

> **Backend Targeting Safeguard Note:** Section 13 of the Master Prompt specifies that *no game should be activated for production campaigns merely because Firebase registration succeeded — a game becomes eligible only after its integration, security, and physical QA pass with explicit approval.* Currently, our local dev seed enabled `targetingEnabled = true` on the 12 published games (`carrom_clash` + 5 draft/rejected games are `false`). During **Gate C**, we recommend defaulting unintegrated games to `integration_status = NOT_INTEGRATED` and gating campaign targeting so only explicitly QA-approved games can receive production campaigns!

---

## 4. Detailed Read-Only Technical Audit of the 5 Local Approved Unity Projects

### 4.1 Block Grid Zen — Pilot Game (`READY`)
- **Workspace Path:** `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline`
- **Git Status:** Branch `main` (`cf8b2b0`), **`0` dirty files inside `game_011_block_grid_zen_offline`** (all 10 dirty files in `admob100` are inside `game_021_carrom_clash` and root `docs/` — will remain strictly untouched!).
- **Unity & Android Settings:** `6000.3.29f1` (AndroidPlayer installed, Gradle `9.3.1`, AGP `9.1.1`) · Package ID `com.emperorsmartsolutions.block_grid_zen_offline` · Version `1.1.1` (`versionCode 3`, `ProjectSettings.asset` shows `bundleVersion: 1.0` until `BlockGridAndroidBuilder` applies `BlockGridBuildConfig.AndroidVersionName = "1.1.1"`) · Min SDK `25` · Target SDK `Auto (0)` (resolves to API 35/36) · IL2CPP `ARMv7 + ARM64` (mask `3`).
- **Existing Firebase / Notifications:** **`NONE`** (zero `google-services.json`, zero `POST_NOTIFICATIONS`, zero notification handlers).
- **Existing Monetization & Plugins:**
  - `Packages/manifest.json`: `com.emperorsmartsolutions.core` (local UPM package containing `EssAdMobBridge.java` + `DailyNotificationScheduler.cs` pure C# helper).
  - `mainTemplate.gradle`: `com.google.android.gms:play-services-ads:23.6.0`, `com.google.android.ump:user-messaging-platform:3.1.0`.
  - `AndroidManifest.xml`: `UnityPlayerGameActivity` (`singleTask`), `usesCleartextTraffic="false"`, Production AdMob App ID `ca-app-pub-9661048212416719~8154172127` + `OPTIMIZE_INITIALIZATION` + `OPTIMIZE_AD_LOADING`.
  - **Missing templates (Unity defaults currently used):** `baseProjectTemplate.gradle`, `launcherTemplate.gradle`, `settingsTemplate.gradle`, `proguard-user.txt`.
- **Signing & Build Guards (`BlockGridAndroidBuilder.cs`):**
  - Upload keystore injected strictly from env vars (`BLOCKGRID_KEYSTORE_PATH`, `BLOCKGRID_KEYSTORE_PASS`, `BLOCKGRID_KEY_ALIAS`, `BLOCKGRID_KEY_PASS`) for release AAB; debug/dev APK builds cleanly without custom keystore (`useCustomKeystore = false`).
  - `ValidateAndroidManifestOrThrow()` strictly enforces: `UnityPlayerGameActivity`, `BaseUnityGameActivityTheme`, `android.app.lib_name=game`, `unityplayer.UnityActivity`, `hardwareAccelerated="true"`, Production AdMob App ID `~8154172127`, and zero Google Test AdMob ID.
- **Vault Config Verified:** `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\block_grid_zen\google-services.json` (`SHA-256: 2BE7C5191FA14C52CEF6759E8F437BF1867966AE9D4252191FEC492178ED05CB`).

### 4.2 InkClash: Nonogram Duel (`READY_WITH_CHANGES`)
- **Workspace Path:** `D:\projects\admob100\unity\games\game_001_nonogram_duel_studio`
- **Git Status:** Branch `main` (`cf8b2b0`), `0` dirty files inside `game_001_nonogram_duel_studio`.
- **Unity & Android Settings:** `6000.3.29f1` · Package ID `com.emperorsmartsolutions.nonogramduelstudio` · `versionCode 7` · Min SDK `25` · Target SDK `Auto` · IL2CPP `ARMv7 + ARM64`.
- **Existing Firebase / Notifications / Deep Links:**
  - Zero Firebase config.
  - Uses `com.unity.mobile.notifications: 2.4.2` (local notifications only), `InkClashPushAndDeepLink.cs` (creates channel `emperor_duel_alerts` with raw resource `brand_notify.wav` in `InkClashBrandAudio.androidlib`), `FileProvider` (`${applicationId}.inkclash.fileprovider`), and `InkClashAndroidPostProcess.cs` (`IPostGenerateGradleAndroidProject`, `callbackOrder = 50`) injecting `https://nonogram.emperorsmartsolutions.com/r`, `/room`, and `inkclash://`.
- **Existing Monetization & Guards:** `play-services-ads:23.6.0`, `user-messaging-platform:3.1.0`, Production AdMob App ID `ca-app-pub-9661048212416719~1335674414`, `usesCleartextTraffic="false"`, `NonogramAndroidBuilder.ValidateAndroidManifestOrThrow()`.
- **Required Coexistence Changes (Gate E):** SDK post-processor MUST run at a distinct `callbackOrder` (e.g., `30`) without clobbering `InkClashAndroidPostProcess` (`50`), MUST reuse/preserve channel `emperor_duel_alerts`, and MUST route non-push `inkclash://room/` links cleanly to `InkClashPushAndDeepLink`.

### 4.3 The Snack & Ladder Multiplayer (`READY`)
- **Workspace Path:** `D:\Snakes and ladders\The Snack & Ladder`
- **Git Status:** Branch `main` (`b5d1669`), 1 dirty file (`Assets/Resources/Fonts/SnackGameFont SDF.asset` — must be preserved).
- **Unity & Android Settings:** `6000.3.29f1` · Package ID `com.emperorsmartsolutions.snackandladdermultiplayer` · `1.0` / `versionCode 1` · Min SDK `25` · Target SDK `Auto` · IL2CPP `ARM64` (`TARGET_ARCH_MASK=2`).
- **Existing Plugins / Monetization / Firebase:** Zero custom files in `Assets/Plugins/Android/` (Unity defaults), zero AdMob/Unity Ads, zero Firebase, zero notifications. Uses `com.unity.netcode.gameobjects: 2.14.0` + `com.unity.services.multiplayer: 2.5.1`. `SnackProjectBuilder.cs` handles deterministic APK builds.
- **Vault Config Verified:** `SHA-256: 9641B3ADB881410B2DE4FB251FECACA1CE86093DEEA0D06738A76813FE815A19`.

### 4.4 FLIPORA – Classic Card Game (`BLOCKED`)
- **Workspace Path:** `D:\projects\admob100\Flipora`
- **Git Status:** Branch `main` (`4e8eef6`), **10 dirty files including UNRESOLVED MERGE CONFLICT `UU ProjectSettings/ProjectSettings.asset`!**
- **Unity & Android Settings:** `6000.3.29f1` · `Android` package ID corrupted/unset due to merge conflict (`ANDROID_PKG_IN_SETTINGS=1`) — Play Console Production canonical ID is `com.aviralshukla.flipora` · Min SDK `25` · Target SDK `Auto` · `ARM64`.
- **Existing Plugins / Monetization / Build:** `com.emperorsmartsolutions.core`, `play-services-ads:23.6.0`, `user-messaging-platform:3.1.0`, `usesCleartextTraffic="false"`, **Google TEST AdMob App ID** (`ca-app-pub-3940256099942544~3347511713`) in `AndroidManifest.xml`, `PlayStoreBuildHelper.cs` sets **`minifyRelease = true`** (R8 requires `-keep` rules for Java bridge + Firebase classes!) and references absent local keystore `Keystore/flipora-release.jks`.
- **Required Unblock Steps Before Gate E:** Resolve Git conflict in `ProjectSettings/ProjectSettings.asset` locking `com.aviralshukla.flipora`, keep test/prod AdMob policy explicit, and verify R8 ProGuard keep rules.

### 4.5 Carrom Clash (`MIGRATION_HOLD` — STRICTLY PROTECTED)
- **Workspace Path:** `D:\projects\admob100\unity\games\game_021_carrom_clash`
- **Git Status:** 10 active uncommitted files in `admob100` (must remain untouched).
- **Live Firebase Config (PRESERVED):** `Assets/Plugins/Android/google-services.json` → **`carrom-clash-c3efc`** (`1:861368550885:android:c69f0b3bfee30832935b0c`, `SHA-256: 6ED643AC7F23C51F746C6BD79B6560497774C3521DFDD550FA3B8E578D5CCF3D`), backed up in `C:\Users\SYSTEM3\.ess-vault\carrom_google-services.json`.
- **Preserved Production Stack:** `baseProjectTemplate.gradle` (`AGP 9.1.1` + `google-services:4.6.0`), `launcherTemplate.gradle` + `mainTemplate.gradle` (`firebase-bom:35.3.0` + `firebase-analytics`, `play-services-ads:23.6.0`, `user-messaging-platform:3.1.0`, `unity-ads:4.22.0`, `androidx.credentials:1.3.0`, `googleid:1.1.1`), `CarromFirebaseAnalyticsBridge.java`, `CarromGoogleAuthBridge.java`, `CarromAdMobBridge.java`, `carromclash://oauth` intent-filter, `proguard-user.txt`, `CarromAndroidBuilder.ValidateFirebaseConfigOrThrow()`.
- **Hold Rule:** Zero changes to `Carrom Clash` until a dedicated migration audit & GA4 cutover approval is granted.

---

## 5. Critical Firebase FID Architecture & SDK Compatibility Analysis (Live 2026 Verification)

Verified against live 2026 Firebase official documentation and npm registry:

### 5.1 Unity & Android FID Registration Compatibility (`6000.3.29f1` + Gradle `9.3.1` + AGP `9.1.1`)
- **Mandatory Manifest Flag (Android):**
  ```xml
  <meta-data
      android:name="firebase_messaging_installation_id_enabled"
      android:value="true" />
  ```
  *Critical Behavior:* Enabling this flag disables legacy `getToken()` calls app-wide (calling `getToken()` throws an API-disabled exception). Our integration will use **strictly FID registration** with zero legacy token calls.
- **Two Verified FID Provider Paths (Supported Cleanly via `IESSPushProvider` Adapter Architecture):**
  1. **Official Firebase Unity SDK `v14.3.0` (Dec 2026 release):**
     - Supports Unity 6, Gradle 9, AGP 9, and Android BoM `35.3.0`; **removes legacy Python `google-services.json` scripts** (Editor parses JSON natively).
     - Exposes `FirebaseMessaging.RegistrationReceived` (`RegistrationReceivedEventArgs.InstallationId`), `FirebaseMessaging.RegisterAsync()`, `FirebaseMessaging.MessageReceived`, and `FirebaseMessaging.UnregistrationReceived`.
     - **Risk on AGP `9.1.1`:** Bundled External Dependency Manager for Unity (EDM4U) can conflict with AGP `9.1.1` `plugins {}` / `PREFER_SETTINGS` unless locked in custom-template / manual-Gradle mode, and adds C++ `.so` libs (~4–8 MB per ABI).
  2. **Native Android Firebase BoM `35.3.0` + `firebase-messaging` FID Bridge (`ESSAndroidNotificationBridge.java`):**
     - Identical Gradle plugin pattern (`com.google.gms.google-services:4.6.0` + `firebase-bom:35.3.0`) already **proven compiling cleanly on Unity `6000.3.29f1` + Gradle `9.3.1` + AGP `9.1.1`** in this studio.
     - Implements Android's official FID messaging APIs directly: `FirebaseMessaging.getInstance().register()` and `FirebaseMessagingService.onRegistered(String installationId)` + `onMessageReceived(RemoteMessage)` + `onDeletedMessages()` + `UnityPlayerGameActivity` cold-start Intent extra capture + `POST_NOTIFICATIONS` + notification channel creation.
     - Zero EDM4U conflicts, zero extra C++ `.so` binaries (100% 16KB page-size safe), ~300 KB footprint, and full R8 `-keep` rules included.
  - **Recommended Gate B Design:** Implement `Packages/com.ess.multigame-notifications/` with the **Adapter Pattern (`IESSPushProvider`)** providing **BOTH**:
    - `AndroidNativeFidPushProvider` (default active provider on Android using `firebase-bom:35.3.0` + `firebase-messaging` FID APIs — works immediately without requiring `.unitypackage` tarball download or EDM4U conflicts), **AND**
    - `FirebaseUnitySdkFidPushProvider` (guarded by `#if ESS_FIREBASE_UNITY_SDK`, implementing `FirebaseMessaging.RegistrationReceived` / `RegisterAsync()` / `UnregistrationReceived` / `MessageReceived` verbatim for projects importing official Firebase Unity SDK `v14.3.0` UPM tarballs!).

### 5.2 Backend (`D:\push-admin\apps\api`) Compatibility Gaps Discovered for Gate C
Inspecting the existing Phase 2 backend (`apps/api`) against Sections 4, 9, 10, and 12 of the Master Implementation Prompt revealed **3 mandatory Gate C upgrades** (zero breaking changes, 100% additive):

| Gap # | Current Phase 2 State | Required Gate C Upgrade | Impact |
| :-: | :--- | :--- | :--- |
| **1. `firebase-admin` FID Support** | Installed: **`firebase-admin 13.10.0`** — verified `.d.ts` has **NO `fid` / `fids` targeting support** (`tokens` only). | Upgrade to **`firebase-admin ^14.7.0`** (Node 22+ native — matches workstation Node `22.23.5`) using modular `firebase-admin/app` + `firebase-admin/messaging` with `getMessaging().send({ fid })` and `getMessaging().sendEachForMulticast({ fids })` (`FidMulticastMessage`). | **REQUIRED for FID delivery** |
| **2. Prisma Schema FID & Lifecycle Fields** | `device_installations` currently stores `fcm_token`, `fcm_token_hash`, `fcm_token_masked`, `token_status`; `games` lacks Play Console / integration verification status columns. | Additive SQL migration adding `identifier_type` (`FID` \| `LEGACY_FCM_TOKEN`), `firebase_installation_id` (unique per `game_id`), `firebase_installation_id_hash`, `firebase_installation_id_masked`, `first_registered_at`, `last_notification_at`, `unregistered_at` on `device_installations`, plus `play_console_status`, `integration_status`, `last_verified_at` on `games`. Preserve existing columns for zero-downtime compatibility. | **REQUIRED (Additive only)** |
| **3. Zero Permanent HMAC Secret in APK (Section 9 Security)** | Current Unity registration endpoints use `game_sdk_keys` static per-game HMAC-SHA256 secrets (`GameHmacGuard`). | Keep HMAC-SHA256 request signing **backed by ephemeral per-installation session secrets issued ONLY after Play Integrity / Firebase App Check attestation** (never embedding a permanent server HMAC secret inside release APKs!), plus a strictly non-production QA attestation mode for Development APK pilot builds. | **REQUIRED for Release APK Security** |

### 5.3 Gate D Physical Device Networking Prerequisite
- `Block Grid Zen` enforces `android:usesCleartextTraffic="false"` in `AndroidManifest.xml`.
- For physical Android QA against the local backend during Gate D, either:
  - Expose local backend over a valid **HTTPS** endpoint (staging/tunnel), **OR**
  - Use a strictly **`Development` build-only** `network_security_config` (excluded from Release AAB builds and verified by `ValidateAndroidManifestOrThrow()`).

---

## 6. Gate A Stop Condition — Decisions Requested Before Gate B

No Unity repository files or backend code were modified during Gate A. Before proceeding to **Gate B (Reusable Unity Package `Packages/com.ess.multigame-notifications/` in isolated `D:\push-admin` workspace)**, please confirm:

1. **Proceed with Gate B (`Packages/com.ess.multigame-notifications/`)** using the dual-adapter `IESSPushProvider` architecture (**Native Android `firebase-bom:35.3.0` FID bridge** as default AGP `9.1.1`-safe provider + **`FirebaseUnitySdkFidPushProvider`** ready for official Firebase Unity SDK `v14.3.0`)? *(Or do you want `v14.3.0` UPM tarballs downloaded and bundled as the sole provider on `Block Grid Zen`?)*
2. **Proceed with Gate C immediately after Gate B** to upgrade `apps/api` to **`firebase-admin ^14.7.0`** (`fid`/`fids` multicast), apply the additive FID Prisma migration, and add App Check / Play Integrity attestation for zero embedded APK secrets?
3. **For the 12 off-disk games + FLIPORA (Gate E later):** Acknowledge that only `Block Grid Zen` (Pilot), `The Snack & Ladder Multiplayer`, and `InkClash` are currently unblocked locally (`Carrom Clash` stays on `MIGRATION_HOLD`), and provide local clone paths / Git remotes for the remaining 12 games when ready for Gate E.

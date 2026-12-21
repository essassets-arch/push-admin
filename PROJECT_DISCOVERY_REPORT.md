# PHASE 0 — READ-ONLY DISCOVERY & COMPATIBILITY AUDIT REPORT
## ESS Multi-Game Push Notification Center

- **Audit Date:** `2026-12-18`
- **Workspace Inspected:** `D:\push-admin` (target repo — currently empty) + full read-only scan of `D:\`, `C:\Users\SYSTEM3\`, Unity Hub `hub.db`, `D:\projects\admob100\`, `D:\Unity\Editors\`, `C:\Android\Sdk\`, local services, **AND live read-only inspection of Google Play Console (`Emperor Smart Solutions`, Account ID `5145311255474142610`) + Firebase Console across both signed-in Google accounts (`karanmack5356@gmail.com` & `emperorsmartsolutions@gmail.com`)**
- **Audit Mode:** **100% Read-Only** — zero existing game files, Unity settings, manifests, Gradle files, keystores, consoles, or infrastructure configs were modified
- **Status:** **COMPLETE — REQUIRES CLARIFICATION ON TARGET 10-GAME SELECTION & ACCOUNT/ARCHITECTURE CHOICES BEFORE PHASE 1 BLUEPRINT**

---

## 1. Executive Summary & Critical Findings

| Check Area | Observed Reality | Severity / Gate Impact |
| :--- | :--- | :--- |
| **Live Play Console vs. Local Disk Games** | **Google Play Console (`Emperor Smart Solutions`) contains 29 apps total — 18 active/draft Android games** (plus 1 deleted `com.emperorsmartsolutions.flipora` and 10 non-game apps). **Locally on disk, 8 Unity projects exist**, of which **6 match Play Console games** (`Carrom Clash`, `InkClash`, `Block Grid Zen`, `FLIPORA`, `The Snack & Ladder Multiplayer`, `SlinkByte`) and **2 are not yet in Play Console** (`Ludo Vibe`, `AMAZING BRICKS`). **Playzo Bowling** (`com.emperorsmartsolutions.playzobowling`) IS live in Play Console (Draft / in review) with a removed Unity Hub trace (`D:\Playzo\My project`), while **`Piano Master`** and **`Archery Master 3D`** exist **neither in Play Console nor on local disk**. | **BLOCKER (Scope)** — Select the exact 10 target games from the verified Play Console + local roster and provide repo paths for any games not currently cloned locally |
| **Flipora & Ludo Vibe Package IDs Resolved/Flagged** | **FLIPORA – Classic Card Game** canonical Production Play Console Package ID is **verified live as `com.aviralshukla.flipora`** (`com.emperorsmartsolutions.flipora` is **Deleted** in Play Console; local `Flipora/ProjectSettings.asset` is blank and needs alignment without changing the Play Store ID). **Ludo Vibe** (`D:\LudoVibe`) is NOT yet in Play Console and has **no Android `applicationIdentifier`** (`Standalone: com.DefaultCompany.2D-URP`). Note also **`AMAZING BRICKS`** (`com.amazingbricks.game` on `D:\bricks`) differs from Play Console's **`Brick Glide`** (`com.brickrush.game`). | **BLOCKER (Firebase)** — Confirm Ludo Vibe's target package ID and verify whether `D:\bricks` is separate from `Brick Glide` (`com.brickrush.game`) |
| **Unity Editor Versions & Missing Android Module** | 7 local Unity games run **`6000.3.29f1`** (AndroidPlayer installed: Gradle `9.3.1`, AGP `9.1.1`, SDK `34–37`). `Ludo Vibe` runs **`6000.6.11f1`**, whose **`AndroidPlayer` playback engine is NOT installed** on this PC. | **HIGH** — Install Android Build Support for `6000.6.11f1` before Phase 4/6 Ludo builds |
| **Live Firebase Console Across Both Google Accounts** | Across **both** `emperorsmartsolutions@gmail.com` and `karanmack5356@gmail.com`, **ONLY ONE Android app is registered in Firebase**: **`Carrom Clash`** (`com.emperorsmartsolutions.carromclash`) inside `carrom-clash-c3efc` (`emperorsmartsolutions@gmail.com`, Spark plan, linked to GA4 Property `570370143`). `Tic Tac Toe` (`rare-basis-517411-t4`, `karanmack5356@gmail.com`) has **0 apps registered**. `flipora-c5eac` and `chess-arena-b9391` (`Downloads/google-services*.json`) belong to external developer accounts (e.g., `jonthedon0706@gmail.com` / `aviralshukla`) not signed into the inspected profiles. | **HIGH** — Choose owning Google account for the new unified `ESS-MULTIGAME-NOTIFICATIONS` project (recommend `emperorsmartsolutions@gmail.com` + `karanmack5356@gmail.com` as Owner) and approve `Carrom Clash` GA4 migration/backup |
| **AGP `9.1.1` / Gradle `9.3.1` & 16KB Compliance** | Unity `6000.3.29f1` uses **AGP `9.1.1`** + **Gradle `9.3.1`** (`PREFER_SETTINGS` + `plugins {}` DSL). Legacy EDM4U Gradle injection breaks AGP `9.1.1`. Carrom Clash already proved native **`com.google.gms.google-services:4.6.0` + `firebase-bom:35.3.0`** + `IPostGenerateGradleAndroidProject` works cleanly with zero 16KB `.so` issues. | **HIGH (Architecture)** — Prefer native Gradle FCM bridge (`firebase-messaging` via BoM `35.3.0`) or validate Firebase Unity SDK `v14.3.0` on pilot game |
| **Existing Notification & Deep-Link Handlers** | `InkClash` ships `com.unity.mobile.notifications: 2.4.2`, `InkClashPushAndDeepLink.cs` (`emperor_duel_alerts` channel + `brand_notify` sound), and `InkClashAndroidPostProcess.cs` (`inkclash://` + App Links). `Carrom Clash` ships `com.unity.mobile.notifications: 2.4.2` + `carromclash://oauth`. **Zero games declare `POST_NOTIFICATIONS` permission yet.** | **MEDIUM** — New SDK must coexist with existing `InkClash` channels/post-processor and `Carrom Clash` OAuth deep links |
| **Existing Backend & Infrastructure** | `D:\push-admin` is empty. `ess-platform-core-api` has only an in-memory Push Studio stub (zero FCM Admin calls, zero Prisma tables, zero BullMQ). AWS Sydney EC2 (`13.54.107.62`, `t4g.small` 2 GB RAM) runs Redis with **`allkeys-lru`**, which is **unsafe for BullMQ** (requires `noeviction`). Meanwhile, ESS already operates a live Contabo/central Docker host (35 containers visible in Dozzle `logs.emperorsmartsolutions.com`, Uptime Kuma `status.emperorsmartsolutions.com`, Grafana/Prometheus `monitor.emperorsmartsolutions.com`, EmperorControl `emperorcontrol.emperorsmartsolutions.com`). | **HIGH (Infra)** — Deploy dedicated BullMQ-safe Redis (`noeviction`) + PostgreSQL schema on approved host (Contabo VPS vs upgraded AWS EC2) |

---

## 2. Discovered Local Unity Game Workspaces (8 Projects on Disk)

Every Unity project discovered across `D:\` and `C:\Users\SYSTEM3\` (verified via `ProjectSettings/ProjectVersion.txt`, `ProjectSettings/ProjectSettings.asset`, `Packages/manifest.json`, and Editor build scripts):

| # | Product Name (Game ID) | Workspace Path | Unity Version | Verified Android Package ID | Version / Code | Min / Target SDK | Backend / Arch | Custom Keystore Config | Git Remote |
| :-: | :--- | :--- | :--- | :--- | :---: | :---: | :--- | :--- | :--- |
| 1 | **Ludo Vibe** | `D:\LudoVibe` | `6000.6.11f1` ⚠️ *No AndroidPlayer* | ⚠️ **UNSET for Android** (`Standalone: com.DefaultCompany.2D-URP`; `companyName: LudoVibeStudio`) | `1.0` / `1` | `26` / `Auto (0)` | IL2CPP / ARM64 | None (`useCustomKeystore: 0`) | `github.com/Kran19/LudoVibe.git` |
| 2 | **Carrom Clash** (`carrom_clash_021`) | `D:\projects\admob100\unity\games\game_021_carrom_clash` | `6000.3.29f1` | `com.emperorsmartsolutions.carromclash` | `1.0.16` / `17` | `25` / `Auto (0)` | IL2CPP / ARMv7 + ARM64 | `C:\Users\SYSTEM3\.ess-vault\carrom_clash_upload.jks` (`carrom_upload`, env-injected) | Part of `admob100` (`essassets-arch/admob100`) |
| 3 | **InkClash** (`inkclash_001`) | `D:\projects\admob100\unity\games\game_001_nonogram_duel_studio` | `6000.3.29f1` | `com.emperorsmartsolutions.nonogramduelstudio` | `2.2.2` / `7` | `25` / `Auto (0)` | IL2CPP / ARMv7 + ARM64 | `C:\Users\SYSTEM3\.ess-vault\nonogram_upload.jks` (`nonogram_upload`, env-injected) | Part of `admob100` |
| 4 | **Block Grid Zen** (`block_grid_011`) | `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline` | `6000.3.29f1` | `com.emperorsmartsolutions.block_grid_zen_offline` | `1.1.1` / `3` | `25` / `Auto (0)` | IL2CPP / ARMv7 + ARM64 | `C:\Users\SYSTEM3\.ess-vault\blockgrid_upload.jks` (`blockgrid_upload`, env-injected) | Part of `admob100` |
| 5 | **Flipora** (`flipora_022`) | `D:\projects\admob100\Flipora` | `6000.3.29f1` | ⚠️ **UNSET in ProjectSettings** (`applicationIdentifier: {}`); `Downloads/google-services.json` uses **`com.aviralshukla.flipora`** | `1.0` / `1` | `25` / `Auto (0)` | Default (unset `{}`) / ARM64 | `PlayStoreBuildHelper.cs` references `Keystore/flipora-release.jks` (`flipora_release`) — file absent locally | `github.com/aviralshukla2612-png/Flipora.git` |
| 6 | **AMAZING BRICKS** | `D:\bricks` | `6000.3.29f1` | `com.amazingbricks.game` | `1.0.0` / `1` | `25` / `Auto (0)` | IL2CPP / ARMv7 + ARM64 | None (`useCustomKeystore: 0`) | `github.com/Kran19/bricks.git` |
| 7 | **SlinkByte** (Snakes / Coilbound) | `D:\projects\snakes\Snakes` | `6000.3.29f1` | `com.emperorsmartsolutions.slinkbyte` | `1.0.0` / `1` | `25` / `35` | IL2CPP / ARM64 | `d:/projects/snakes/Snakes/Builds/Keys/slinkbyte-upload.keystore` (`slinkbyte`, env-injected) | Local / Coilbound repo |
| 8 | **The Snack & Ladder Multiplayer** | `D:\Snakes and ladders\The Snack & Ladder` | `6000.3.29f1` | `com.emperorsmartsolutions.snackandladdermultiplayer` | `1.0.0` / `1` | `25` / `Auto (0)` | IL2CPP / ARM64 | `D:/Snakes and ladders/Keys/snack_upload.keystore` (`snack_upload`, dynamically injected by `SnackProjectBuilder`) | Local repo |

---

## 3. Live Google Play Console Games Registry & Gap Reconciliation

Verified directly (read-only) from **Google Play Console** (`Emperor Smart Solutions`, Organization Account ID `5145311255474142610`, signed in as `karanmack5356@gmail.com`). Out of **29 total Play Console apps**, **18 are active/draft Android games** (plus 1 deleted Flipora duplicate and 10 non-game business/utility apps):

| # | Live Play Console Game Name | Exact Verified Android Package ID | Play Status | Local Unity Repo? | Important Package ID / Repo Notes |
| :-: | :--- | :--- | :--- | :---: | :--- |
| 1 | **Carrom Clash** | `com.emperorsmartsolutions.carromclash` | Production | **YES** (`D:\projects\admob100\unity\games\game_021_carrom_clash`) | Only game registered in Firebase (`carrom-clash-c3efc`) |
| 2 | **InkClash: Nonogram Duel** | `com.emperorsmartsolutions.nonogramduelstudio` | Production | **YES** (`D:\projects\admob100\unity\games\game_001_nonogram_duel_studio`) | Has local notifications (`2.4.2`) + `inkclash://` deep links |
| 3 | **Block Grid Zen** | `com.emperorsmartsolutions.block_grid_zen_offline` | Production | **YES** (`D:\projects\admob100\unity\games\game_011_block_grid_zen_offline`) | Clean slate for Firebase |
| 4 | **FLIPORA – Classic Card Game** | `com.aviralshukla.flipora` | Production | **YES** (`D:\projects\admob100\Flipora`) | **Canonical live ID confirmed!** (`com.emperorsmartsolutions.flipora` is **Deleted** in Play Console; local `ProjectSettings.asset` is blank) |
| 5 | **The Snack & Ladder Multiplayer** | `com.emperorsmartsolutions.snackandladdermultiplayer` | Production | **YES** (`D:\Snakes and ladders\The Snack & Ladder`) | Exact spelling `snackandladdermultiplayer` verified |
| 6 | **SlinkByte** | `com.emperorsmartsolutions.slinkbyte` | Draft (`Dec 18, 2026`) | **YES** (`D:\projects\snakes\Snakes`) | Clean slate for Firebase |
| 7 | **Playzo Bowling** | `com.emperorsmartsolutions.playzobowling` | Draft *(Changes in review)* | **NO** *(Hub trace `D:\Playzo\My project` missing)* | **Exact Play Console ID verified!** Repo needs to be cloned/restored |
| 8 | **Obsidrop: Tower Smash 3D** | `com.obsidrop.game` | Production | **NO** | Not on local disk |
| 9 | **Tic Tac Toe** | `com.emperorsmartsolutions.com.tictalctoe` | Production | **NO** | ⚠️ Note exact Play ID has `.com.` + spelling `tictalctoe`! Empty Firebase project `rare-basis-517411-t4` exists |
| 10 | **Chess Arena** | `com.emperorsmartsolutions.com` | Production | **NO** | Matches `Downloads/google-services (6).json` (`chess-arena-b9391`) |
| 11 | **Smack Sprint** | `com.smacksprint.runner` | Production | **NO** | Not on local disk |
| 12 | **Twist & Timber** | `com.emperorsmartsolution.com` | Production | **NO** | ⚠️ Note singular `solution`! |
| 13 | **Fruit Slash** | `com.emperorsmartsolutions.fruitslash` | Production *(Changes in review)* | **NO** | Not on local disk |
| 14 | **Neon Ball Runner 3D** | `com.emperorsmartsolutions.neonballrunner` | Production | **NO** | Not on local disk |
| 15 | **Brick Glide** | `com.brickrush.game` | Production | **NO** *(See note)* | ⚠️ Local `D:\bricks` is `AMAZING BRICKS` (`com.amazingbricks.game`) — different package ID from `com.brickrush.game`! |
| 16 | **Apex Trail** | `com.emperorsmartsolutions.apextrail` | Draft *(Changes in review)* | **NO** | Not on local disk |
| 17 | **Squad Breach: Bridge War 3D** | `com.emperorsmartsolutions.squadbreach` | Draft *(Changes in review)* | **NO** | Not on local disk |
| 18 | **Sniper: Shadow Protocol** | `com.emperorsmartsolutions.shadowprotocol` | Draft *(App rejected — 3 policy issues)* | **NO** | Not on local disk |

### Additional Reconciliation Notes
1. **Local Unity Games NOT Yet in Play Console (2 games):**
   - **Ludo Vibe** (`D:\LudoVibe`, Unity `6000.6.11f1`) — Android package ID unset (`Standalone: com.DefaultCompany.2D-URP`).
   - **AMAZING BRICKS** (`D:\bricks`, Unity `6000.3.29f1`, `com.amazingbricks.game`) — not listed in Play Console (confirm if distinct from `Brick Glide` `com.brickrush.game`).
2. **Prompt Example Titles Absent Everywhere (2 games):**
   - **Piano Master** and **Archery Master 3D** exist **neither in Play Console (`Emperor Smart Solutions`) nor on local disk**.
3. **Non-Game Apps in Play Console (10 apps — Excluded from Unity Game Scope unless requested):**
   - `Mandap Builder` (`com.emperorsmartsolutionsmandap`), `All Gujarat Vankar Samaj` (`com.emperorsmartsolutions`), `PulseDM: Creator Auto DM` (`com.emperorsmartsolutions.pulsedm`), `Rudra PG` (`com.emperorsmartsolutions.rudrapg`), `Gujju Scholar` (`com.emperorsmartsolutions.gujjuscholar`), `YOU ARE MINE: Invitation Maker` (`youaremine.com`), `Saving Challenge` (`com.savingchallenge.saving_challenge`), `Penta pure` (`com.pentapure.admin`), `Debt Tracker` (`com.offline.debttracker.debt_tracker`), `Daily Cashbook` (`com.emperorsmartsolutions.dailycashbook`).

> **Action Required Before Phase 1:** Confirm which **exact 10 games** from the verified list above form the Wave-1 target roster (and where source repos live for any selected games not currently on `D:\`).

---

## 4. Existing Firebase Integrations & Conflict Analysis (Live Console + Local Files)

### 4.1 Live Firebase Console Audit (Both Signed-In Google Accounts)
| Google Account | Firebase Project Name | Project ID | Project Number | Plan | Registered Android Apps | Other Apps / Notes |
| :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| **`emperorsmartsolutions@gmail.com`** | **Carrom Clash** | `carrom-clash-c3efc` | `861368550885` | Spark | **`com.emperorsmartsolutions.carromclash`** (`1:861368550885:android:c69f0b3bfee30832935b0c`) | **LIVE IN PRODUCTION** (GA4 Property `570370143` / Stream `16562091711`). Also holds AdMob, GCP, Analytics. |
| **`emperorsmartsolutions@gmail.com`** | Forex-autopanel | `forex-autopanel` | `478611403362` | Spark | None (`0`) | Non-game |
| **`karanmack5356@gmail.com`** | **Tic Tac Toe** | `rare-basis-517411-t4` | `232455102232` | Spark | **None (`0`)** | Empty project under `karanmack5356-org` |
| **`karanmack5356@gmail.com`** | DR KINJAL / Vardaan / admafia-marketing | `dr-kinjal`, `vardaan-a664f`, `admafia-marketing` | — | Spark | None (`0`) | Web apps only (non-game). Also holds **pending Owner invite** for `carrom-clash-c3efc` from `jonthedon0706@gmail.com`. |

### 4.2 External / Downloaded Firebase Configs Found Locally (Owned by External Accounts)
| Location / Game | Firebase Project ID | Project Number | Registered Android Package ID | Firebase Android App ID | Current Usage & Impact |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`Carrom Clash`** (`Assets/Plugins/Android/google-services.json` + vault backup `C:\Users\SYSTEM3\.ess-vault\carrom_google-services.json`) | `carrom-clash-c3efc` | `861368550885` | `com.emperorsmartsolutions.carromclash` | `1:861368550885:android:c69f0b3bfee30832935b0c` | **LIVE IN PRODUCTION.** Wired via `baseProjectTemplate.gradle` (`google-services:4.6.0`), `launcherTemplate.gradle`, `mainTemplate.gradle` (`firebase-bom:35.3.0` + `firebase-analytics`), `CarromFirebaseAnalyticsBridge.java`, `CarromAnalytics.cs`, and `CarromFirebaseGradlePostProcessor`. |
| **`Flipora`** (`C:\Users\SYSTEM3\Downloads\google-services.json` & `(1).json` — NOT in repo yet) | `flipora-c5eac` | `487978863395` | `com.aviralshukla.flipora` | `1:487978863395:android:bb508727ef26288143da96` | Downloaded `2026-12-15` (under external developer Firebase account); not yet committed into `D:\projects\admob100\Flipora\Assets\Plugins\Android\`. |
| **`Chess Arena`** (`C:\Users\SYSTEM3\Downloads\google-services (6).json` — repo not on disk) | `chess-arena-b9391` | `284440968692` | `com.emperorsmartsolutions.com` | `1:284440968692:android:27a52be95b3b88d1518da1` | Downloaded `2026-12-16` (under external developer Firebase account); matches Play Console's live `Chess Arena`. |
| **All Other Games** | None | — | See Sections 2 & 3 | None | **Clean slate** — zero existing Firebase registrations in either studio Google account. |
| *Unrelated Non-Game Firebase Projects (DO NOT TOUCH)* | `himalaya-c9d06`, `admafia-marketing`, `forex-autopanel`, `ess-os`, `usaleads`, `dr-kinjal`, `vardaan-a664f` | — | Non-game SaaS / ERP / Web | — | Strictly isolated from game notifications. |

### Critical Architectural Note on One-Firebase-Project Consolidation
- Per the Master Prompt, all target games will register as **separate Android apps inside ONE Firebase project** (e.g., `ESS-MULTIGAME-NOTIFICATIONS`).
- **Recommended Owning Google Account:** Create `ESS-MULTIGAME-NOTIFICATIONS` under **`emperorsmartsolutions@gmail.com`** (the studio's central AdMob / GCP / Analytics account) and add **`karanmack5356@gmail.com`** as Owner so Play Console (`Emperor Smart Solutions`) and Firebase Console stay linked cleanly under studio ownership (never a personal external contractor account).
- **Migration Impact on `Carrom Clash`:** Replacing Carrom Clash's `google-services.json` (`carrom-clash-c3efc` → `ESS-MULTIGAME-NOTIFICATIONS`) means future builds of Carrom Clash will send Firebase Analytics events to the new unified Firebase project's GA4 property rather than `carrom-clash-c3efc` (historical data stays in GA4 `570370143`). Existing vault backup (`C:\Users\SYSTEM3\.ess-vault\carrom_google-services.json`) MUST be preserved before any swap, and `CarromAndroidBuilder.ValidateFirebaseConfigOrThrow()` + `CarromClashTests.cs` must continue passing with `firebase-analytics` intact.

---

## 5. Android Manifests, Permissions, AdMob & Deep-Link Inspection

| Game | Custom `AndroidManifest.xml`? | Activity Type & Launch Mode | `usesCleartextTraffic` | Existing AdMob `APPLICATION_ID` | `POST_NOTIFICATIONS` Declared? | Existing Deep Links / Providers | Build-Time Regression Guards (Must Not Break!) |
| :--- | :---: | :--- | :---: | :--- | :---: | :--- | :--- |
| **Carrom Clash** | Yes (`Assets/Plugins/Android/`) | `UnityPlayerGameActivity` (`singleTask`) | `false` | **PROD:** `ca-app-pub-9661048212416719~5335114277` | **No** | `carromclash://oauth` intent-filter (`CarromClashApp.HandleDeepLinkActivated`) | `CarromAndroidBuilder.ValidateAndroidManifestOrThrow()` + `ValidateFirebaseConfigOrThrow()` + `CarromFirebaseGradlePostProcessor` (restores `hardwareAccelerated="true"`, copies `google-services.json` to `:launcher`) |
| **InkClash** | Yes (`Assets/Plugins/Android/` + `InkClashBrandAudio.androidlib`) | `UnityPlayerGameActivity` (`singleTask`) | `false` | **PROD:** `ca-app-pub-9661048212416719~1335674414` | **No** | `InkClashAndroidPostProcess.cs` (`callbackOrder=50`) injects `https://nonogram.emperorsmartsolutions.com/r`, `/room`, and `inkclash://`; `InkClashBrandAudio.androidlib` declares `FileProvider` (`${applicationId}.inkclash.fileprovider`) | `NonogramAndroidBuilder.ValidateAndroidManifestOrThrow()` (enforces GameActivity tokens + production AdMob ID + zero Google Test ID) |
| **Block Grid Zen** | Yes (`Assets/Plugins/Android/`) | `UnityPlayerGameActivity` (`singleTask`) | `false` | **PROD:** `ca-app-pub-9661048212416719~8154172127` | **No** | None | `BlockGridAndroidBuilder.ValidateAndroidManifestOrThrow()` + `BlockGridEngineTests.cs` (enforces GameActivity tokens + production AdMob ID) |
| **Flipora** | Yes (`Assets/Plugins/Android/`) | `UnityPlayerGameActivity` (`singleTask`) | `false` | ⚠️ **TEST ID:** `ca-app-pub-3940256099942544~3347511713` | **No** | None (in-game notification bell UI only) | `PlayStoreBuildHelper.cs` enables `minifyRelease = true` (R8 ProGuard rules required for FCM/Java bridge!) |
| **Ludo Vibe** | No (Unity default) | Unity 6.6 default | Default | None (fail-closed `UnavailableAdService`) | **No** | None | `245` EditMode/PlayMode tests; `Main.unity` is strictly baked (no scene mutations without respecting `LudoVibeSceneBuilder`) |
| **AMAZING BRICKS** | No (Unity default) | Unity 6.3 default | Default | None | **No** | None (`Assets/Plugins/iOS/AmazingBricksHaptics.mm` only) | `AmazingBricksBuildPipeline.ValidateMobileBuildConfiguration()` asserts `com.amazingbricks.game`, IL2CPP, minSdk `>= 25`, ARM64 |
| **SlinkByte** | No (Unity default) | Unity 6.3 default | Default | None | **No** | None | `CoilboundProjectSetup.BuildAndroidAppBundleRelease()` locks `targetSdk = 35`, `com.emperorsmartsolutions.slinkbyte`, `minifyRelease = false` |
| **The Snack & Ladder** | No (Unity default) | Unity 6.3 default | Default | None | **No** | None | `SnackProjectBuilder` sets `com.emperorsmartsolutions.snackandladdermultiplayer`, IL2CPP ARM64, minSdk `25` |

### Key Manifest & Security Findings
1. **TLS Mandatory Everywhere:** All 4 `admob100` games enforce `android:usesCleartextTraffic="false"`. All backend endpoints (`/api/v1/installations/*`, `/api/v1/events/*`) MUST serve over valid **HTTPS/TLS** in production (and local dev testing on real phones requires HTTPS reverse proxy or debug-only manifest override).
2. **Android 13+ (API 33+) Permission Missing Everywhere:** All 8 games target API 35/Auto, so Android requires `<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />` plus runtime permission request (`Permission.RequestUserPermission("android.permission.POST_NOTIFICATIONS")` or AndroidX bridge) at an appropriate UX moment.
3. **R8 / ProGuard Preservation (Flipora & Future Release Minification):** `Flipora` sets `minifyRelease = true`. Any native Java FCM bridge or C# callback target (`UnityPlayer.UnitySendMessage`) MUST include `proguard-user.txt` / consumer ProGuard `-keep` rules so R8 does not strip bridge classes or JNI entrypoints.
4. **Coexisting Post-Processors:** `Carrom Clash` (`callbackOrder = 10`) and `InkClash` (`callbackOrder = 50`) both implement `IPostGenerateGradleAndroidProject`. Our reusable `ESS.MultiGameNotifications` post-processor must run cleanly (e.g., `callbackOrder = 30`) and **merge** rather than overwrite existing `AndroidManifest.xml`, `baseProjectTemplate.gradle`, `launcherTemplate.gradle`, and `mainTemplate.gradle`!

---

## 6. Gradle, Dependencies & Existing Notification Handlers Audit

### 6.1 Installed Unity Editors & Android Toolchains on Workstation
| Editor Version | Path | AndroidPlayer Installed? | Bundled Gradle | Bundled AGP | Bundled SDK Platforms | Used By |
| :--- | :--- | :---: | :--- | :--- | :--- | :--- |
| **`6000.3.29f1`** | `D:\Unity\Editors\6000.3.29f1` | **YES** | **`9.3.1`** (`gradle-launcher-9.3.1.jar`) | **`9.1.1`** (`plugins {}` DSL) | `android-34`, `35`, `36`, `37.0` | Carrom Clash, InkClash, Block Grid Zen, Flipora, AMAZING BRICKS, SlinkByte, The Snack & Ladder (7 games) |
| **`6000.6.11f1`** | `D:\Unity\Editors\6000.6.11f1` | **NO (MISSING!)** | N/A until installed | N/A until installed | N/A until installed | Ludo Vibe (1 game) |

- **External Android SDK (`C:\Android\Sdk`):** Platforms `android-34`, `35`, `36`, `37`, `37.0`; Build-Tools `34.0.0`, `35.0.0`, `36.0.0`, `37.0.0`; ADB present (`0` physical handsets currently attached); OpenJDK `17.0.10`.

### 6.2 Existing Gradle Dependencies Across Games
| Game | Custom Gradle Templates Present | Declared Android Dependencies |
| :--- | :--- | :--- |
| **Carrom Clash** | `baseProjectTemplate.gradle`, `launcherTemplate.gradle`, `mainTemplate.gradle` (+ `.backup`) | AGP `9.1.1`, `com.google.gms.google-services:4.6.0`, `firebase-bom:35.3.0`, `firebase-analytics`, `play-services-ads:23.6.0`, `user-messaging-platform:3.1.0`, `unity-ads:4.22.0`, `androidx.credentials:1.3.0`, `credentials-play-services-auth:1.3.0`, `googleid:1.1.1` |
| **InkClash** | `mainTemplate.gradle` | `play-services-ads:23.6.0`, `user-messaging-platform:3.1.0` |
| **Block Grid Zen** | `mainTemplate.gradle` | `play-services-ads:23.6.0`, `user-messaging-platform:3.1.0` |
| **Flipora** | `mainTemplate.gradle` | `play-services-ads:23.6.0`, `user-messaging-platform:3.1.0` |
| **Ludo Vibe / AMAZING BRICKS / SlinkByte / The Snack & Ladder** | None (Unity default templates) | Unity defaults only (note: Ludo Vibe, SlinkByte, and The Snack & Ladder include Netcode for GameObjects `2.14.0` + UGS packages) |

### 6.3 Existing Notification & Shared Unity Package Code
1. **`D:\projects\admob100\unity\packages\com.emperorsmartsolutions.core` (Shared UPM Package):**
   - Already consumed by `Carrom Clash`, `InkClash`, `Block Grid Zen`, and `Flipora`.
   - Contains `Runtime/DailyNotificationScheduler.cs` (pure C# local quiet-hours 22:00–08:00 planner, max 2/day, no `SCHEDULE_EXACT_ALARM`) and `Runtime/Plugins/Android/EssAdMobBridge.java`.
   - **Has NO Firebase / FCM implementation** — `EssPlatformCoreClient.cs` does not call `/v1/push/register`.
2. **`InkClash` (`Assets/Scripts/Platform/InkClashPushAndDeepLink.cs`):**
   - Uses UPM `com.unity.mobile.notifications: 2.4.2` (local notifications only, **no FCM**).
   - Creates Android `NotificationChannel("emperor_duel_alerts")` with custom raw resource sound `brand_notify.wav` (`InkClashBrandAudio.androidlib`).
   - Handles `Application.deepLinkActivated` and `Application.absoluteURL` for `inkclash://room/INK-XXXX` and `https://nonogram.emperorsmartsolutions.com/r/INK-XXXX`.
3. **`Carrom Clash`:**
   - Lists `com.unity.mobile.notifications: 2.4.2` in `Packages/manifest.json` (unused for remote push).
   - Handles `Application.deepLinkActivated` in `CarromClashApp.cs` specifically for `carromclash://oauth` (any other scheme currently returns early — easy to extend safely for notification deep links without affecting OAuth!).
4. **`Flipora`:**
   - Only has an in-game notification inbox UI (`HomeLobbyPages.ShowNotificationsPage` + bell badge in `PlayerProfileHeaderView.cs`) — zero OS/push notification SDK.
5. **All Other 5 Games (`Ludo Vibe`, `Block Grid Zen`, `AMAZING BRICKS`, `SlinkByte`, `The Snack & Ladder`):**
   - Zero notification handlers, zero deep-link handlers.

---

## 7. Unity FCM SDK Compatibility Report (Critical Engineering Assessment)

Two technical integration approaches are compatible with Unity `6000.3.29f1` (Gradle `9.3.1` / AGP `9.1.1`) and `6000.6.11f1` + Google Play 16KB memory page-size rules:

| Criterion | Option A: Native Android Gradle + Java FCM Bridge (`firebase-bom:35.3.0` + `firebase-messaging`) inside `ESS.MultiGameNotifications` UPM | Option B: Official Firebase Unity SDK `v14.3.0` (`com.google.firebase.app` + `com.google.firebase.messaging` UPM tarballs) |
| :--- | :--- | :--- |
| **Unity `6000.3.29f1` + AGP `9.1.1` / Gradle `9.3.1`** | **PROVEN WORKING IN THIS STUDIO** — identical Gradle pattern (`google-services:4.6.0` + `firebase-bom:35.3.0`) already passed 15/15 `PreAabReleaseGate` checks in `Carrom Clash v1.0.12–v1.0.16`. | Uses Android BoM `35.3.0` + C++ SDK `14.3.0` (removes old Python config parser), **but** EDM4U resolver conflicts frequently with AGP `9.1.1` (`PREFER_SETTINGS`) and custom `mainTemplate.gradle` templates; requires EDM4U manual/custom-template mode. |
| **16KB Android 15/16 Page-Size Compliance** | **100% Native Java/Kotlin — ZERO extra `.so` native libraries added** (zero 16KB ELF alignment risk, ~300 KB APK overhead). | `v14.3.0` ships 16KB-aligned C++ `.so` binaries (`libFirebaseCppApp.so`, `libFirebaseCppMessaging.so`), adds ~4–8 MB per ABI (ARMv7 + ARM64). |
| **Foreground / Background / Terminated Handling & Telemetry** | **Full native Android control:** custom `FirebaseMessagingService` (`onNewToken`, `onMessageReceived`), exact Android 13+ `POST_NOTIFICATIONS` handling, rich BigPicture image notifications, guaranteed Intent extra extraction on cold-start tap (`UnityPlayerGameActivity.getIntent()`), and direct `notification_displayed` / `notification_opened` telemetry callbacks to Unity C#. | Standard `FirebaseMessaging.TokenReceived` & `MessageReceived` callbacks; cold-start custom intent extras and rich image customization still often require manifest/service tuning on `UnityPlayerGameActivity`. |
| **AdMob / Unity Ads / OAuth Coexistence** | **Zero conflict** — single `firebase-bom:35.3.0` aligns cleanly with Carrom's `firebase-analytics`, AdMob `23.6.0`, UMP `3.1.0`, and Credential Manager `1.3.0`. | Higher transitive dependency collision risk if EDM4U rewrites `mainTemplate.gradle` (could overwrite AdMob `23.6.0` or Unity Ads `4.22.0` unless carefully locked). |
| **Unity `6000.6.11f1` (`Ludo Vibe`) Support** | **Seamless** — pure C# (`AndroidJavaClass`/`AndroidJavaProxy`) + standard Gradle dependency; independent of Unity C++ ABI changes. | Must verify `v14.3.0` C++ native interop on Unity `6000.6.11f1` preview/release line during pilot test. |
| **iOS Future Portability** | Requires thin Obj-C `.mm` bridge if iOS push is added later (currently prompt scope is Android 10 Unity games). | Built-in iOS APNs wrapper out of the box. |

> **Phase 0 Recommendation:** Discuss in Phase 1 Blueprint — **Option A (Native Android `firebase-bom:35.3.0` + `firebase-messaging` Java Bridge inside `ESS.MultiGameNotifications`)** is strongly recommended for this exact Unity `6000.3.29f1` / `6000.6.11f1` + AGP `9.1.1` fleet because it eliminates EDM4U breakage against existing `AdMob` / `Carrom Clash` Gradle templates, keeps AAB size minimal, and gives deterministic control over `UnityPlayerGameActivity` cold-start deep links and telemetry. If strict Official Firebase Unity SDK (`v14.3.0`) is mandated for cross-platform iOS parity, we will lock EDM4U in `Gradle Template Only` mode and test on 1 pilot game before touching the other 9.

---

## 8. Existing Backend, Admin Panel & Deployment Infrastructure Audit

### 8.1 Target Repository (`D:\push-admin`)
- Currently **empty (`0` files)** — clean workspace ready for the standalone monorepo (`apps/admin` Next.js 14+ App Router + `apps/api` NestJS + Prisma + PostgreSQL + Redis + BullMQ + `packages/unity-sdk/ESS.MultiGameNotifications` + `docs/` ESS Memory Map).

### 8.2 Existing ESS Platform Backends & Overlapping Prototype
| System | Path | Stack | Push Notification State | Overlap / Decision Needed |
| :--- | :--- | :--- | :--- | :--- |
| **ESS Platform Core API & Command OS** | `D:\projects\admob100\services\ess-platform-core-api` (`:4250`) + `apps\ess-super-admin` (`:3300`) | Fastify 5 + Prisma (Postgres 16) + Redis 7 + React/Vite | **Incomplete Prototype ONLY:** `monetizationAndPushRoutes.ts` stores `pushTokens` in a process-memory `Map` and `pushCampaigns` in an in-memory array (`[]`), **never invokes Firebase Admin SDK**, simulates `deliveredCount = matchingTokens.length` when env var exists, has zero Prisma tables for push, zero BullMQ scheduling, zero multi-game selection, zero templates, zero retry/idempotency. | **Keep completely independent** per Master Prompt ("ONE independent web-based Admin Panel" + NestJS + Next.js + PostgreSQL + Redis + BullMQ in `D:\push-admin`). Optionally link from Command OS sidebar later. |
| **SlinkByte Backend** | `D:\projects\snakes\Backend` | ASP.NET Core 10 + Postgres 18 + Redis | Zero push notification support. | Independent game backend; SlinkByte Unity client will register directly with our central Push Notification backend. |
| **Flipora Backend / Pod** | `D:\projects\admob100\Flipora\Server` & `backend` | Node 22 WS Pod + NestJS rules | Zero push notification support. | Independent game server; Flipora Unity client will register directly with our central Push Notification backend. |
| **`D:\control=system`** | `D:\control=system` | Empty folder scaffold (`0` files) | None. | Unused empty scaffold. |

### 8.3 Existing Cloud & Deployment Infrastructure (`ESS_INFRA_REGISTRY.md`)
| Host / Platform | Details (Zero Secrets) | Capacity / Constraints Relevant to Push Center |
| :--- | :--- | :--- |
| **AWS Survival EC2 (`aws-prod-survival`)** | Region `ap-southeast-2` (Sydney), Account `772530610652`, `t4g.small` ARM64 (**2 vCPU / 2 GB RAM** + 2 GB swap, 20 GB gp3), Static IP `13.54.107.62`, Caddy 2.9 Auto-HTTPS, AWS SSM (zero SSH), daily encrypted S3 backups. Currently runs: Postgres 16, Redis 7, `platform_core`, `carrom_api`, `flipora_pod`, `super_admin`, `caddy`. | ⚠️ **TWO CRITICAL CONSTRAINTS:** (1) Only **2 GB RAM** already shared by 7 containers — adding Next.js + NestJS + BullMQ Worker + Redis risks OOM without upgrading to `t4g.medium` (4 GB) or using a separate host. (2) Existing Redis 7 runs `--maxmemory 192mb --maxmemory-policy allkeys-lru` — **BullMQ MUST run on a Redis instance configured with `--maxmemory-policy noeviction`** (plus AOF persistence) to prevent silent job loss! |
| **AWS Mumbai Scale-Up IaC (`aws-prod-mumbai`)** | `D:\projects\admob100\infrastructure\ess-aws-terraform\` (ECS Fargate + Aurora + Valkey + WAF) | Scale-up blueprint; not currently provisioned live. |
| **Hostinger DNS (`emperorsmartsolutions.com`)** | Managed via Hostinger MCP (`ns1/ns2.dns-parking.com`), root site on Hostinger Business (`147.93.101.43:65002`). | Ready for new `A` records (e.g., `push.emperorsmartsolutions.com` + `push-api.emperorsmartsolutions.com`) once deployment host is approved in Phase 7. |
| **Contabo Ubuntu VPS (`vps-contabo-main`)** | `95.111.242.173`, Docker + Reverse Proxy + Postgres + Redis — live observability verified in active ESS Ops dashboards: Dozzle (`logs.emperorsmartsolutions.com`, **35 running containers**), EmperorControl (`emperorcontrol.emperorsmartsolutions.com`), Uptime Kuma (`status.emperorsmartsolutions.com`), Prometheus + Grafana (`monitor.emperorsmartsolutions.com`). | Strong candidate hosting target (with dedicated `noeviction` BullMQ Redis container + PostgreSQL DB + TLS subdomain via existing proxy + Uptime Kuma/Grafana monitoring), keeping AWS Sydney `t4g.small` dedicated to live game pods. |
| **Local Dev Workstation (`DESKTOP-OSKHQLU`)** | Node `v22.23.5`, pnpm `12.11.2`, Git `2.55.0`, JDK `17.0.10`, AWS CLI (`ess-prod` profile), ADB (`0` devices attached), **PostgreSQL 18 (`postgresql-x64-18`) RUNNING**, Docker Desktop **STOPPED**, `firebase-tools` CLI **NOT installed**. | Can run local PostgreSQL 18 immediately; start Docker Desktop (or WSL Redis) for local Redis/BullMQ during Phase 2. |

---

## 9. Risk Register & Mandatory Decisions Before Phase 1 (System Blueprint)

Before drafting **PHASE 1 — SYSTEM BLUEPRINT** (and strictly before writing any code or creating Firebase resources), please confirm the following **5 items**:

1. **Exact Target Game Roster (10 Games — or All 18 Play Console Games?):**
   - Play Console currently has **18 Android games** (13 Production + 5 Draft/Review), and **6 of those** exist locally (`Carrom Clash`, `InkClash`, `Block Grid Zen`, `FLIPORA`, `The Snack & Ladder Multiplayer`, `SlinkByte`) plus **2 local unsubmitted games** (`Ludo Vibe`, `AMAZING BRICKS`). **Playzo Bowling** (`com.emperorsmartsolutions.playzobowling`) is in Play Console review (local repo missing); **Piano Master** and **Archery Master 3D** are neither in Play Console nor on disk.
   - Please confirm: **(a)** which **exact 10 games** are in Wave 1 (or whether you want the database/Firebase schema ready for all 18 Play Console games + `Ludo Vibe`), and **(b)** where the Unity source repos live for any selected games not currently on `D:\` (e.g., `Playzo Bowling`, `Chess Arena`, `Tic Tac Toe`, `Obsidrop`, `Smack Sprint`, `Twist & Timber`, `Fruit Slash`, `Neon Ball Runner 3D`, `Brick Glide`).
2. **Unset / Divergent Local Package IDs:**
   - **`FLIPORA`:** Play Console Production is confirmed as **`com.aviralshukla.flipora`** (`com.emperorsmartsolutions.flipora` is deleted). Confirm we lock `FLIPORA` to `com.aviralshukla.flipora` in Firebase and align local `ProjectSettings.asset` without altering Play Store identity.
   - **`Ludo Vibe`:** Currently unset (`com.DefaultCompany.2D-URP`). What will its final Play Store package ID be (e.g., `com.emperorsmartsolutions.ludovibe`)?
   - **`AMAZING BRICKS` (`D:\bricks`, `com.amazingbricks.game`):** Confirm whether this is a separate game from Play Console's **`Brick Glide`** (`com.brickrush.game`).
3. **Unified Firebase Project Owner & `Carrom Clash` Migration:**
   - Confirm creating **`ESS-MULTIGAME-NOTIFICATIONS`** under **`emperorsmartsolutions@gmail.com`** (with **`karanmack5356@gmail.com`** added as Owner) and migrating **`Carrom Clash`** (after preserving vault backup `carrom_google-services.json`) from `carrom-clash-c3efc` into the single unified project.
4. **Unity FCM Integration Strategy for Unity 6 (`6000.3.29f1` / `6000.6.11f1` + AGP `9.1.1`):**
   - Approve **Option A (Recommended):** Native Android Gradle `firebase-bom:35.3.0` + `firebase-messaging` + Java Bridge inside `ESS.MultiGameNotifications` (zero EDM4U AGP `9.1.1` conflict, zero C++ `.so` bloat, proven in Carrom Clash), **OR** **Option B:** Official Firebase Unity SDK `v14.3.0` UPM tarballs (manual Gradle template mode).
5. **Pilot Game (Phase 4/5) & Production Hosting Target (Phase 7):**
   - Confirm the **Phase 4 Pilot Game** (recommended: **`Block Grid Zen`** or **`The Snack & Ladder Multiplayer`** or **`InkClash`** on Unity `6000.3.29f1` — avoids touching live Carrom Clash analytics first and avoids Ludo Vibe's missing `6000.6.11f1` AndroidPlayer module).
   - Confirm the **Phase 7 Hosting Target**: **Contabo VPS (`95.111.242.173`, with dedicated `noeviction` BullMQ Redis + PostgreSQL + Dozzle/Uptime Kuma/Grafana already live)**, **new/upgraded AWS EC2**, or **Vercel Admin + VPS/AWS API**.


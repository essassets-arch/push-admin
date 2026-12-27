# MASTER GAME PUSH INTEGRATION GUIDE (`SDK v1.4.0` — Android & iOS)
## Complete End-to-End Blueprint, Code & Playbook for Integrating ESS Multi-Game Firebase Push Notifications Into Any Unity Game

> **Single Source of Reference for All 19 Registered Games & All Future ESS Games**  
> **Current Shared Unity SDK:** `com.ess.multigame-notifications` **`v1.4.0`** (Android FID + Play Integrity App Check, iOS FCM + Apple App Attest, `TEXT`/`IMAGE`/`IMAGE_URL`, Session Activity Heartbeats, Foreground/Background/Terminated Telemetry, Offline Telemetry Retry Queue).  
> **Portable Other-PC Drop-In Kit:** `D:\push-admin\dist-sdk\ESS_Push_SDK_v1.4.0_Portable_Kit.zip` *(zero secrets — safe to copy to any Mac or Windows build PC).*

---

## Quick 3-Minute Upgrade Guide (Existing Games on `v1.0.0–v1.3.0` → `v1.4.0`, e.g. Carrom Clash / InkClash / Block Grid Zen)

If a game already has push notifications integrated (such as **Carrom Clash** on another PC), upgrading to **`v1.4.0`** requires **ZERO changes to gameplay, ads, `google-services.json`, `AndroidManifest.xml`, Gradle, or signing keys**:

1. **Copy `ESS_Push_SDK_v1.4.0_Portable_Kit.zip`** onto your build PC and unzip it.
2. **Replace the SDK folder** (`com.ess.multigame-notifications`) at the exact path referenced in your game's `Packages/manifest.json` (or update the `"file:..."` path in `Packages/manifest.json` to point to the unzipped `com.ess.multigame-notifications` folder).
3. **Open the Unity project** (Unity automatically compiles `v1.4.0` with backward-compatible defaults: `HeartbeatEndpointPath = "/api/v1/installations/heartbeat"`, `SessionHeartbeatIntervalMinutes = 15`, `AutoOpenHttpsClickUrls = true`, offline telemetry queue enabled automatically!).
4. *(Optional — recommended for iOS + Android cross-platform games like Carrom Clash):* In `ESSGamePushBootstrap.cs`, confirm `ProviderPreference = ESSPushProviderPreference.AutoDetect` so Android uses FID + Play Integrity and iOS uses APNs/FCM + App Attest automatically.
5. **Run** `Emperor → Push Notifications → 2. Validate Push Setup Or Throw`, bump `versionName` / `versionCode` (or iOS `CFBundleVersion`), build your signed `.aab` / Xcode archive, run the Section 8.2 check, and upload to Play Console / App Store Connect!

**What `v1.4.0` fixes automatically once players update:**
- **Accurate `Active Players (24h / 7d / 30d)`** — sends a lightweight throttled heartbeat on launch & resume even if the player denied notifications or already registered earlier.
- **Reliable Notification Click & Delivery Tracking** — reports `notification_received`, `notification_displayed`, and `notification_opened` (with `notificationId`), queues offline events in `PlayerPrefs` until network returns, and adds native Android background/terminated telemetry + iOS `UNNotificationServiceExtension` delivery receipt support.

---

## Table of Contents
1. [Central Architecture & Infrastructure Reference](#1-central-architecture--infrastructure-reference)
2. [Verified 17-Game Master Constants Table](#2-verified-17-game-master-constants-table)
3. [What the Shared Unity Package (`v1.1.0`) Already Handles](#3-what-the-shared-unity-package-v110-already-handles)
4. [Exact Per-Game Files to Add / Merge (Complete Copy-Paste Code)](#4-exact-per-game-files-to-add--merge-complete-copy-paste-code)
5. [Native Android Firebase Code Reference (Inside Shared Package)](#5-native-android-firebase-code-reference-inside-shared-package)
6. [Mandatory Firebase Console & Google Play Console Setup (Per Game)](#6-mandatory-firebase-console--google-play-console-setup-per-game)
7. [Adding a Brand-New Future Game (#18+, e.g. Ludo Vibe)](#7-adding-a-brand-new-future-game-18-eg-ludo-vibe)
8. [Building, Verifying (24-Check Forensic Script) & Releasing Signed AABs](#8-building-verifying-24-check-forensic-script--releasing-signed-aabs)
9. [Central Backend API Contract & Security Flow](#9-central-backend-api-contract--security-flow)
10. [Real-World Troubleshooting Playbook (Every Lesson Learned Live)](#10-real-world-troubleshooting-playbook-every-lesson-learned-live)
11. [One-Prompt Antigravity Template for Next Games](#11-one-prompt-antigravity-template-for-next-games)

---

## 1. Central Architecture & Infrastructure Reference

Every Unity Android game connects to **ONE** Firebase project, **ONE** reusable Unity UPM package, **ONE** central NestJS backend, **ONE** PostgreSQL 18 database, **ONE** BullMQ Redis 8 (`noeviction`) queue, and **ONE** Next.js Admin Panel:

```text
  [Unity Android / iOS Game #1..#19+]
   ├── Shared UPM SDK: com.ess.multigame-notifications (v1.4.0)
   ├── Per-Game google-services.json (Android) & GoogleService-Info.plist (iOS)
   ├── Firebase Messaging (Android FID mode: firebase-bom:35.3.0 / iOS APNs + FCM)
   ├── Firebase App Check (Play Integrity on Android / App Attest on iOS — ZERO static secrets!)
   └── Session Heartbeats (/installations/heartbeat) + Offline-Queued Telemetry (/events/ingest)
           │
           │ HTTPS POST /api/v1/installations/register
           │ Header: X-Firebase-AppCheck: <Google-signed Play Integrity JWT>
           ▼
  [Central Production API]  https://push-api.emperorsmartsolutions.com/api/v1
   ├── NestJS 11 + Firebase Admin SDK v14.7.0 (verifies App Check JWT + sends FidMulticastMessage)
   ├── PostgreSQL 18 (ess_push_center — AES-256-GCM encrypted FIDs, strict per-game isolation)
   └── Redis 8 (noeviction + AOF — BullMQ scheduler, fan-out worker & distributed rate limits)
           ▲
           │ Cookie + CSRF authenticated Admin operations
  [Central Admin Panel]     https://push.emperorsmartsolutions.com
```

### Fixed Central Identifiers (Same for ALL Games)

| Setting | Exact Value | Notes |
| :--- | :--- | :--- |
| **Firebase Project Display Name** | `ESS-MULTIGAME-NOTIFICATIONS` | Single project for all games |
| **Firebase Project ID** | `ess-multigame-notifications` | Used in `ESSGamePushBootstrap.cs` |
| **Firebase Project Number / Sender ID** | `403886749307` | Shared across all games |
| **Firebase Owner Account** | `emperorsmartsolutions@gmail.com` | Sole Project Owner |
| **Play Console Account** | `karanmack5356@gmail.com` (Org `5145311255474142610`) | Kept strictly as `Viewer` on GCP `403886749307` |
| **Production Admin Panel URL** | `https://push.emperorsmartsolutions.com` | Credentials in `C:\Users\SYSTEM3\.ess-vault\push-firebase\prod-vps-admin-credentials.txt` |
| **Production Backend API Base URL** | `https://push-api.emperorsmartsolutions.com` | `ALLOW_DEV_UNATTESTED_REGISTRATION=false`, `FCM_DRY_RUN=false` |
| **Shared Unity UPM Package Path** | `D:\push-admin\packages\com.ess.multigame-notifications` | Package ID `com.ess.multigame-notifications` (**`v1.4.0`**), Namespace `ESS.MultiGameNotifications` (Android + iOS, `TEXT`/`IMAGE`/`IMAGE_URL`, Session Heartbeats, Background & Offline-Queued Telemetry) |
| **Per-Game `google-services.json` Vault** | `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\google-services.json` | Verified single-client JSON per game |
| **Backend Service Account Vault** | `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json` | **BACKEND ONLY — NEVER place in Unity, APK, AAB, frontend, or Git!** |

### Critical Firebase Identifier Rules (Never Mix These!)
1. **Firebase Project ID / Sender ID (`403886749307`)** — Shared by all centrally registered games.
2. **Android Package ID** — Unique per game (e.g., `com.emperorsmartsolutions.nonogramduelstudio`). **Never modify or normalize it.**
3. **Firebase Android App ID (`mobilesdk_app_id`)** — Unique per game (e.g., `1:403886749307:android:23ab97e7aa02b11c96d4de`).
4. **Firebase Installation ID (FID)** — Automatically generated at runtime per app install (~22-char base64url string). If one phone has 3 ESS games installed, each game gets its own separate FID. **Never hardcode FIDs and never confuse FIDs with legacy FCM tokens (`:APA91b...`).**
5. **Firebase App Check JWT (`X-Firebase-AppCheck`)** — Automatically generated at runtime via **Google Play Integrity** on Play-installed builds. Authenticates the app to `push-api.emperorsmartsolutions.com` with **zero embedded secrets** inside APKs/AABs.

---

## 2. Verified 17-Game Master Constants Table (**17 / 17 Cloud App Check & Play Integrity ACTIVE**)

> **All 17 Approved Games** are **REGISTERED** in Firebase App Check (`Play Integrity`, 1h TTL) AND **LINKED** in Google Play Console Play Integrity API (`403886749307`, `10,000/day` quota) as of `2026-12-19`!  
> **Never invent Package IDs or Firebase App IDs.** Use ONLY the exact verified values below (for full zero-edit per-game drop-in code + `google-services.json` + all 134 SHA fingerprints, see `C:\Users\SYSTEM3\.ess-vault\push-firebase\ALL_17_GAMES_OTHER_DEVICE_PACK.md` and `ESS_Push_Other_Device_Transfer_Kit.zip`):

| # | Vault `<slug>` | `GameDisplayName` | `ExpectedPackageName` | `ExpectedFirebaseAppId` | `DefaultChannelId` | `GameDeepLinkScheme` | Cloud & Rollout Status |
|---:|---|---|---|---|---|---|---|
| 1 | `obsidrop` | `Obsidrop: Tower Smash 3D` | `com.obsidrop.game` | `1:403886749307:android:d1ef977f7ab863a996d4de` | `ess_obsidrop_alerts` | `obsidrop` | App Check + Play Integrity **ACTIVE** · Ready for Unity |
| 2 | `carrom_clash` | `Carrom Clash` | `com.emperorsmartsolutions.carromclash` | `1:403886749307:android:ee1e52da3229272296d4de` | `ess_carrom_alerts` | `carromclash` | **LIVE ON PLAY + iOS** (upgrade to SDK **`v1.4.0`** on next release for heartbeats & background telemetry) |
| 3 | `tic_tac_toe` | `Tic Tac Toe` | `com.emperorsmartsolutions.com.tictalctoe` | `1:403886749307:android:16a2b18306e4620796d4de` | `ess_tictactoe_alerts` | `esstictactoe` | App Check + Play Integrity **ACTIVE** · Ready for Unity |
| 4 | `chess_arena` | `Chess Arena` | `com.emperorsmartsolutions.com` | `1:403886749307:android:73ddd2fa3420a93996d4de` | `ess_chess_alerts` | `chessarena` | App Check + Play Integrity **ACTIVE** · `v1.0.8-c9` ready for Play |
| 5 | `smack_sprint` | `Smack Sprint` | `com.smacksprint.runner` | `1:403886749307:android:a85543acf553842596d4de` | `ess_smacksprint_alerts` | `smacksprint` | App Check + Play Integrity **ACTIVE** · Ready for Unity |
| 6 | `twist_and_timber` | `Twist & Timber` | `com.emperorsmartsolution.com` | `1:403886749307:android:b481cc152a09bf6796d4de` | `ess_twisttimber_alerts` | `twisttimber` | App Check + Play Integrity **ACTIVE** · Ready for Unity |
| 7 | `fruit_slash` | `Fruit Slash` | `com.emperorsmartsolutions.fruitslash` | `1:403886749307:android:c8543460fc942eee96d4de` | `ess_fruitslash_alerts` | `fruitslash` | App Check + Play Integrity **ACTIVE** · Ready for Unity |
| 8 | `flipora` | `FLIPORA - Classic Card Game` | `com.aviralshukla.flipora` | `1:403886749307:android:2131a7b50011b61796d4de` | `ess_flipora_alerts` | `flipora` | App Check + Play Integrity **ACTIVE** · Fix local Git/AdMob/keystore before AAB |
| 9 | `snack_and_ladder` | `The Snack & Ladder Multiplayer` | `com.emperorsmartsolutions.snackandladdermultiplayer` | `1:403886749307:android:1efc5c0c0117d12e96d4de` | `ess_snack_ladder_alerts` | `snackladder` | App Check + Play Integrity **ACTIVE** · Ready for local Unity integration |
| 10 | `neon_ball_runner` | `Neon Ball Runner 3D` | `com.emperorsmartsolutions.neonballrunner` | `1:403886749307:android:d2788a196ded220696d4de` | `ess_neonball_alerts` | `neonballrunner` | App Check + Play Integrity **ACTIVE** · Ready for Unity |
| 11 | `block_grid_zen` | `Block Grid Zen` | `com.emperorsmartsolutions.block_grid_zen_offline` | `1:403886749307:android:84e86a26eebf5b0a96d4de` | `ess_block_grid_alerts` | `blockgrid` | App Check + Play Integrity **ACTIVE** · Unity `v1.1.0` Pilot Passed (ready for Play AAB) |
| 12 | `inkclash` | `InkClash: Nonogram Duel` | `com.emperorsmartsolutions.nonogramduelstudio` | `1:403886749307:android:23ab97e7aa02b11c96d4de` | `emperor_duel_alerts` | `inkclash` | **LIVE ON PLAY PRODUCTION (`v2.2.5 vc10`, 3+ `APP_CHECK_VERIFIED` devices!)** |
| 13 | `brick_glide` | `Brick Glide` | `com.brickrush.game` | `1:403886749307:android:c55a7f0774f7afe596d4de` | `ess_brickglide_alerts` | `brickglide` | App Check + Play Integrity **ACTIVE** · Ready for Unity |
| 14 | `squad_breach` | `Squad Breach: Bridge War 3D` | `com.emperorsmartsolutions.squadbreach` | `1:403886749307:android:7ff000f4ecd7318496d4de` | `ess_squadbreach_alerts` | `squadbreach` | App Check + Play Integrity **ACTIVE** · Play Draft (In Review) |
| 15 | `apex_trail` | `Apex Trail` | `com.emperorsmartsolutions.apextrail` | `1:403886749307:android:e720b21da1eb415696d4de` | `ess_apextrail_alerts` | `apextrail` | App Check + Play Integrity **ACTIVE** · Play Production (enable Targeting in `/games`) |
| 16 | `playzo_bowling` | `Playzo Bowling` | `com.emperorsmartsolutions.playzobowling` | `1:403886749307:android:aa0a857e2af1a4d796d4de` | `ess_playzobowling_alerts` | `playzobowling` | App Check + Play Integrity **ACTIVE** · Play Draft (upload key reset Dec 20 4:54 PM) |
| 17 | `sniper_shadow_protocol` | `Sniper: Shadow Protocol` | `com.emperorsmartsolutions.shadowprotocol` | `1:403886749307:android:9e849c067004847296d4de` | `ess_shadowprotocol_alerts` | `shadowprotocol` | App Check + Play Integrity **ACTIVE** · Play Draft (In Review) |

> **Excluded Apps (Do NOT integrate unless separately approved):** `SlinkByte` (`com.emperorsmartsolutions.slinkbyte`), `Ludo Vibe`, `AMAZING BRICKS`.

---

## 3. What the Shared Unity Package (`v1.4.0`) Already Handles

**NEVER copy or rewrite these files into individual games.** Reference `D:\push-admin\packages\com.ess.multigame-notifications` (or the unzipped folder from `ESS_Push_SDK_v1.4.0_Portable_Kit.zip`) via UPM once, and every game automatically gets all tested Android + iOS components:

| Package File | Responsibility |
| :--- | :--- |
| `Runtime/Core/ESSNotificationManager.cs` | Singleton MonoBehaviour, Unity main-thread callback marshaling, startup & resume session heartbeats, offline telemetry flush, `OnApplicationPause` permission sync, foreground `notification_received` + `notification_displayed`, tap `notification_opened`, auto-wires Android Play Integrity & iOS App Attest. |
| `Runtime/Core/ESSNotificationInitializer.cs` | Validates `RuntimePackageName == ExpectedPackageName` (prevents cross-game mistakes), initializes Android/iOS provider, flushes offline retries, triggers one-time OS notification permission prompt. |
| `Runtime/Core/ESSFirebaseService.cs` | Auto-resolves `NativeAndroidFidBridge` (Android), `ESSiOSPushProvider` (iOS), or safe `EditorNoOpPushProvider` (Editor). |
| `Runtime/Core/ESSInstallationRegistrar.cs` | Stable `installationUuid` persistence, exponential backoff offline retry queue, deduplicated HTTPS registration, throttled session heartbeat (`SendSessionHeartbeatAsync`), bounded offline telemetry retry queue (`20` events), FID/token refresh, and revocation. |
| `Runtime/Core/ESSNotificationSettings.cs` | Non-secret `ScriptableObject` configuration (Android + iOS App IDs, `BackendBaseUrl`, `HeartbeatEndpointPath`, `SessionHeartbeatIntervalMinutes`, `EnablePlayIntegrityAppCheck`, `EnableAppleAppCheck`, `PermissionPromptMode`, channels, deep-link & HTTPS click allowlist). |
| `Runtime/Networking/ESSAndroidAppCheckAttestationProvider.cs` & `ESSiOSAppCheckAttestationProvider.cs` | Fetches & caches short-lived Firebase App Check JWTs (Play Integrity on Android, App Attest / DeviceCheck on iOS; never logs raw JWTs). |
| `Runtime/Networking/ESSNotificationApiClient.cs` | Enforces HTTPS-only in Release builds, attaches `X-Firebase-AppCheck` / `Authorization: Bearer ess_inst_...`, `X-ESS-SDK-Version: 1.4.0`, and calls `/register`, `/heartbeat`, `/events/ingest`, `/revoke`. |
| `Runtime/Handlers/ESSForegroundNotificationHandler.cs` & `ESSNotificationOpenHandler.cs` | Handles foreground messages, validates deep links + safe public `https://` click URLs (never hijacks OAuth schemes), and reports deduplicated telemetry with `notificationId`. |
| `Runtime/Plugins/Android/ESSAndroidNotificationBridge.java` & `ESSFirebaseMessagingService.java` | Native Android FID registration, Play Integrity App Check, BigPictureStyle image rendering, Android 8+ channels, Android 13+ permission prompt, cold-start tap parsing, and off-main-thread native background/terminated telemetry (`configureNativeTelemetry` + `reportNativeTelemetryAsync`). |
| `Runtime/Plugins/iOS/ESSiOSNotificationBridge.h` & `.mm` + `Editor/ESSiOSPostProcessBuild.cs` | Native iOS APNs + `FIRMessaging` + `FIRAppCheck` bridge, Xcode Push capability + `-ObjC` + `Podfile` auto-injector, and `IOS_RICH_NOTIFICATIONS.md` Notification Service Extension telemetry snippet. |
| `Runtime/Plugins/Android/proguard-ess-notifications.pro` | R8 / ProGuard `-keep` rules for JNI bridge, `FirebaseMessaging`, and `FirebaseAppCheck` Play Integrity reflection. |
| `Editor/ESSNotificationValidator.cs` | Pre-build validator & Gradle/Xcode postprocessors (`google-services.json` + `GoogleService-Info.plist` validation, forbidden secret/key scanner). |

---

## 4. Exact Per-Game Files to Add / Merge (Complete Copy-Paste Code)

For **each game**, you only add/merge **7 small touchpoints** — zero gameplay scenes or ads modified:

```text
<YourUnityGame>/
├── Packages/
│   └── manifest.json                                   [MERGE — add 1 UPM dependency line]
└── Assets/
    ├── Resources/
    │   └── ESSNotificationSettings.asset               [GENERATED BY EDITOR HELPER — non-secret]
    ├── Scripts/
    │   └── Push/
    │       ├── ESSGamePush.asmdef                      [NEW — optional if project uses asmdefs]
    │       ├── ESSGamePushBootstrap.cs                 [NEW — 1-file runtime bootstrap]
    │       └── Editor/
    │           └── ESSGamePushEditorHelper.cs          [NEW — Editor asset creator & pre-build validator]
    └── Plugins/
        └── Android/
            ├── google-services.json                    [NEW — copied from .ess-vault per-game folder]
            ├── AndroidManifest.xml                     [MERGE — add 4 XML blocks; keep AdMob/OAuth/Activity!]
            ├── baseProjectTemplate.gradle              [MERGE — add google-services plugin 4.6.0]
            ├── mainTemplate.gradle                     [MERGE — add firebase-bom + messaging + appcheck]
            ├── launcherTemplate.gradle                 [MERGE — apply plugin com.google.gms.google-services]
            └── proguard-user.txt                       [ONLY IF minifyRelease = true]
```

---

### File 1 — `Packages/manifest.json` (Add 1 Line Inside `"dependencies"`)

Calculate the **relative path** from `<YourUnityGame>/Packages/` to `D:\push-admin\packages\com.ess.multigame-notifications`:
- If game is at `D:\projects\admob100\unity\games\game_XXX\`: use `file:../../../../../push-admin/packages/com.ess.multigame-notifications`
- If game is at `D:\Snakes and ladders\The Snack & Ladder\`: use `file:../../../push-admin/packages/com.ess.multigame-notifications`
- Quick PowerShell one-liner to compute the exact relative path for ANY game:
```powershell
$pkgDir = 'D:\YourGame\Packages'
$sdkDir = 'D:\push-admin\packages\com.ess.multigame-notifications'
$rel = [System.Uri]::new("$pkgDir\").MakeRelativeUri([System.Uri]::new($sdkDir)).ToString()
Write-Output "`"com.ess.multigame-notifications`": `"file:$rel`""
```

Add inside `"dependencies"` in `Packages/manifest.json`:
```json
{
  "dependencies": {
    "com.ess.multigame-notifications": "file:../../../../../push-admin/packages/com.ess.multigame-notifications"
  }
}
```

---

### File 2 — `Assets/Plugins/Android/google-services.json` (Copy & Verify From Vault)

Run this PowerShell command (replace `<slug>`, `<GamePath>`, and `<ExpectedPackageName>` from Section 2):
```powershell
$slug = 'snack_and_ladder'
$gamePath = 'D:\Snakes and ladders\The Snack & Ladder'
$expectedPkg = 'com.emperorsmartsolutions.snackandladdermultiplayer'

$src = "C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\$slug\google-services.json"
$dst = "$gamePath\Assets\Plugins\Android\google-services.json"

# Back up any existing google-services.json before overwriting!
if (Test-Path $dst) {
  Copy-Item $dst "$dst.bak_$(Get-Date -Format 'yyyyMMdd_HHmmss')"
}

New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
Copy-Item $src $dst -Force

# Verify JSON structure, single client, exact package ID & project ID
$json = Get-Content $dst -Raw | ConvertFrom-Json
$clientPkg = $json.client[0].client_info.android_client_info.package_name
$appId     = $json.client[0].client_info.mobilesdk_app_id
$projId    = $json.project_info.project_id
if ($json.client.Count -ne 1 -or $clientPkg -ne $expectedPkg -or $projId -ne 'ess-multigame-notifications') {
  throw "MISMATCH! clients=$($json.client.Count) pkg=$clientPkg proj=$projId"
}
Write-Output "VERIFIED: pkg=$clientPkg appId=$appId sha256=$((Get-FileHash $dst -Algorithm SHA256).Hash)"
```

---

### File 3 — `Assets/Plugins/Android/AndroidManifest.xml` (Safe Merge)

**NEVER overwrite an existing `AndroidManifest.xml`!** Keep existing AdMob `APPLICATION_ID`, `UnityPlayerGameActivity` / `UnityPlayerActivity`, OAuth/deep-link intent filters, and `android:usesCleartextTraffic="false"`. Merge **ONLY** these 4 blocks (replace `ess_yourgame_alerts` with the game's exact `DefaultChannelId` from Section 2):

```xml
<!-- 1. Inside <manifest> (alongside INTERNET / AD_ID) -->
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

<!-- 2. On <application> ensure cleartext HTTP is disabled in production -->
<!-- android:usesCleartextTraffic="false" -->

<!-- 3. Inside <application> (enable Firebase FID mode + default Android notification channel) -->
<meta-data
    android:name="firebase_messaging_installation_id_enabled"
    android:value="true" />
<meta-data
    android:name="com.google.firebase.messaging.default_notification_channel_id"
    android:value="ess_yourgame_alerts" />

<!-- 4. Inside <application> (register ESS Firebase Messaging Service) -->
<service
    android:name="com.ess.notifications.ESSFirebaseMessagingService"
    android:exported="false">
    <intent-filter>
        <action android:name="com.google.firebase.MESSAGING_EVENT" />
    </intent-filter>
</service>
```

---

### File 4 — `Assets/Plugins/Android/baseProjectTemplate.gradle`

#### For Unity 6 (`6000.3.x` / `6000.6.x` — AGP `9.x` / `8.x` `plugins {}` DSL)
*(Preserve whatever AGP version the Unity editor already uses; only add the `com.google.gms.google-services` line!)*
```groovy
plugins {
    id 'com.android.application' version '9.1.1' apply false
    id 'com.android.library' version '9.1.1' apply false
    id 'com.google.gms.google-services' version '4.6.0' apply false
    **BUILD_SCRIPT_DEPS**
}

tasks.register('clean', Delete) {
    delete rootProject.layout.buildDirectory
}
```

#### For Older Unity 2022 / Unity 6000.0 Using Legacy `buildscript { dependencies { ... } }`
If the game's existing `baseProjectTemplate.gradle` uses `buildscript { dependencies { classpath ... } }` instead of `plugins {}`, add this single line inside `buildscript.dependencies`:
```groovy
classpath 'com.google.gms:google-services:4.4.2'
```
*(Match Gradle/AGP compatibility if AGP < 8.6; AGP 9.x uses `4.6.0`.)*

---

### File 5 — `Assets/Plugins/Android/mainTemplate.gradle` (Safe Merge)

Inside `dependencies { ... }`, **preserve ALL existing dependencies** (AdMob `23.6.0`, UMP `3.1.0`, Unity Ads, Netcode, etc.) and add these 3 Firebase lines right above `**DEPS**`:

```groovy
dependencies {
    implementation fileTree(dir: 'libs', include: ['*.jar'])
    // ... keep all existing game dependencies (AdMob, UMP, etc.) untouched ...

    // ESS Multi-Game Push Notifications (Firebase Android BoM 35.3.0 -> firebase-messaging 26.0.3 FID + Play Integrity App Check)
    implementation platform('com.google.firebase:firebase-bom:35.3.0')
    implementation 'com.google.firebase:firebase-messaging'
    implementation 'com.google.firebase:firebase-appcheck-playintegrity'
**DEPS**}
```

> **Note:** Enable **Custom Main Gradle Template**, **Custom Base Gradle Template**, and **Custom Launcher Gradle Template** in Unity `Project Settings → Player → Android → Publishing Settings` (or copy the editor's default templates from `Editor/Data/PlaybackEngines/AndroidPlayer/Tools/GradleTemplates/` and merge only these lines!).

---

### File 6 — `Assets/Plugins/Android/launcherTemplate.gradle` (Safe Merge)

Preserve the entire existing `launcherTemplate.gradle` and append **this single line at the very bottom**:

```groovy
// Process game-specific google-services.json copied into :launcher by ESSAndroidGradlePostprocessor
apply plugin: 'com.google.gms.google-services'
```

---

### File 7 — `Assets/Plugins/Android/proguard-user.txt` *(Only If Minify Release / R8 Is Enabled)*

If `minifyRelease` is enabled in the game, append these exact keep rules (copied from `packages/com.ess.multigame-notifications/Runtime/Plugins/Android/proguard-ess-notifications.pro`):

```proguard
# Preserve native Android bridge invoked from Unity C# AndroidJavaClass JNI reflection
-keep class com.ess.notifications.ESSAndroidNotificationBridge {
    public static *;
}

# Preserve FirebaseMessagingService subclass and FID/token lifecycle callbacks
-keep class com.ess.notifications.ESSFirebaseMessagingService {
    public *;
}

# Preserve FirebaseMessaging.register() method when invoked reflectively in FID mode
-keepclassmembers class com.google.firebase.messaging.FirebaseMessaging {
    public *** register();
    public *** getToken();
}

# Preserve Firebase App Check Play Integrity classes invoked reflectively by ESSAndroidNotificationBridge
-keep class com.google.firebase.appcheck.FirebaseAppCheck {
    public static *** getInstance();
    public static *** getInstance(com.google.firebase.FirebaseApp);
    public *** installAppCheckProviderFactory(com.google.firebase.appcheck.AppCheckProviderFactory);
    public *** getAppCheckToken(boolean);
}
-keep class com.google.firebase.appcheck.AppCheckToken {
    public *** getToken();
    public long getExpireTimeMillis();
}
-keep class com.google.firebase.appcheck.AppCheckProviderFactory { *; }
-keep class com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory {
    public static *** getInstance();
}
-keep class com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory {
    public static *** getInstance();
}
```

---

### File 8 — `Assets/Scripts/Push/ESSGamePush.asmdef` *(If the Game Uses Assembly Definitions)*

If the game uses `.asmdef` files, add `ESSGamePush.asmdef` in `Assets/Scripts/Push/`:

```json
{
  "name": "ESS.GamePush",
  "rootNamespace": "ESS.GamePush",
  "references": [
    "ESS.MultiGameNotifications"
  ],
  "includePlatforms": [],
  "excludePlatforms": [],
  "allowUnsafeCode": false,
  "overrideReferences": false,
  "precompiledReferences": [],
  "autoReferenced": true,
  "defineConstraints": [],
  "versionDefines": [],
  "noEngineReferences": false
}
```
*(If the game has NO `.asmdef` files in `Assets/Scripts/`, Unity's default `Assembly-CSharp` automatically references `ESS.MultiGameNotifications` because `autoReferenced: true` is set in the UPM package!)*

---

### File 9 — `Assets/Scripts/Push/ESSGamePushBootstrap.cs` (COMPLETE Production Code)

Drop this file into `Assets/Scripts/Push/ESSGamePushBootstrap.cs` and **change ONLY the 6 constants at the top** using Section 2.

> **Important Production Lesson Baked In:** `PermissionPromptMode = ESSPermissionPromptMode.PromptOnceOnFirstInit` is set by default so Android 13–17 players automatically see the one-time **"Allow notifications?"** dialog on first launch (never nags if denied), and immediately sync `GRANTED` to the backend upon tapping Allow!

```csharp
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using ESS.MultiGameNotifications.Core;
using ESS.MultiGameNotifications.Networking;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;

namespace ESS.GamePush
{
    public static class ESSGamePushBootstrap
    {
        // =========================================================================
        // CHANGE ONLY THESE 6 CONSTANTS PER GAME (FROM SECTION 2 MASTER TABLE)
        // =========================================================================
        private const string GameDisplayName       = "The Snack & Ladder Multiplayer";
        private const string ExpectedPackageName   = "com.emperorsmartsolutions.snackandladdermultiplayer";
        private const string ExpectedFirebaseAppId = "1:403886749307:android:1efc5c0c0117d12e96d4de";
        private const string DefaultChannelId      = "ess_snack_ladder_alerts";
        private const string DefaultChannelName    = "Snack & Ladder Alerts";
        private const string GameDeepLinkScheme    = "snackladder";

        // Shared central ESS infrastructure (NEVER change for approved games)
        private const string CentralFirebaseProjectId = "ess-multigame-notifications";
        private const string CentralBackendBaseUrl    = "https://push-api.emperorsmartsolutions.com";

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void InitializePushNotifications()
        {
            ESSNotificationSettings settings = ScriptableObject.CreateInstance<ESSNotificationSettings>();
            settings.GameDisplayName           = GameDisplayName;
            settings.ExpectedPackageName       = ExpectedPackageName;
            settings.ExpectedFirebaseProjectId = CentralFirebaseProjectId;
            settings.ExpectedFirebaseAppId     = ExpectedFirebaseAppId;

            settings.BackendBaseUrl            = CentralBackendBaseUrl;
            settings.RegistrationEndpointPath  = "/api/v1/installations/register";
            settings.RevocationEndpointPath    = "/api/v1/installations/revoke";
            settings.TelemetryEndpointPath     = "/api/v1/events/ingest";
            settings.HeartbeatEndpointPath     = "/api/v1/installations/heartbeat";
            settings.SessionHeartbeatIntervalMinutes = 15;
            settings.AllowCleartextHttpInDevBuilds = false;

            settings.EnableNotifications       = true;
            settings.EnableBackendRegistration = true;
            settings.EnableTelemetryReporting  = true;
#if DEVELOPMENT_BUILD
            settings.EnableDebugLogging        = true;
#else
            settings.EnableDebugLogging        = false;
#endif
            // AutoDetect picks NativeAndroidFidBridge on Android and ESSiOSPushProvider on iOS cleanly
            settings.ProviderPreference        = ESSPushProviderPreference.AutoDetect;

            // Production App Check (Play Integrity on Android / App Attest on iOS — ZERO static secrets)
            settings.EnablePlayIntegrityAppCheck  = true;
            settings.EnableAppleAppCheck          = true;
            settings.AllowDebugAppCheckInDevBuilds = false;

            // Prompt Android 13-17 / iOS notification permission cleanly ONCE on first launch
            settings.PermissionPromptMode      = ESSPermissionPromptMode.PromptOnceOnFirstInit;
            settings.DefaultChannelId          = DefaultChannelId;
            settings.DefaultChannelName        = DefaultChannelName;
            settings.DefaultChannelDescription = $"Daily rewards, events, and updates for {GameDisplayName}.";
            settings.AllowedDeepLinkSchemes    = new[] { "essgame", GameDeepLinkScheme, "https" };
            settings.AutoOpenHttpsClickUrls    = true;
            settings.ReservedNonPushDeepLinkPrefixes = new[] { "carromclash://oauth" };

            IESSAttestationProvider attestationProvider = null;

#if DEVELOPMENT_BUILD
            // Compiled ONLY in local Development QA builds — 100% stripped from Play Store Release AABs!
            // Never commit `ess_pilot_dev_override.json` to Git or leave it in Assets/Resources/.
            TextAsset devOverride = Resources.Load<TextAsset>("ess_pilot_dev_override");
            if (devOverride != null && !string.IsNullOrWhiteSpace(devOverride.text))
            {
                Dictionary<string, object> parsed = ESSJsonCodec.ParseObject(devOverride.text, out _);
                string tunnelUrl = ESSJsonCodec.GetString(parsed, "backendBaseUrl");
                string devToken  = ESSJsonCodec.GetString(parsed, "devAttestationToken");
                if (!string.IsNullOrWhiteSpace(tunnelUrl) && tunnelUrl.StartsWith("https://"))
                {
                    settings.BackendBaseUrl = tunnelUrl.Trim();
                    ESSNotificationLogger.Info($"{GameDisplayName} [DEV]: Using QA HTTPS backend {settings.BackendBaseUrl}");
                }
                if (!string.IsNullOrWhiteSpace(devToken))
                {
                    attestationProvider = new DevQaAttestationProvider(devToken.Trim());
                }
            }
#endif

            ESSNotificationManager manager = ESSNotificationManager.EnsureInstance(settings, autoInitialize: false);

            manager.OnRegistrationUpdated += reg =>
            {
                ESSNotificationLogger.Info(
                    $"{GameDisplayName} push registered ({reg.RegistrationType}, {ESSNotificationLogger.MaskIdentifier(reg.Identifier)}).");
            };

            manager.OnRegistrationFailed += err =>
            {
                ESSNotificationLogger.Warn($"{GameDisplayName} push registration deferred: [{err.Code}] {err.Message}");
            };

            manager.OnForegroundNotification += payload =>
            {
                // Optional: show non-intrusive in-game banner (never interrupt active gameplay)
                ESSNotificationLogger.Info($"{GameDisplayName} foreground push: {payload.Title}");
            };

            manager.OnNotificationOpened += payload =>
            {
                ESSNotificationLogger.Info($"{GameDisplayName} opened from push campaign '{payload.CampaignId}'.");
            };

            manager.OnDeepLinkRequested += (deepLink, _payload) =>
            {
                // Optional: route to rewards / tournament / store screen based on deepLink
                ESSNotificationLogger.Info($"{GameDisplayName} validated push deep link: {deepLink}");
            };

            // Initialize asynchronously without blocking gameplay (Play Integrity auto-wired by v1.1.0)
            _ = manager.InitializeAsync(settings, attestationProvider);
        }

        /// <summary>
        /// Optional helper if you ever switch PermissionPromptMode to ManualOnly and trigger after tutorial.
        /// Safe no-op on Android 12 and below or if already granted/denied.
        /// </summary>
        public static void RequestPermissionAtGoodMoment()
        {
            ESSNotificationManager.Instance?.RequestNotificationPermission();
        }

#if DEVELOPMENT_BUILD
        private sealed class DevQaAttestationProvider : IESSAttestationProvider
        {
            private readonly string _token;

            public DevQaAttestationProvider(string token) => _token = token;

            public Task<ESSAttestationProof> GetAttestationProofAsync(string packageName, CancellationToken cancellationToken)
            {
                return Task.FromResult(new ESSAttestationProof
                {
                    HeaderName   = "X-ESS-Dev-Attestation",
                    TokenValue   = _token,
                    ProviderType = "DEV_PILOT"
                });
            }
        }
#endif
    }
}
```

---

### File 10 — `Assets/Scripts/Push/Editor/ESSGamePushEditorHelper.cs` (Editor Validator & Settings Generator)

This creates `Assets/Resources/ESSNotificationSettings.asset` (which the SDK's build-time `ESSAndroidPushPreprocessValidator` & `ESSAndroidGradlePostprocessor` read to validate `google-services.json` and automatically copy it into Gradle `:launcher` on every Android build!).

Change the **same 6 constants** at the top:

```csharp
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using ESS.MultiGameNotifications.Core;
using ESS.MultiGameNotifications.Editor;
using UnityEditor;
using UnityEngine;

namespace ESS.GamePush.Editor
{
    public static class ESSGamePushEditorHelper
    {
        private const string AssetPath             = "Assets/Resources/ESSNotificationSettings.asset";
        private const string GameDisplayName       = "The Snack & Ladder Multiplayer";
        private const string ExpectedPackageName   = "com.emperorsmartsolutions.snackandladdermultiplayer";
        private const string ExpectedFirebaseAppId = "1:403886749307:android:1efc5c0c0117d12e96d4de";
        private const string DefaultChannelId      = "ess_snack_ladder_alerts";
        private const string DefaultChannelName    = "Snack & Ladder Alerts";
        private const string GameDeepLinkScheme    = "snackladder";

        [MenuItem("Emperor/Push Notifications/1. Generate or Sync ESSNotificationSettings.asset")]
        public static ESSNotificationSettings EnsureSettingsAsset()
        {
            Directory.CreateDirectory(Path.GetFullPath(Path.Combine(Application.dataPath, "Resources")));
            ESSNotificationSettings asset = AssetDatabase.LoadAssetAtPath<ESSNotificationSettings>(AssetPath);
            if (asset == null)
            {
                asset = ScriptableObject.CreateInstance<ESSNotificationSettings>();
                AssetDatabase.CreateAsset(asset, AssetPath);
            }

            asset.GameDisplayName               = GameDisplayName;
            asset.ExpectedPackageName           = ExpectedPackageName;
            asset.ExpectedFirebaseProjectId     = "ess-multigame-notifications";
            asset.ExpectedFirebaseAppId         = ExpectedFirebaseAppId;
            asset.BackendBaseUrl                = "https://push-api.emperorsmartsolutions.com";
            asset.RegistrationEndpointPath      = "/api/v1/installations/register";
            asset.RevocationEndpointPath        = "/api/v1/installations/revoke";
            asset.TelemetryEndpointPath         = "/api/v1/events/ingest";
            asset.HeartbeatEndpointPath         = "/api/v1/installations/heartbeat";
            asset.SessionHeartbeatIntervalMinutes = 15;
            asset.AllowCleartextHttpInDevBuilds = false;
            asset.EnableNotifications           = true;
            asset.EnableBackendRegistration     = true;
            asset.EnableTelemetryReporting      = true;
            asset.EnableDebugLogging            = false;
            asset.ProviderPreference            = ESSPushProviderPreference.AutoDetect;
            asset.EnablePlayIntegrityAppCheck   = true;
            asset.EnableAppleAppCheck           = true;
            asset.AllowDebugAppCheckInDevBuilds = false;
            asset.PermissionPromptMode          = ESSPermissionPromptMode.PromptOnceOnFirstInit;
            asset.DefaultChannelId              = DefaultChannelId;
            asset.DefaultChannelName            = DefaultChannelName;
            asset.DefaultChannelDescription     = $"Daily rewards, events, and updates for {GameDisplayName}.";
            asset.AllowedDeepLinkSchemes        = new[] { "essgame", GameDeepLinkScheme, "https" };
            asset.AutoOpenHttpsClickUrls        = true;
            asset.ReservedNonPushDeepLinkPrefixes = new[] { "carromclash://oauth" };

            EditorUtility.SetDirty(asset);
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            Debug.Log($"[ESS Push] Synced {AssetPath} for {GameDisplayName} ({ExpectedPackageName}).");
            return asset;
        }

        [MenuItem("Emperor/Push Notifications/2. Validate Push Setup Or Throw")]
        public static void ValidatePushSetupOrThrow()
        {
            ESSNotificationSettings settings = EnsureSettingsAsset();
            string projectRoot = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
            IReadOnlyList<ESSValidationIssue> issues = ESSNotificationValidator.ValidateProject(settings, projectRoot);

            foreach (ESSValidationIssue issue in issues)
            {
                Debug.Log($"[ESS Push] [{issue.Severity}] [{issue.Code}] {issue.Message}");
            }

            List<ESSValidationIssue> errors = issues.Where(i => i.Severity == ESSValidationSeverity.Error).ToList();
            if (errors.Count > 0)
            {
                throw new Exception("ESS Push validation failed:\n- " +
                    string.Join("\n- ", errors.Select(e => $"{e.Code}: {e.Message}")));
            }

            Debug.Log($"[ESS Push] PASS: {GameDisplayName} push integration validated cleanly.");
        }
    }
}
```

---

## 5. Native Android Firebase Code Reference (Inside Shared Package)

You do **not** need to copy these into games — they are already compiled automatically from `D:\push-admin\packages\com.ess.multigame-notifications\Runtime\Plugins\Android\`. Included here so you know exactly how Android FID registration, Play Integrity App Check, and foreground/background messaging work under the hood:

### 5.1 How FID Registration & Receiving Works (`ESSFirebaseMessagingService.java`)
- **`onRegistered(String installationId)`:** Invoked automatically by `firebase-messaging >= 25.1.0` (`BoM 35.3.0`) when `firebase_messaging_installation_id_enabled = true` is in `AndroidManifest.xml`. Passes the 22-char **FID** to `ESSAndroidNotificationBridge.onServiceRegistration(ctx, fid, "FID")` (cached in `SharedPreferences` if Unity hasn't finished booting yet).
- **`onUnregistered(String installationId)`:** Cleans up cached FID and notifies Unity to call `/api/v1/installations/revoke`.
- **`onNewToken(String token)`:** Ignored whenever FID mode is enabled (prevents ever mixing or mislabeling legacy FCM tokens as FIDs!).
- **`onMessageReceived(RemoteMessage remoteMessage)`:**
  - If the game is in the **foreground**: sends the notification payload straight to Unity (`OnForegroundNotification`) without posting a duplicate system tray alert.
  - If the game is in the **background** (data-only payload): posts a clean single notification on the game's `DefaultChannelId`.
  - For standard notification+data payloads while backgrounded or terminated: Android / FCM renders the system notification automatically on `default_notification_channel_id`, and tapping it triggers `dispatchPendingLaunchNotification()` on startup/resume!

### 5.2 How Play Integrity App Check Works (`ESSAndroidNotificationBridge.java`)
- `initializeAppCheck(false)` installs `PlayIntegrityAppCheckProviderFactory.getInstance()` into `FirebaseAppCheck.getInstance()` via reflection (so non-Play-Integrity builds never crash).
- `requestAppCheckToken(requestId, false)` calls `FirebaseAppCheck.getInstance().getAppCheckToken(false)` asynchronously and returns a short-lived Google-signed JWT (`token`, `expireTimeMs`) to `ESSAndroidAppCheckAttestationProvider` in C#.
- `ESSNotificationApiClient` attaches `X-Firebase-AppCheck: <JWT>` to `POST https://push-api.emperorsmartsolutions.com/api/v1/installations/register`.
- NestJS `GameHmacGuard` verifies that JWT cryptographically using Firebase Admin SDK `getAppCheck().verifyToken(jwt)` → extracts the authoritative `firebaseAppId` → maps it to the exact game in PostgreSQL → encrypts the FID with AES-256-GCM → returns a short-lived scoped installation Bearer credential (`ess_inst_...`) for future heartbeats/events!

---

## 6. Mandatory Firebase Console & Google Play Console Setup (Per Game)

> **CRITICAL PRODUCTION RULE:** Firebase App Check with Play Integrity **FAILS SILENTLY ON REAL PHONES** unless **BOTH** Firebase Console AND Google Play Console are configured! Follow all 3 steps below for EVERY game before testing on a phone:

### Step 6.1 — Add ALL App Signing & Upload SHA Fingerprints in Firebase Console
1. Open **Google Play Console** (`karanmack5356@gmail.com`) → select your game → **Test and release → Setup → App signing**.
2. Copy **ALL** certificate fingerprints listed there:
   - **App signing key certificate (Classical — In use):** `SHA-256` & `SHA-1` *(MANDATORY for Google Play installs!)*
   - **App signing key certificate (Post-quantum — if Quantum-ready beta is active):** `SHA-256` & `SHA-1`
   - **Previous / Original App signing key (if present):** `SHA-256` & `SHA-1`
   - **Upload key certificate:** `SHA-256` & `SHA-1`
3. Open **Firebase Console** (`emperorsmartsolutions@gmail.com`) → `ESS-MULTIGAME-NOTIFICATIONS` (`ess-multigame-notifications`) → **Project Settings → General** → select this game's Android app (`1:403886749307:android:...`) → **Add fingerprint** for every SHA-256 & SHA-1 above.

### Step 6.2 — Register Play Integrity in Firebase App Check
1. Open **Firebase Console** (`emperorsmartsolutions@gmail.com`) → `ess-multigame-notifications` → **Build → App Check → Apps**.
2. Find this game's Android app → click **Register** → expand **Play Integrity**.
3. Confirm the Play App Signing SHA-256 fingerprint(s) auto-populate → leave Token TTL at **1 hour** → click **Save**.
4. Verify the row shows **Registered** (`Play Integrity`). *(Do NOT toggle global Firebase API enforcement unless intended; our NestJS backend verifies the Play Integrity JWT directly.)*

### Step 6.3 — Link Cloud Project in Google Play Console (**MANDATORY!**)
> Without this step, Google Play rejects Play Integrity token requests on the user's phone before the game can even contact `push-api.emperorsmartsolutions.com`!

1. *(Already done once project-wide — verify only if needed):* `playintegrity.googleapis.com` is **Enabled** on GCP project `ess-multigame-notifications` (`403886749307`).
2. Because Google Play Console (`5145311255474142610`) is under `karanmack5356@gmail.com` while GCP `403886749307` is owned by `emperorsmartsolutions@gmail.com` (with `karanmack5356@gmail.com` as `Viewer`), linking in Play Console requires one of these two clean methods:
   - **Method A (Zero permanent IAM change — verified on InkClash):**
     1. Under `emperorsmartsolutions@gmail.com` in GCP IAM (`https://console.cloud.google.com/iam-admin/iam?project=ess-multigame-notifications`), temporarily change `karanmack5356@gmail.com` from `Viewer` → `Editor`.
     2. Under `karanmack5356@gmail.com` in **Google Play Console** → your game → **Protected with Play (or App integrity) → Play Integrity API** → refresh → click **Link Cloud project** → choose **`ESS-MULTIGAME-NOTIFICATIONS` (`403886749307`)** → click **Link project**.
     3. **Immediately** revert `karanmack5356@gmail.com` in GCP IAM back from `Editor` → **`Viewer`**! Reload Play Console to confirm `ESS-MULTIGAME-NOTIFICATIONS (403886749307)` remains **Linked** (`10,000/day` quota, App licensing + Application integrity + Device integrity **On**).
   - **Method B (Best for doing all remaining games at once):**
     - In Google Play Console → **Users and permissions**, invite `emperorsmartsolutions@gmail.com` with App integrity access so `emperorsmartsolutions@gmail.com` can link `403886749307` directly for every game with zero GCP IAM toggles.

---

## 7. Adding a Brand-New Future Game (#18+, e.g. Ludo Vibe)

You need **ZERO backend code changes** and **ZERO VPS restarts** to add any future game:

1. **Register Android App in Firebase (`ess-multigame-notifications`):**
   - Open Firebase Console (`emperorsmartsolutions@gmail.com`) → `ess-multigame-notifications` → **Project Settings → Add app → Android**.
   - Enter exact **Android package name** (matching Play Console) and Game Display Name.
   - Download `google-services.json` and save an immutable copy to:
     `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<new_slug>\google-services.json`.
   - Record its new `mobilesdk_app_id` (`1:403886749307:android:...`).
2. **Register Game in Central Push Admin Panel (`https://push.emperorsmartsolutions.com/games`):**
   - Click **+ Add Game**.
   - Fill: Display Name, exact Package ID, Firebase Project (`ess-multigame-notifications`), exact Firebase Android App ID (`1:403886749307:android:...`), Default Channel ID (e.g. `ess_ludovibe_alerts`), Deep Link Scheme (`ludovibe`), Current Version, and toggle **Targeting Enabled** ON once ready.
3. **Integrate Unity SDK & Link Play Integrity:**
   - Follow Sections 4, 6, and 8 of this guide!

---

## 8. Building, Verifying (24-Check Forensic Script) & Releasing Signed AABs

### 8.1 Pre-Build Release Checklist
- [ ] Bump `PlayerSettings.bundleVersion` (`versionName`) and `PlayerSettings.Android.bundleVersionCode` (`versionCode` strictly higher than Play Console's highest uploaded bundle!).
- [ ] Confirm **ZERO** `ess_pilot_dev_override*` files exist anywhere inside `Assets/`.
- [ ] Confirm **ZERO** `firebase-service-account.json` or keystore passwords exist inside the Unity project or Git.
- [ ] Confirm AdMob `APPLICATION_ID` in `AndroidManifest.xml` is the game's real Production AdMob ID (NEVER Google test ID `ca-app-pub-3940256099942544`).
- [ ] Run **Emperor → Push Notifications → 2. Validate Push Setup Or Throw** + full Unity EditMode & PlayMode tests.
- [ ] Build signed `.aab` (`IL2CPP`, `ARM64 + ARMv7`, `minSdk >= 25`, `targetSdk = Auto/35+`) using that game's permanent Play Upload Keystore from `C:\Users\SYSTEM3\.ess-vault\` (passed via env vars, never committed to Git).
- [ ] Save a versioned copy like `<GameName>_vX.Y.Z_vcN.aab` so you never upload a stale bundle by mistake.

### 8.2 Copy-Paste 24-Check Forensic AAB Audit Script (PowerShell)

Run this on **EVERY** signed `.aab` before uploading to Google Play Console (edit only the 6 variables at the top):

```powershell
$ErrorActionPreference = 'Stop'

# === SET THESE 6 VALUES FOR THE GAME YOU BUILT ===
$aabPath            = 'D:\YourGame\Builds\Android\YourGame_v1.0.1_vc2.aab'
$expectedPkg        = 'com.emperorsmartsolutions.snackandladdermultiplayer'
$expectedVersion    = '1.0.1'
$expectedAppId      = '1:403886749307:android:1efc5c0c0117d12e96d4de'
$expectedChannelId  = 'ess_snack_ladder_alerts'
$expectedAdmobAppId = '' # Optional: e.g. 'ca-app-pub-9661048212416719~...' (leave empty if game has no AdMob)

$jarsigner = (Get-Command jarsigner -ErrorAction SilentlyContinue).Source
if (-not $jarsigner) { $jarsigner = 'C:\tools\jdk-17\bin\jarsigner.exe' }

Write-Output "AAB_SIZE_MB=$([math]::Round((Get-Item $aabPath).Length / 1MB, 2))"
Write-Output "AAB_SHA256=$((Get-FileHash $aabPath -Algorithm SHA256).Hash)"

$jsText = ((& $jarsigner -verify -verbose -certs $aabPath 2>&1) | Out-String)
Write-Output ("JAR_VERIFIED=" + ($jsText -match 'jar verified'))

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($aabPath)
try {
  $entries = $zip.Entries
  $abis = $entries | Where-Object { $_.FullName -like 'base/lib/*/libil2cpp.so' } | ForEach-Object { $_.FullName }
  Write-Output ("NATIVE_ABIS=" + ($abis -join ', '))
  Write-Output ("HAS_DEV_OVERRIDE=" + (($entries | Where-Object { $_.FullName -match 'ess_pilot_dev_override' }).Count -gt 0))
  Write-Output ("HAS_SERVICE_ACCOUNT=" + (($entries | Where-Object { $_.FullName -match 'service-account|private_key' }).Count -gt 0))

  $fcm=$false; $ess=$false; $ac=$false; $pi=$false; $leaks=0
  foreach ($e in ($entries | Where-Object { $_.FullName -like 'base/dex/*.dex' })) {
    $ms = New-Object IO.MemoryStream; $s = $e.Open(); $s.CopyTo($ms); $s.Close()
    $t = [Text.Encoding]::ASCII.GetString($ms.ToArray()); $ms.Dispose()
    if ($t.Contains('Lcom/google/firebase/messaging/FirebaseMessaging;')) { $fcm = $true }
    if ($t.Contains('Lcom/ess/notifications/ESSFirebaseMessagingService;')) { $ess = $true }
    if ($t.Contains('Lcom/google/firebase/appcheck/FirebaseAppCheck;')) { $ac = $true }
    if ($t.Contains('Lcom/google/firebase/appcheck/playintegrity/PlayIntegrityAppCheckProviderFactory;')) { $pi = $true }
    if ($t.Contains('BEGIN PRIVATE KEY') -or $t.Contains('firebase-adminsdk')) { $leaks++ }
  }
  Write-Output "DEX_FCM=$fcm DEX_ESS=$ess DEX_APPCHECK=$ac DEX_PLAY_INTEGRITY=$pi DEX_SECRET_LEAKS=$leaks"

  $msM = New-Object IO.MemoryStream; $sM = $zip.GetEntry('base/manifest/AndroidManifest.xml').Open(); $sM.CopyTo($msM); $sM.Close()
  $mTxt = [Text.Encoding]::UTF8.GetString($msM.ToArray()); $msM.Dispose()
  $msR = New-Object IO.MemoryStream; $sR = $zip.GetEntry('base/resources.pb').Open(); $sR.CopyTo($msR); $sR.Close()
  $rTxt = [Text.Encoding]::UTF8.GetString($msR.ToArray()); $msR.Dispose()
  $msG = New-Object IO.MemoryStream; $sG = $zip.GetEntry('base/assets/bin/Data/Managed/Metadata/global-metadata.dat').Open(); $sG.CopyTo($msG); $sG.Close()
  $gTxt = [Text.Encoding]::ASCII.GetString($msG.ToArray()); $msG.Dispose()

  Write-Output ("MANIFEST_PKG=" + $mTxt.Contains($expectedPkg) + " VER=" + $mTxt.Contains($expectedVersion) + " FID=" + $mTxt.Contains('firebase_messaging_installation_id_enabled') + " CHANNEL=" + $mTxt.Contains($expectedChannelId) + " POST_NOTIF=" + $mTxt.Contains('POST_NOTIFICATIONS') + " ADMOB_TEST_LEAK=" + $mTxt.Contains('ca-app-pub-3940256099942544'))
  if ($expectedAdmobAppId) { Write-Output ("MANIFEST_ADMOB_PROD=" + $mTxt.Contains($expectedAdmobAppId)) }
  Write-Output ("RES_PROJ=" + $rTxt.Contains('ess-multigame-notifications') + " APP_ID=" + $rTxt.Contains($expectedAppId) + " SENDER=" + $rTxt.Contains('403886749307') + " CARROM_LEAK=" + $rTxt.Contains('carrom-clash'))
  Write-Output ("META_PROD_URL=" + $gTxt.Contains('https://push-api.emperorsmartsolutions.com') + " TRYCF_LEAK=" + $gTxt.Contains('trycloudflare.com') + " PRIVKEY_LEAK=" + $gTxt.Contains('BEGIN PRIVATE KEY'))
} finally {
  $zip.Dispose()
}
```

**All checks MUST match:**
- `JAR_VERIFIED=True`, both `arm64-v8a` & `armeabi-v7a` present
- `DEX_FCM=True`, `DEX_ESS=True`, `DEX_APPCHECK=True`, `DEX_PLAY_INTEGRITY=True`, `DEX_SECRET_LEAKS=0`
- `MANIFEST_PKG=True`, `VER=True`, `FID=True`, `CHANNEL=True`, `POST_NOTIF=True`, `ADMOB_TEST_LEAK=False`
- `RES_PROJ=True`, `APP_ID=True`, `SENDER=True`, `CARROM_LEAK=False`
- `META_PROD_URL=True`, `TRYCF_LEAK=False`, `PRIVKEY_LEAK=False`, `HAS_DEV_OVERRIDE=False`, `HAS_SERVICE_ACCOUNT=False`

### 8.3 Safe Google Play Rollout Workflow
1. Upload the verified `.aab` to **Internal testing** first (`Emperor Employees` tester list).
2. Uninstall any old sideloaded/debug APK on your Android phone, opt in via the Internal Testing URL, and install the new version from **Google Play**.
3. Open the game → tap **Allow** on the notification prompt → confirm your phone appears automatically in **`https://push.emperorsmartsolutions.com/devices`** as **`APP_CHECK_VERIFIED`** (`GRANTED`).
4. Send a real single-game test notification from **`https://push.emperorsmartsolutions.com/send`** → verify lock-screen delivery (background & closed app) and tap/deep-link open.
5. Promote the verified build to **Production**!

---

## 9. Central Backend API Contract & Security Flow

| Endpoint | Auth Header | Purpose |
| :--- | :--- | :--- |
| `POST /api/v1/installations/register` | `X-Firebase-AppCheck: <Play Integrity JWT>` | Registers or updates an installation (`installationUuid`, `registrationType: "FID"`, `installationId`, `packageName`, `firebaseAppId`, `appVersion`, `permissionStatus`, `osVersion`, `deviceModel`, `locale`, `timezone`). Returns short-lived scoped credential `ess_inst_...`. |
| `POST /api/v1/installations/refresh` | `X-Firebase-AppCheck` or `Authorization: Bearer ess_inst_...` | Updates rotated FID and rotates scoped credential. |
| `POST /api/v1/installations/heartbeat` | `Authorization: Bearer ess_inst_...` | Updates `lastSeenAt`, `appVersion`, `permissionStatus`. |
| `POST /api/v1/installations/revoke` | `Authorization: Bearer ess_inst_...` | Marks installation `REVOKED` so future campaigns immediately exclude it. |
| `POST /api/v1/events/ingest` | `Authorization: Bearer ess_inst_...` | Records honest client telemetry (`notification_received`, `notification_opened`). |

**Honest Telemetry States (Never Confuse Acceptance With Delivery):**
`CREATED` → `SUBMITTED` → `FCM_ACCEPTED` *(Google FCM HTTP v1 accepted the request)* → `DELIVERED` / `DISPLAYED` *(telemetry)* → `OPENED` *(telemetry when user taps notification)*.

---

## 10. Real-World Troubleshooting Playbook (Every Lesson Learned Live)

| Symptom | Exact Root Cause | Verified Fix |
| :--- | :--- | :--- |
| **Sent from `push.emperorsmartsolutions.com/send`, phone got nothing** | `0` devices registered in Production (`/devices` shows `0`), so `notification_deliveries = 0`. | Confirm (1) phone installed the **new Play-signed version** (not old Play build / not sideloaded APK), (2) **Play Integrity API is linked** in Play Console (Step 6.3), and (3) you opened the app once & saw `1 active` on `/devices` before sending. |
| **Phone opens Play-installed build, but NEVER shows up in `/devices`** | Missing **Play Console → Play Integrity API → Link Cloud project `403886749307`**, OR missing **App Signing Classical SHA-256** in Firebase Console. | Complete **ALL 3** steps in Section 6 (App Signing SHA-256 + Firebase App Check Register + Play Console Play Integrity API Link). |
| **Play Console "Link Cloud project" fails with `HTTP 403`** | Play Console account (`karanmack5356@gmail.com`) is only `Viewer` on GCP `403886749307`. | Use **Method A** in Step 6.3 (temporarily set `Editor` → click Link → immediately revert back to `Viewer`) or **Method B** (invite `emperorsmartsolutions@gmail.com` to Play Console). |
| **Phone registers in `/devices`, but shows `NOT_DETERMINED` and hides banners on Android 13–17** | `PermissionPromptMode` was left as `ManualOnly` with no code calling `RequestPermissionAtGoodMoment()`. | Set `PermissionPromptMode = ESSPermissionPromptMode.PromptOnceOnFirstInit` in `ESSGamePushBootstrap.cs` & `ESSNotificationSettings.asset` (already fixed in Section 4!). |
| **Sideloaded local APK fails registration on Production (`401 ATTESTATION_INVALID`)** | Expected security behavior! Production enforces `ALLOW_DEV_UNATTESTED_REGISTRATION=false` and Play Integrity rejects non-Play-installed APKs. | Always test Production registration via **Google Play Internal Testing** (never raw sideloaded APKs). |
| **Login says `Invalid email or password.` on Production** | Local `.env` password (`http://127.0.0.1:3400`) and Production password (`https://push.emperorsmartsolutions.com`) are separate! | Use password from `C:\Users\SYSTEM3\.ess-vault\push-firebase\prod-vps-admin-credentials.txt` for Production. |
| **Game has existing custom sound channel (like InkClash `emperor_duel_alerts`)** | Creating the channel with default sound first would lock out custom sound on Android 8+. | Register the custom channel in `Awake()` (which runs before `AfterSceneLoad`), AND set `DefaultChannelId` + manifest `default_notification_channel_id` to that exact same channel ID. |
| **`Carrom Clash` shows disabled in `/send`** | Intentional! `Carrom Clash` stays on `MIGRATION_HOLD` (`carrom-clash-c3efc`) to protect its live GA4 analytics until separately approved. | Do NOT enable targeting or overwrite Carrom Clash's `google-services.json`. |

---

## 11. One-Prompt Antigravity Template for Next Games

Copy-paste this exact prompt inside any of your remaining Unity game workspaces (replace `<GAME_NAME>` and `<PACKAGE_ID>` from Section 2):

```text
Integrate ESS Multi-Game Push Notifications into <GAME_NAME> (<PACKAGE_ID>) by strictly following:
D:\push-admin\MASTER_GAME_PUSH_INTEGRATION_GUIDE.md

Requirements:
1. First perform a read-only audit of this Unity project (Unity version, exact Package ID, existing Firebase/AdMob/UMP/Unity Ads/Notification libraries, Gradle templates, AndroidManifest.xml, signing keystore, and existing git status).
2. Reference the existing shared UPM package D:\push-admin\packages\com.ess.multigame-notifications (v1.4.0, namespace ESS.MultiGameNotifications) in Packages/manifest.json via relative file: path — DO NOT duplicate any SDK C# or Java classes.
3. Copy ONLY this game's verified single-client google-services.json from C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\google-services.json into Assets/Plugins/Android/google-services.json (back up any existing file first).
4. Merge AndroidManifest.xml and Gradle templates (firebase-bom:35.3.0, firebase-messaging, firebase-appcheck-playintegrity, google-services plugin) while 100% preserving existing gameplay, scenes, AdMob App IDs/units, UMP, audio, deep links, and signing configs.
5. Add Assets/Scripts/Push/ESSGamePushBootstrap.cs (with PromptOnceOnFirstInit + EnablePlayIntegrityAppCheck = true + https://push-api.emperorsmartsolutions.com) and Assets/Scripts/Push/Editor/ESSGamePushEditorHelper.cs using the exact 6 constants from Section 2 of the guide.
6. Run ESSNotificationValidator + Unity EditMode/PlayMode tests, build a signed versioned AAB (<GameName>_vX.Y.Z_vcN.aab) with bumped versionName/versionCode, and run the full 24-check forensic AAB audit script (Section 8.2).
7. Remind me to complete Section 6 (Firebase App Signing SHA-256 + App Check Play Integrity + Play Console Play Integrity API link) before uploading to Google Play Internal Testing.
8. Strict safety rules: NEVER embed service-account keys or keystore passwords in Unity/Git/APKs/AABs, NEVER modify Carrom Clash or unrelated games, NEVER upload to Google Play Production without explicit approval.
```

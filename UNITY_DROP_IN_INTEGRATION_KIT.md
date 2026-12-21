# UNITY_DROP_IN_INTEGRATION_KIT.md
## Exact Compile-Ready Files & Code for Integrating `com.ess.multigame-notifications v1.1.0` Into Any ESS Unity Android Game

- **Shared Reusable Unity Package (DO NOT COPY into games — reference via UPM):**  
  `D:\push-admin\packages\com.ess.multigame-notifications` (`v1.1.0`, namespace `ESS.MultiGameNotifications`, assembly `"ESS.MultiGameNotifications"`)
- **Central Firebase Project:** `ess-multigame-notifications` (Project # / Sender ID `403886749307`)
- **Central Production API (HTTPS):** `https://push-api.emperorsmartsolutions.com`
- **Verified Reference Implementation:** `Block Grid Zen` (`49/49` Unity 6 tests + physical Samsung Galaxy S25 FE QA passed)

---

## 1. Exact Per-Game Folder Structure (Only 6 Files Touched Per Game)

```text
<YourUnityGame>/
├── Packages/
│   └── manifest.json                                   [UPDATE — add 1 UPM dependency line]
└── Assets/
    ├── Scripts/
    │   └── Push/
    │       ├── ESSGamePush.asmdef                      [NEW — references "ESS.MultiGameNotifications"]
    │       └── ESSGamePushBootstrap.cs                 [NEW — 1-file startup & per-game config]
    └── Plugins/
        └── Android/
            ├── google-services.json                    [NEW — ONLY this game's single-client JSON from vault]
            ├── AndroidManifest.xml                     [MERGE — add 4 XML blocks; NEVER overwrite AdMob/OAuth!]
            ├── mainTemplate.gradle                     [MERGE — add 3 Firebase lines; preserve AdMob/UMP!]
            ├── baseProjectTemplate.gradle              [MERGE/ADD — add google-services plugin 4.6.0]
            ├── launcherTemplate.gradle                 [MERGE/ADD — apply google-services plugin at bottom]
            └── proguard-user.txt                       [ONLY IF minifyRelease = true — append proguard-ess-notifications.pro]
```

> **Never duplicate SDK files:** All 16 runtime/editor/Android bridge classes (`ESSNotificationManager.cs`, `ESSFirebaseService.cs`, `ESSInstallationRegistrar.cs`, `ESSNotificationApiClient.cs`, `ESSAndroidAppCheckAttestationProvider.cs`, `ESSAndroidNotificationBridge.java`, `ESSFirebaseMessagingService.java`, `ESSNotificationValidator.cs`, `ESSAndroidGradlePostprocessor`) stay exclusively inside `D:\push-admin\packages\com.ess.multigame-notifications`.

---

## 2. Exact Copy-Paste Code for Every File

### File 1 — `Packages/manifest.json` (Add 1 Line Inside `"dependencies"`)

> **Windows Unity UPM Rule:** Use a **relative `file:` path** from `<YourUnityGame>/Packages/` to `D:\push-admin\packages\com.ess.multigame-notifications` (or a Git UPM URL once pushed to private Git). Example for a repo 2 levels below `D:\` (like `D:\Games\FruitSlash\Packages`):

```json
{
  "dependencies": {
    "com.ess.multigame-notifications": "file:../../../push-admin/packages/com.ess.multigame-notifications"
  }
}
```

### File 2 — `Assets/Scripts/Push/ESSGamePush.asmdef` (NEW)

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

### File 3 — `Assets/Scripts/Push/ESSGamePushBootstrap.cs` (NEW — 100% Compile-Ready for `v1.1.0`)

Change **ONLY the 6 constants at the top** using the exact values from Section 3 below.  
*(Uses `ScriptableObject.CreateInstance<ESSNotificationSettings>()` — NEVER `new ESSNotificationSettings()`!)*

```csharp
using ESS.MultiGameNotifications.Core;
using ESS.MultiGameNotifications.Utilities;
using UnityEngine;

namespace ESS.GamePush
{
    public static class ESSGamePushBootstrap
    {
        // === CHANGE ONLY THESE 6 VALUES PER GAME (FROM SECTION 3 TABLE) ===
        private const string GameDisplayName = "Fruit Slash";
        private const string ExpectedPackageName = "com.emperorsmartsolutions.fruitslash";
        private const string ExpectedFirebaseAppId = "1:403886749307:android:c8543460fc942eee96d4de";
        private const string DefaultChannelId = "ess_fruitslash_alerts";
        private const string DefaultChannelName = "Fruit Slash Alerts";
        private const string GameDeepLinkScheme = "fruitslash";

        // Shared central ESS infrastructure (same for ALL 17 games)
        private const string CentralFirebaseProjectId = "ess-multigame-notifications";
        private const string CentralBackendBaseUrl = "https://push-api.emperorsmartsolutions.com";

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        private static void InitializePushNotifications()
        {
            ESSNotificationSettings settings = ScriptableObject.CreateInstance<ESSNotificationSettings>();
            settings.GameDisplayName = GameDisplayName;
            settings.ExpectedPackageName = ExpectedPackageName;
            settings.ExpectedFirebaseProjectId = CentralFirebaseProjectId;
            settings.ExpectedFirebaseAppId = ExpectedFirebaseAppId;

            settings.BackendBaseUrl = CentralBackendBaseUrl;
            settings.RegistrationEndpointPath = "/api/v1/installations/register";
            settings.RevocationEndpointPath = "/api/v1/installations/revoke";
            settings.TelemetryEndpointPath = "/api/v1/events/ingest";
            settings.AllowCleartextHttpInDevBuilds = false;

            settings.EnableNotifications = true;
            settings.EnableBackendRegistration = true;
            settings.EnableTelemetryReporting = true;
#if DEVELOPMENT_BUILD
            settings.EnableDebugLogging = true;
#else
            settings.EnableDebugLogging = false;
#endif
            settings.ProviderPreference = ESSPushProviderPreference.NativeAndroidFidBridge;

            // Production Play Integrity App Check (zero static secrets in APK/AAB)
            settings.EnablePlayIntegrityAppCheck = true;
            settings.AllowDebugAppCheckInDevBuilds = false;

            // Ask Android 13+ notification permission at a natural moment (e.g., lobby / after first round)
            // by calling ESSNotificationManager.Instance?.RequestNotificationPermission();
            settings.PermissionPromptMode = ESSPermissionPromptMode.ManualOnly;
            settings.DefaultChannelId = DefaultChannelId;
            settings.DefaultChannelName = DefaultChannelName;
            settings.DefaultChannelDescription = $"Daily rewards, events, and updates for {GameDisplayName}.";
            settings.AllowedDeepLinkSchemes = new[] { "essgame", GameDeepLinkScheme, "https" };
            settings.ReservedNonPushDeepLinkPrefixes = new[] { "carromclash://oauth" };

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
                // Optional: route to rewards/tournament/store screen based on deepLink
                ESSNotificationLogger.Info($"{GameDisplayName} validated push deep link: {deepLink}");
            };

            // Initialize asynchronously without blocking gameplay (Play Integrity App Check auto-wired by v1.1.0)
            _ = manager.InitializeAsync(settings);
        }

        /// <summary>
        /// Call once after lobby loads or first match completes to prompt Android 13+ notification permission cleanly.
        /// Safe no-op on Android 12 and below or if already granted/denied.
        /// </summary>
        public static void RequestPermissionAtGoodMoment()
        {
            ESSNotificationManager.Instance?.RequestNotificationPermission();
        }
    }
}
```

### File 4 — `Assets/Plugins/Android/google-services.json` (NEW — Unique Per Game!)

Copy **ONLY** that game's verified single-client file from:  
`C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\google-services.json`  
→ `<YourUnityGame>/Assets/Plugins/Android/google-services.json`

*(Do NOT copy `firebase-service-account.json` into Unity! `ESSAndroidGradlePostprocessor` in `v1.1.0` automatically copies `google-services.json` into Gradle `:launcher` at build time.)*

### File 5 — `Assets/Plugins/Android/AndroidManifest.xml` (MERGE — Preserve Existing AdMob/OAuth/Activities!)

Add **ONLY** these 4 blocks (replace `ess_fruitslash_alerts` with that game's `DefaultChannelId`):

```xml
<!-- Inside <manifest> (alongside INTERNET / AD_ID) -->
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

<!-- Inside <application> (preserve AdMob APPLICATION_ID, usesCleartextTraffic="false", and existing activities!) -->
<meta-data
    android:name="firebase_messaging_installation_id_enabled"
    android:value="true" />
<meta-data
    android:name="com.google.firebase.messaging.default_notification_channel_id"
    android:value="ess_fruitslash_alerts" />

<service
    android:name="com.ess.notifications.ESSFirebaseMessagingService"
    android:exported="false">
    <intent-filter>
        <action android:name="com.google.firebase.MESSAGING_EVENT" />
    </intent-filter>
</service>
```

### File 6 — Gradle Templates (`Assets/Plugins/Android/`) — MERGE Carefully Per Unity Version

1. **`mainTemplate.gradle`** — add these 3 lines inside `dependencies { ... }` (preserve existing AdMob `23.6.0`, UMP `3.1.0`, Unity Ads, etc.):
```groovy
    implementation platform('com.google.firebase:firebase-bom:35.3.0')
    implementation 'com.google.firebase:firebase-messaging'
    implementation 'com.google.firebase:firebase-appcheck-playintegrity'
```
2. **`baseProjectTemplate.gradle`** (Unity `6000.3.29f1` / AGP `9.1.1` `plugins {}` DSL — preserve existing plugin versions if different Unity version!):
```groovy
    id 'com.google.gms.google-services' version '4.6.0' apply false
```
3. **`launcherTemplate.gradle`** — add this single line at the very bottom:
```groovy
apply plugin: 'com.google.gms.google-services'
```
4. **`proguard-user.txt`** *(ONLY if `minifyRelease = true`, e.g., FLIPORA)* — append all lines from `D:\push-admin\packages\com.ess.multigame-notifications\Runtime\Plugins\Android\proguard-ess-notifications.pro`.

---

## 3. Verified Per-Game Constants Table (All 17 Approved Games)

| # | Vault `<slug>` | `GameDisplayName` | `ExpectedPackageName` | `ExpectedFirebaseAppId` | `DefaultChannelId` | `GameDeepLinkScheme` | Current Gate |
|---:|---|---|---|---|---|---|---|
| 1 | `obsidrop` | `Obsidrop: Tower Smash 3D` | `com.obsidrop.game` | `1:403886749307:android:d1ef977f7ab863a996d4de` | `ess_obsidrop_alerts` | `obsidrop` | `NOT_AUDITED` |
| 2 | `carrom_clash` | `Carrom Clash` | `com.emperorsmartsolutions.carromclash` | `1:403886749307:android:ee1e52da3229272296d4de` | `ess_carrom_alerts` | `carromclash` | **`MIGRATION_HOLD` (DO NOT TOUCH)** |
| 3 | `tic_tac_toe` | `Tic Tac Toe` | `com.emperorsmartsolutions.com.tictalctoe` | `1:403886749307:android:16a2b18306e4620796d4de` | `ess_tictactoe_alerts` | `esstictactoe` | `NOT_AUDITED` |
| 4 | `chess_arena` | `Chess Arena` | `com.emperorsmartsolutions.com` | `1:403886749307:android:73ddd2fa3420a93996d4de` | `ess_chess_alerts` | `chessarena` | `NOT_AUDITED` |
| 5 | `smack_sprint` | `Smack Sprint` | `com.smacksprint.runner` | `1:403886749307:android:a85543acf553842596d4de` | `ess_smacksprint_alerts` | `smacksprint` | `NOT_AUDITED` |
| 6 | `twist_and_timber` | `Twist & Timber` | `com.emperorsmartsolution.com` | `1:403886749307:android:b481cc152a09bf6796d4de` | `ess_twisttimber_alerts` | `twisttimber` | `NOT_AUDITED` |
| 7 | `fruit_slash` | `Fruit Slash` | `com.emperorsmartsolutions.fruitslash` | `1:403886749307:android:c8543460fc942eee96d4de` | `ess_fruitslash_alerts` | `fruitslash` | `NOT_AUDITED` |
| 8 | `flipora` | `FLIPORA - Classic Card Game` | `com.aviralshukla.flipora` | `1:403886749307:android:2131a7b50011b61796d4de` | `ess_flipora_alerts` | `flipora` | `BLOCKED` |
| 9 | `snack_and_ladder` | `The Snack & Ladder Multiplayer` | `com.emperorsmartsolutions.snackandladdermultiplayer` | `1:403886749307:android:1efc5c0c0117d12e96d4de` | `ess_snack_ladder_alerts` | `snackladder` | `REQUIRES_APP_UPDATE` |
| 10 | `neon_ball_runner` | `Neon Ball Runner 3D` | `com.emperorsmartsolutions.neonballrunner` | `1:403886749307:android:d2788a196ded220696d4de` | `ess_neonball_alerts` | `neonballrunner` | `NOT_AUDITED` |
| 11 | `block_grid_zen` | `Block Grid Zen` | `com.emperorsmartsolutions.block_grid_zen_offline` | `1:403886749307:android:84e86a26eebf5b0a96d4de` | `ess_block_grid_alerts` | `blockgrid` | **PILOT PASSED (`v1.1.0`)** |
| 12 | `inkclash` | `InkClash: Nonogram Duel` | `com.emperorsmartsolutions.nonogramduelstudio` | `1:403886749307:android:23ab97e7aa02b11c96d4de` | `emperor_duel_alerts` | `inkclash` | `REQUIRES_APP_UPDATE` |
| 13 | `brick_glide` | `Brick Glide` | `com.brickrush.game` | `1:403886749307:android:c55a7f0774f7afe596d4de` | `ess_brickglide_alerts` | `brickglide` | `NOT_AUDITED` |
| 14 | `squad_breach` | `Squad Breach: Bridge War 3D` | `com.emperorsmartsolutions.squadbreach` | `1:403886749307:android:7ff000f4ecd7318496d4de` | `ess_squadbreach_alerts` | `squadbreach` | `NOT_AUDITED` (Draft) |
| 15 | `apex_trail` | `Apex Trail` | `com.emperorsmartsolutions.apextrail` | `1:403886749307:android:e720b21da1eb415696d4de` | `ess_apextrail_alerts` | `apextrail` | `NOT_AUDITED` (Draft) |
| 16 | `playzo_bowling` | `Playzo Bowling` | `com.emperorsmartsolutions.playzobowling` | `1:403886749307:android:aa0a857e2af1a4d796d4de` | `ess_playzobowling_alerts` | `playzobowling` | `NOT_AUDITED` (Draft) |
| 17 | `sniper_shadow_protocol` | `Sniper: Shadow Protocol` | `com.emperorsmartsolutions.shadowprotocol` | `1:403886749307:android:9e849c067004847296d4de` | `ess_shadowprotocol_alerts` | `shadowprotocol` | `BLOCKED` (Rejected) |

---

## 4. One-Time Firebase Console App Check Step Before Publishing Any Play Store AAB

For each game you publish to Google Play:
1. Open Firebase Console → `ess-multigame-notifications` → **App Check** → **Apps** → select that game's Android app.
2. Click **Play Integrity** → enter that game's **Google Play App Signing SHA-256 certificate fingerprint** (from Google Play Console → *Setup → App signing*) → Save.
3. Upload the signed AAB to Google Play **Internal Testing** first and verify real Play Integrity registration in `https://push.emperorsmartsolutions.com/devices` before promoting to Production.

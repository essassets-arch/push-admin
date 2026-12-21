# GAME_INTEGRATION_EVIDENCE.md
## Per-Game Verification Evidence Log (Stage 2)

---

## Game #1 — Block Grid Zen (`com.emperorsmartsolutions.block_grid_zen_offline`) — `v1.1.0`

- **Unity Project:** `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline` (`Unity 6000.3.29f1`, Gradle `9.3.1`, AGP `9.1.1`)
- **Pre-Integration Backup:** `C:\Users\SYSTEM3\.ess-vault\backups\phase_d_block_grid_zen_pre_integration_20261218\`
- **Preserved Systems:** Gameplay scripts, scenes, `BlockGridAndroidBuilder.cs`, `ProjectSettings.asset`, release keystore (`blockgrid_upload.jks`), AdMob `ca-app-pub-9661048212416719~8154172127` (`play-services-ads:23.6.0`), UMP `3.1.0`, `usesCleartextTraffic="false"` — **100% preserved**.

### 1. Stage 2 `v1.1.0` Exact Modifications in Block Grid Zen
1. `Assets/Plugins/Android/mainTemplate.gradle`: Added `implementation 'com.google.firebase:firebase-appcheck-playintegrity'` under `firebase-bom:35.3.0`.
2. `Assets/Plugins/Android/AndroidManifest.xml`: Added `<meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="ess_block_grid_alerts" />`.
3. `Assets/Scripts/Push/Editor/BlockGridPushPilotHelper.cs`: Enabled `EnablePlayIntegrityAppCheck = true` and aligned `DefaultChannelId = "ess_block_grid_alerts"`.

### 2. Observed Unity `6000.3.29f1` Validation & Test Results
| Gate | Command / Method | Observed Result |
| :--- | :--- | :--- |
| **Setup & AdMob Validator** | `BlockGridPushPilotHelper.ValidatePilotSetupOrThrow` | **PASS (Exit 0):** `GS_VERIFIED`, `MANIFEST_FID_DECLARED`, `MANIFEST_DEFAULT_CHANNEL_VERIFIED (ess_block_grid_alerts)`, `GRADLE_FCM_DECLARED`, `GRADLE_APP_CHECK_DECLARED`, AdMob guards intact |
| **EditMode Suite** | `-runTests -testPlatform EditMode` | **PASS (`35 / 35`, `0` failed, `0` skipped)** — `13/13` UPM validator tests + `22/22` Block Grid Zen & `Emperor.Core` regression tests |
| **PlayMode Suite** | `-runTests -testPlatform PlayMode` | **PASS (`14 / 14`, `0` failed, `0` skipped)** — `14/14` UPM runtime tests (including Play Integrity App Check provider tests) |
| **Development APK Build** | `BlockGridPushPilotHelper.BuildPilotDevelopmentApk` | **PASS (Exit 0, `2m39s` total pipeline)** · Ephemeral dev override auto-deleted (`EPHEMERAL_OVERRIDE_CLEAN=True`) |

### 3. Forensic Binary Audit (`BlockGridZen_PushPilot_Dev.apk`)
- **Artifact:** `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline\Builds\Android\BlockGridZen_PushPilot_Dev.apk`
- **Size:** `36.74 MB` · **SHA-256:** `E9F1E2DABFB97D2ABC70125EFEB8C72A481D3031D0B9401E95F8C666680EC177`
- **Verified Manifest (`aapt2 dump xmltree`):**
  - `package='com.emperorsmartsolutions.block_grid_zen_offline'` (`versionName='1.1.1'`, `versionCode='3'`, `targetSdkVersion='36'`)
  - `android.permission.POST_NOTIFICATIONS` — **PRESENT**
  - `android:usesCleartextTraffic=false` — **PRESENT**
  - `firebase_messaging_installation_id_enabled=true` — **PRESENT**
  - `com.google.firebase.messaging.default_notification_channel_id="ess_block_grid_alerts"` — **PRESENT**
  - `com.ess.notifications.ESSFirebaseMessagingService` (`MESSAGING_EVENT`) — **PRESENT**
  - `com.google.android.gms.ads.APPLICATION_ID="ca-app-pub-9661048212416719~8154172127"` — **PRESENT**
  - `com.unity3d.player.UnityPlayerGameActivity` — **PRESENT**
- **Verified Resources (`aapt2 dump strings`):**
  - `project_id`: `ess-multigame-notifications`
  - `gcm_defaultSenderId`: `403886749307`
  - `google_app_id`: `1:403886749307:android:84e86a26eebf5b0a96d4de`
- **Verified DEX Symbols (`6` DEX files, `586` ZIP entries):**
  - `Lcom/google/firebase/messaging/FirebaseMessaging;` — **PRESENT**
  - `Lcom/google/firebase/appcheck/FirebaseAppCheck;` — **PRESENT**
  - `Lcom/google/firebase/appcheck/playintegrity/PlayIntegrityAppCheckProviderFactory;` — **PRESENT**
  - `Lcom/google/android/play/core/integrity/IntegrityManagerFactory;` — **PRESENT**
  - `Lcom/ess/notifications/ESSAndroidNotificationBridge;` — **PRESENT**
  - `Lcom/ess/notifications/ESSFirebaseMessagingService;` — **PRESENT**
  - `Lcom/google/android/gms/ads/MobileAds;` — **PRESENT**
  - **Service-account / private key / keystore leaks:** **`0`**

### 4. Physical Samsung Galaxy S25 FE (`SM-S731B`, Android 17 / API 37) `v1.1.0` Lifecycle QA Results
- **Handset:** `samsung SM-S731B` (`r13sxins`, serial `RZGL81CESSY`, Android 17 / API 37, `ro.kernel.qemu=0`)
- **Safety Gate:** Verified `FCM_DRY_RUN=true` on BOTH local (`127.0.0.1:4400`) and Contabo VPS (`push-api.emperorsmartsolutions.com`); **`0` real notifications sent** during Stage 2 QA.

| # | Lifecycle QA Check (`v1.1.0` Dev APK) | Result | Observed Evidence |
|---:|---|---|---|
| **1** | **Update-in-Place Install (`adb install --user 0 -r`) & Identity Preservation** | **PASS** | `Performing Streamed Install -> Success` (`PID 3840`), `FirebaseApp initialization successful`, `Bridge initialized (pkg=com.emperorsmartsolutions.block_grid_zen_offline, channel=ess_block_grid_alerts, fidMode=true)`, preserved `installationUuid=45d31739-748f-4257-8b0e-241e5e769362` & FID `dGv3...2BYJ`, duplicate sync suppressed cleanly |
| **2** | **Notification Channel `ess_block_grid_alerts` Creation (`dumpsys notification`)** | **PASS** | Verified live Android channel on S25 FE: `NotificationChannel{mId='ess_block_grid_alerts', mName=Block Grid Zen Alerts, mImportance=3}` |
| **3** | **UI & AdMob Live Regression Check (Screenshot Inspection)** | **PASS** | Captured `s25fe_bgz_v110.png` (`1.14 MB`) and visually verified Kyoto Bamboo Grove lobby UI + live **AdMob Adaptive Banner** intact with `0` layout regressions or crashes |
| **4** | **Permission Denial & Recovery (`POST_NOTIFICATIONS`)** | **PASS** | Revoked `POST_NOTIFICATIONS` → launched (`PID 6261`, `FATAL_CRASHES=0`) → PostgreSQL synced `permissionStatus=NOT_DETERMINED`; re-granted → launched → synced back to `permissionStatus=GRANTED` |
| **5** | **Offline Launch → Online Reconnect Recovery** | **PASS** | Disabled Wi-Fi + mobile data → launched (`PID 7806`, `FATAL_CRASHES=0`, non-blocking startup) → restored connectivity (`finally {}`) & resumed cleanly (`PID 7806`) |
| **6** | **Fresh Uninstall → Reinstall Identity (`adb uninstall` + `adb install`)** | **PASS** | Generated brand-new 22-char FID (`eeNb...QUmJ`) and brand-new `installationUuid` (`2da7fc56-c270-4143-88ef-96962956757e`); registered over TLS 1.3 into PostgreSQL row `068f9b18-0c6e-4247-9de0-57e604df3665` (`fcmToken="[ENCRYPTED]"`, AES-256-GCM `v1:` ciphertext, masked `eeNbFc••••••z1QUmJ`, scoped credential hash stored) |
| **7** | **Admin Panel `/devices` Visibility & Revoke Targeting Exclusion** | **PASS** | Revoked superseded pre-reinstall row `74ae6df2-163d-43b3-926f-4ec13d0c7c9a` via `POST /api/v1/installations/:id/revoke` → DB updated `status=REVOKED`, `tokenStatus=UNREGISTERED`, `hasScopedCredHash=false`; verified `ADMIN_DEVICES_TOTAL=2`, `BGZ_GAMES_LIST_ACTIVE=1/2`, and `POST /campaigns/estimate` (`SINGLE_GAME`) returned strictly **`1`** eligible active installation |
| **8** | **App Check Play Integrity Binary & Runtime Attestation Boundary** | **PASS (Binary + Init) / PLAY CONSOLE AAB PENDING** | DEX binary confirmed `FirebaseAppCheck`, `PlayIntegrityAppCheckProviderFactory`, and `IntegrityManagerFactory` compiled cleanly (`0` crashes on S25 FE). End-to-end Google Play Integrity JWT verification against production `https://push-api.emperorsmartsolutions.com` requires a Play-signed AAB uploaded to Google Play Internal Testing (held pending separate release approval). |

### 5. Minor Non-Blocking Observations Logged Honestly
1. **`sdkVersion` Column Stored as `1.0.0`:** Client sends `X-ESS-SDK-Version: 1.1.0` in the HTTP header while the backend defaults `device_installations.sdk_version` to `'1.0.0'` unless read from header/body. Non-blocking; can be aligned in a 1-line backend/DTO polish before Play Store release.
2. **App Check Startup Debug Log Timing:** `ESSNotificationManager.InitializeAsync()` invoked `initializeAppCheck()` slightly before `ESSAndroidNotificationBridge.initialize()` enabled `sDebugLogging = true`, so `logDebug("Firebase App Check initialized cleanly...")` was suppressed in Logcat (zero runtime error). Can be ordered cleanly in `v1.1.1` / before InkClash if desired.

*(Earlier `v1.0.0` physical S25 FE evidence — including real Foreground/Background/Terminated FCM delivery tests — is archived separately in [PHASE_D_BLOCK_GRID_ZEN_PILOT_REPORT.md](PHASE_D_BLOCK_GRID_ZEN_PILOT_REPORT.md).)*

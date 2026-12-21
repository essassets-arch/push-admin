# Phase D — Block Grid Zen Pilot Integration & Build Verification Report

**Date:** 2026-12-18  
**Pilot Game:** Block Grid Zen (`com.emperorsmartsolutions.block_grid_zen_offline`)  
**Workspace:** `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline`  
**Unity Editor:** `6000.3.29f1` (`96d2fe17529c`)  
**Gradle / AGP:** Gradle `9.3.1` / Android Gradle Plugin `9.1.1`  
**Phase D Status:** **INTEGRATION, UNITY 6 TESTS & ANDROID DEV APK BUILD PASSED — PAUSED AT PHYSICAL ANDROID DEVICE QA GATE (0 ADB DEVICES ATTACHED; PHASE E HELD)**

---

## 1. Pre-Integration Audit & Backup

- **Git Pre-Check:** `game_011_block_grid_zen_offline` had `0` uncommitted changes prior to integration (unrelated changes in sibling `game_021_carrom_clash` were left 100% untouched).
- **Pre-Integration Backup Location:** `C:\Users\SYSTEM3\.ess-vault\backups\phase_d_block_grid_zen_pre_integration_20261218\`
  - Backed up: `manifest.json`, `AndroidManifest.xml`, `mainTemplate.gradle`, `BlockGridAndroidBuilder.cs`.
- **Vault `google-services.json` Verification:**
  - Source: `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\block_grid_zen\google-services.json`
  - Verified SHA-256: `2BE7C5191FA14C52CEF6759E8F437BF1867966AE9D4252191FEC492178ED05CB` (Exact match).
- **Preserved Existing Systems (Zero Alterations):**
  - Gameplay code, scenes, shaders, icons, and existing `.asmdef` files (`Emperor.BlockGridZen.asmdef`, `Emperor.BlockGridZen.Editor.asmdef`, `BlockGridAndroidBuilder.cs`): **0 lines modified**.
  - Production AdMob App ID (`ca-app-pub-9661048212416719~8154172127`), `play-services-ads:23.6.0`, `user-messaging-platform:3.1.0`, `UnityPlayerGameActivity`, `BaseUnityGameActivityTheme`, `usesCleartextTraffic="false"`, and release keystore config: **100% preserved**.

---

## 2. Exact Files Added / Modified in Block Grid Zen

| File | Action | Purpose |
| :--- | :--- | :--- |
| `Packages/manifest.json` | Modified | Added local UPM dependency `"com.ess.multigame-notifications": "file:../../../../../../push-admin/packages/com.ess.multigame-notifications"` + `"testables"` entry. |
| `Assets/Plugins/Android/google-services.json` | Added | Block Grid Zen single-client Firebase config (copied from vault after SHA-256 verification). |
| `Assets/Plugins/Android/AndroidManifest.xml` | Modified | Added `POST_NOTIFICATIONS`, `firebase_messaging_installation_id_enabled="true"`, and `ESSFirebaseMessagingService` (`MESSAGING_EVENT`); preserved all AdMob & `usesCleartextTraffic="false"` guards. |
| `Assets/Plugins/Android/mainTemplate.gradle` | Modified | Added `firebase-bom:35.3.0` + `firebase-messaging` alongside preserved AdMob `23.6.0` & UMP `3.1.0`. |
| `Assets/Plugins/Android/baseProjectTemplate.gradle` | Added | Unity `6000.3.29f1` AGP `9.1.1` template + `id 'com.google.gms.google-services' version '4.6.0' apply false`. |
| `Assets/Plugins/Android/launcherTemplate.gradle` | Added | Unity `6000.3.29f1` launcher template + `apply plugin: 'com.google.gms.google-services'`. |
| `Assets/Resources/ESSNotificationSettings.asset` | Added | Non-secret ScriptableObject config (`com.emperorsmartsolutions.block_grid_zen_offline`, `1:403886749307:android:84e86a26eebf5b0a96d4de`, `https://push-api.emperorsmartsolutions.com`, `AllowCleartextHttpInDevBuilds=false`). |
| `Assets/Scripts/Push/Emperor.BlockGridZen.Push.asmdef` + `BlockGridPushBootstrap.cs` | Added | Isolated non-destructive `[RuntimeInitializeOnLoadMethod]` push startup hook. |
| `Assets/Scripts/Push/Editor/Emperor.BlockGridZen.Push.Editor.asmdef` + `BlockGridPushPilotHelper.cs` | Added | Pilot validator & debug-signed Development APK build helper. |

---

## 3. Observed Unity 6 Test & Android APK Build Evidence

| Gate | Command / Method | Observed Result |
| :--- | :--- | :--- |
| **Unity `6000.3.29f1` Import & Validation** | `-executeMethod Emperor.BlockGridZen.Push.Editor.BlockGridPushPilotHelper.ValidatePilotSetupOrThrow` | **PASS (Exit Code 0; `GS_VERIFIED`, `MANIFEST_FID_DECLARED`, AdMob guards passed)** |
| **Unity 6 EditMode Tests** | `-runTests -testPlatform EditMode` | **PASS (33/33 passed, 0 failed, 0 skipped — 11/11 `ESSNotificationValidatorTests` + 22/22 existing Block Grid Zen & `Emperor.Core` tests)** |
| **Unity 6 PlayMode Tests** | `-runTests -testPlatform PlayMode` | **PASS (12/12 passed, 0 failed, 0 skipped — all `ESSNotificationRuntimeTests`)** |
| **Android Development APK Build (IL2CPP ARM64)** | `-executeMethod Emperor.BlockGridZen.Push.Editor.BlockGridPushPilotHelper.BuildPilotDevelopmentApk` | **PASS (Exit Code 0, duration 3m49s)** |
| **APK Artifact** | `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline\Builds\Android\BlockGridZen_PushPilot_Dev.apk` | **31.01 MB** · SHA-256: `349323C2E165D645C950D49D449EE49CDF55CA9FA5F15888E599EA01BE886B7D` |

### Forensic Binary Verification of `BlockGridZen_PushPilot_Dev.apk` (`aapt2` v37.0.0 + DEX Inspection)
- **Merged `AndroidManifest.xml`:**
  - `com.emperorsmartsolutions.block_grid_zen_offline` — **FOUND**
  - `android:usesCleartextTraffic=false` — **VERIFIED (`false`)**
  - `com.google.android.gms.ads.APPLICATION_ID` = `ca-app-pub-9661048212416719~8154172127` — **VERIFIED**
  - `com.unity3d.player.UnityPlayerGameActivity` — **VERIFIED**
  - `android.permission.POST_NOTIFICATIONS` — **VERIFIED**
  - `firebase_messaging_installation_id_enabled` = `true` — **VERIFIED (`true`)**
  - `com.ess.notifications.ESSFirebaseMessagingService` (`com.google.firebase.MESSAGING_EVENT`) — **VERIFIED**
- **Generated `resources.arsc` (`com.google.gms.google-services:4.6.0` on AGP `9.1.1`):**
  - `string/gcm_defaultSenderId` = `"403886749307"`
  - `string/google_app_id` = `"1:403886749307:android:84e86a26eebf5b0a96d4de"`
  - `string/project_id` = `"ess-multigame-notifications"`
- **Compiled `classes*.dex`:**
  - `Lcom/ess/notifications/ESSAndroidNotificationBridge;` — **PRESENT**
  - `Lcom/ess/notifications/ESSFirebaseMessagingService;` — **PRESENT**
  - `Lcom/google/firebase/messaging/FirebaseMessaging;` (BoM `35.3.0` / `26.0.3`) — **PRESENT**
- **Secret / Key Leak Check:** **0** forbidden service-account, `.pem`, `.p12`, or `.keystore` files across all `583` ZIP entries.

---

## 4. Defect Caught & Fixed During Phase D

- **Local UPM Relative Path Depth:** Initial `manifest.json` used 5 parent traversals (`../../../../../push-admin/...`), which resolved to `D:\projects\push-admin` instead of `D:\push-admin`. Unity `6000.3.29f1` caught it immediately on first import; corrected to 6 parent traversals (`file:../../../../../../push-admin/packages/com.ess.multigame-notifications`) in both `manifest.json` and `Documentation/INSTALLATION.md`.

---

## 5. Phase D.2 Physical Android Device QA Execution Results (2026-12-18 16:31–16:34 IST)

### Physical Test Handset Metadata (Verified via `adb devices -l` & `getprop`)
- **Device:** Samsung Galaxy S25 FE (`samsung SM-S731B`, product `r13sxins`, serial `RZGL81CESSY`)
- **Android OS:** Android 17 (API 37, Security Patch `2026-10-05`)
- **CPU / Hardware:** `arm64-v8a` · `s5e9945` (`ro.kernel.qemu = 0`, genuine physical handset)
- **Pilot APK Installed:** `BlockGridZen_PushPilot_Dev.apk` (`36.73 MB`, SHA-256 `4230EFF88FF859DD0067345FEDD228EFFD3A5BD194C0D18C90E25FB60314ECA4`)
- **Approved Temporary HTTPS Tunnel:** `https://garcia-workplace-wet-armor.trycloudflare.com` → `127.0.0.1:4400` (**TLS 1.3**, `Google Trust Services WE1`, `FCM_DRY_RUN=true`)

### Observed Live Device, PostgreSQL & Admin API Results

- **Live Redacted Logcat Proof (Fresh Launch, `PID 13688`):**
  - `16:31:41.875 I/FirebaseInitProvider: FirebaseApp initialization successful`
  - `16:31:51.369 D/ESS.Notifications: Bridge initialized (pkg=com.emperorsmartsolutions.block_grid_zen_offline, fidMode=true).`
  - `16:31:51.370 D/ESS.Notifications: FID mode enabled in manifest; invoking FirebaseMessaging.register().`
  - `16:31:51.370 D/ESS.Notifications: Captured FID (dGv3...2BYJ (len=22)).`
  - `16:31:51.736 I/Unity: [ESS.Notifications] [INFO] Registered FID (dGv3...2BYJ (len=22)) for com.emperorsmartsolutions.block_grid_zen_offline.` *(HTTP 200 in 358ms over TLS 1.3)*
  - `16:31:51.747 I/Unity: [ESS.Notifications] [DEBUG] Skipping duplicate backend registration (unchanged installation state).`
- **Live PostgreSQL `device_installations` Proof:**
  - Record ID: `74ae6df2-163d-43b3-926f-4ec13d0c7c9a` · `installationUuid`: `45d31739-748f-4257-8b0e-241e5e769362`
  - `game`: `Block Grid Zen` (`com.emperorsmartsolutions.block_grid_zen_offline`) · `firebaseAppId`: `1:403886749307:android:84e86a26eebf5b0a96d4de`
  - `identifierType`: `FID` · `fcmToken`: `[ENCRYPTED]` · `hasEncryptedFidAes256Gcm`: `true` (`v1:...`) · `hasFidSha256Hash`: `true` · `hasScopedCredentialHash`: `true`
  - `fcmTokenMasked`: `dGv3fl••••••u_2BYJ` · `attestationStatus`: `DEV_BYPASS` · `permissionStatus`: `GRANTED` · `tokenStatus`: `VALID` · `status`: `ACTIVE`
  - `deviceModel`: `samsung SM-S731B` · `osVersion`: `Android OS 17 / API-37` · `appVersion`: `1.1.1` · `sdkVersion`: `1.0.0`
- **Live Admin Panel API Proof:** `GET /api/v1/installations` & `GET /api/v1/installations/74ae6df2-163d-43b3-926f-4ec13d0c7c9a` return `HTTP 200` with `1` real physical installation, masked FID only, zero raw FID or ciphertext exposure.
- **Visual Gameplay & AdMob Proof:** Live handset screenshot confirmed Kyoto Bamboo Grove lobby UI and live **AdMob Adaptive Banner** render cleanly with zero crashes or regressions.

### 18-Point Physical Android Device QA Matrix

| # | Physical Android Device QA Item | Status | Observed Evidence (`SM-S731B`, Android 17) |
|---:|---|---|---|
| 1 | Fresh APK install (`adb install --user 0 -r BlockGridZen_PushPilot_Dev.apk`) | **PASS** | `Performing Streamed Install -> Success` |
| 2 | First launch & existing gameplay / AdMob regression check | **PASS** | `PID 13688` active, 0 crashes, live screenshot confirms UI + AdMob Adaptive Banner active |
| 3 | Android 13+/17 `POST_NOTIFICATIONS` permission state & grant sync | **PASS** | Initial `NOT_DETERMINED` → after `pm grant`, synced cleanly to PostgreSQL `permissionStatus = GRANTED` |
| 4 | Firebase initialization & `ESSFirebaseMessagingService.onRegistered(fid)` | **PASS** | `FirebaseApp initialization successful`, `fidMode=true`, `Captured FID (dGv3...2BYJ (len=22))` |
| 5 | HTTPS backend registration (`POST /api/v1/installations/register`) | **PASS** | `HTTP 200` over TLS 1.3 (`usesCleartextTraffic=false` preserved); unauthenticated request rejected `401`; Play Integrity App Check deferred to Play Internal Testing AAB per approval |
| 6 | PostgreSQL encrypted FID row & Admin Panel `/devices` visibility | **PASS** | `identifierType=FID`, `fcmToken=[ENCRYPTED]`, AES-256-GCM `v1:` ciphertext, scoped credential hash, visible on Admin `/api/v1/installations` (`HTTP 200`) |
| 7 | FID lifecycle & refresh sync | **PARTIAL / PASS (Smoke)** | Fingerprint delta sync verified on permission transitions; live server-initiated FID rotation awaits long-lived/reinstall cycle |
| 8 | Foreground real FCM notification (`OnForegroundNotification`) | **AWAITING REAL-SEND APPROVAL** | `FCM_DRY_RUN=true` locked per protocol — ready once you authorize 1 controlled single-device send |
| 9 | Background real FCM notification display & tap | **AWAITING REAL-SEND APPROVAL** | `FCM_DRY_RUN=true` locked per protocol — ready once you authorize 1 controlled single-device send |
| 10 | Terminated-app cold-start notification tap | **PASS (Intent Smoke) / REAL FCM PENDING** | Cold-start Intent tap verified `Block Grid Zen opened from push campaign 'smoke-camp-001'`; live FCM-originated tap awaits controlled send approval |
| 11 | Deep-link routing & reserved OAuth prefix guard | **PASS** | `essgame://rewards` validated cleanly; `carromclash://oauth?code=blocked` strictly blocked by reserved non-push prefix guard |
| 12 | Repeated launch duplicate registration suppression | **PASS** | Relaunch (`PID 14825`) logged `Skipping duplicate backend registration`; DB remained strictly `1` row |
| 13 | App update preservation (`adb install -r` over existing) | **PASS** | Preserved exact `installationUuid` (`45d31739-748f-4257-8b0e-241e5e769362`), `1` row total, `permissionStatus = GRANTED` |
| 14 | Reinstall fresh installation identity | **PENDING (Ready to Run)** | Deferred so current live installation `74ae6df2-...` remains intact for your optional controlled single-device test notification |
| 15 | Network interruption & offline recovery | **PENDING (Unit-Verified)** | Verified in Unity PlayMode test; live airplane-mode toggle ready if requested |
| 16 | Permission denied/revoked resilience (zero crash) | **PASS** | Revoked `POST_NOTIFICATIONS` → relaunched (`PID 15747`, 0 crashes), synced permission change cleanly, then restored `GRANTED` |
| 17 | Unregister/disable behavior | **PENDING (Unit/API-Verified)** | Deferred until after optional controlled test notification so active registration stays live |
| 18 | Controlled real single-device push end-to-end (`FCM_DRY_RUN=false`) | **AWAITING EXPLICIT APPROVAL** | Ready on registered device `74ae6df2-163d-43b3-926f-4ec13d0c7c9a` (`SM-S731B`, `FID dGv3fl••••••u_2BYJ`, `permissionStatus=GRANTED`) |

> **Strict Safety Gate Status:** `FCM_DRY_RUN=true` remains ON, **0 real notifications sent**, **0 production VPS changes**, **Carrom Clash untouched**, and **Phase E strictly held** pending controlled single-device push approval and final Phase D sign-off.

# Installation & Pilot Integration Guide (`com.ess.multigame-notifications`)

> **Phase B Status Notice:** This guide is **prepared for Phase D rollout and has NOT been applied** to any of the 17 Unity game projects yet. Do not modify any game repository until Phase C (backend alignment) and Phase D (Block Grid Zen pilot) are explicitly approved.

---

## 1. Local UPM Installation (Development)

Add `com.ess.multigame-notifications` to the target Unity project's `Packages/manifest.json` using the **exact relative path** from that game's `Packages/` folder to `D:\push-admin\packages\com.ess.multigame-notifications`.

Never assume the same `../` depth works for every Unity repository — calculate the path per workspace:

| Example Game Workspace (`<GameRoot>`) | Relative Path inside `<GameRoot>/Packages/manifest.json` |
| :--- | :--- |
| `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline` | `"com.ess.multigame-notifications": "file:../../../../../../push-admin/packages/com.ess.multigame-notifications"` |
| `D:\projects\<game-repo>` (1 level under `D:\projects\`) | `"com.ess.multigame-notifications": "file:../../../push-admin/packages/com.ess.multigame-notifications"` |
| `D:\<game-repo>` (directly under `D:\`) | `"com.ess.multigame-notifications": "file:../../push-admin/packages/com.ess.multigame-notifications"` |

### Future Git-Based UPM Distribution

Once tagged in a shared Git repository, games can pin an immutable version tag without relative filesystem paths:

```json
{
  "dependencies": {
    "com.ess.multigame-notifications": "https://github.com/emperor-smart-solutions/push-admin.git?path=/packages/com.ess.multigame-notifications#v1.0.0"
  }
}
```

---

## 2. Prepared Pilot Plan — Block Grid Zen (DO NOT APPLY UNTIL PHASE D)

### Verified Pilot Identity

| Field | Verified Value |
| :--- | :--- |
| **Game Name** | Block Grid Zen |
| **Workspace Path** | `D:\projects\admob100\unity\games\game_011_block_grid_zen_offline` |
| **Unity Editor Version** | `6000.3.29f1` |
| **Existing Gradle / AGP** | Gradle `9.3.1` / Android Gradle Plugin `9.1.1` |
| **Android Package ID** | `com.emperorsmartsolutions.block_grid_zen_offline` |
| **Firebase Project ID** | `ess-multigame-notifications` (Project # `403886749307`) |
| **Firebase Android App ID** | `1:403886749307:android:84e86a26eebf5b0a96d4de` |
| **Vault `google-services.json`** | `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\block_grid_zen\google-services.json` |
| **Expected SHA-256** | `2BE7C5191FA14C52CEF6759E8F437BF1867966AE9D4252191FEC492178ED05CB` |

### Step-by-Step Phase D Procedure (Prepared — NOT Executed in Phase B)

1. **Pre-Change Snapshot & Checksum Verification**
   - Record `git status` and back up existing `Assets/Plugins/Android/*` and `Packages/manifest.json` before editing.
   - Verify the vault file hash matches `2BE7C5191FA14C52CEF6759E8F437BF1867966AE9D4252191FEC492178ED05CB`:
     ```powershell
     Get-FileHash "C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\block_grid_zen\google-services.json" -Algorithm SHA256
     ```
2. **Add UPM Dependency**
   - Edit `Packages/manifest.json` and add:
     ```json
     "com.ess.multigame-notifications": "file:../../../../../../push-admin/packages/com.ess.multigame-notifications"
     ```
3. **Copy Game-Specific `google-services.json`**
   - Copy ONLY Block Grid Zen's single-client config to:
     `Assets/Plugins/Android/google-services.json`
   - Never copy `firebase-service-account.json` into Unity.
4. **Update Gradle Templates (Preserving AdMob `23.6.0` & UMP `3.1.0`)**
   - In `Assets/Plugins/Android/settingsTemplate.gradle` / `baseProjectTemplate.gradle`, register the Google Services Gradle plugin (`com.google.gms.google-services` compatible with AGP `9.1.1`, e.g., `4.4.x` / `4.6.0` verified at Phase D build time).
   - In `Assets/Plugins/Android/launcherTemplate.gradle`, apply `id 'com.google.gms.google-services'` and ensure `google-services.json` is visible to the `launcher` module.
   - In `Assets/Plugins/Android/mainTemplate.gradle`, add Firebase BoM `35.3.0` + `firebase-messaging` alongside existing AdMob/UMP dependencies without altering or removing any existing dependency:
     ```groovy
     implementation platform('com.google.firebase:firebase-bom:35.3.0')
     implementation 'com.google.firebase:firebase-messaging'
     ```
5. **Update `Assets/Plugins/Android/AndroidManifest.xml` (Preserving All Existing Guards)**
   - **Preserve untouched:**
     - Production AdMob `APPLICATION_ID` (`ca-app-pub-9661048212416719~8154172127`)
     - `UnityPlayerGameActivity` & `BaseUnityGameActivityTheme`
     - `android:usesCleartextTraffic="false"` (required by `BlockGridAndroidBuilder.ValidateAndroidManifestOrThrow()`)
   - **Add inside `<manifest>`:**
     ```xml
     <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
     ```
   - **Add inside `<application>`:**
     ```xml
     <meta-data
         android:name="firebase_messaging_installation_id_enabled"
         android:value="true" />

     <service
         android:name="com.ess.notifications.ESSFirebaseMessagingService"
         android:exported="false">
         <intent-filter>
             <action android:name="com.google.firebase.MESSAGING_EVENT" />
         </intent-filter>
     </service>
     ```
6. **Create Per-Game Configuration Asset**
   - In Unity Editor: **Right-click `Assets/Resources/` → Create → ESS Notifications → Notification Settings** (`ESSNotificationSettings.asset`).
   - Populate non-secret fields:
     - `GameDisplayName`: `Block Grid Zen`
     - `ExpectedPackageName`: `com.emperorsmartsolutions.block_grid_zen_offline`
     - `ExpectedFirebaseProjectId`: `ess-multigame-notifications`
     - `ExpectedFirebaseAppId`: `1:403886749307:android:84e86a26eebf5b0a96d4de`
     - `BackendBaseUrl`: `https://<approved-push-backend-domain>` (HTTPS required because Block Grid Zen enforces `usesCleartextTraffic="false"`)
     - `PermissionPromptMode`: `ManualOnly` (invoke `ESSNotificationManager.Instance.RequestNotificationPermission()` after the player completes their first level/tutorial)
7. **Run Built-In Validator Before Building**
   - Click **Validate Setup & google-services.json** on `ESSNotificationSettings.asset` (or menu **Tools → ESS Notifications → Validate Push Setup**).
   - Confirm **0 Errors** and **0 Warnings** before running a Development APK build for physical Android QA.
8. **Optional Bootstrap Snippet (Zero Gameplay Modifications)**
   - Either add the `ESSNotificationManager` component to the initial bootstrap scene object, or call once in startup bootstrap:
     ```csharp
     using ESS.MultiGameNotifications.Core;
     using UnityEngine;

     public static class PushBootstrap
     {
         [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
         private static void Init()
         {
             var settings = Resources.Load<ESSNotificationSettings>("ESSNotificationSettings");
             if (settings == null) return;

             var manager = ESSNotificationManager.EnsureInstance(settings);
             manager.OnDeepLinkRequested += (deepLink, payload) =>
             {
                 // Route allowlisted essgame:// deep links inside game navigation
             };
         }
     }
     ```

---

## 3. Protected & Excluded Games Reminder

- **Carrom Clash (`com.emperorsmartsolutions.carromclash`):** Remains on legacy project `carrom-clash-c3efc` (`MIGRATION_HOLD`). Do NOT replace its `google-services.json` or modify `carromclash://oauth`.
- **SlinkByte (`com.emperorsmartsolutions.slinkbyte`):** Outside the approved 17-game rollout.
- **Ludo Vibe & AMAZING BRICKS:** Excluded until package IDs and registrations are approved.

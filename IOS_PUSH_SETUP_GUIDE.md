# ESS Multi-Game Push Notification Center — iOS Setup & Release Guide

> **Applies to:** `com.ess.multigame-notifications` **v1.3.0+** · Central Firebase Project **`ESS-MULTIGAME-NOTIFICATIONS`** (`ess-multigame-notifications`, Sender ID `403886749307`) · Central Backend **`https://push-api.emperorsmartsolutions.com`** · Admin Panel **`https://push.emperorsmartsolutions.com`**

---

## Architecture Overview (Android + iOS Under ONE Game Record)

Every ESS game supports **both Android and iOS** inside the **same Firebase project** and **same Admin Panel game entry**:

| Layer | Android | iOS |
| :--- | :--- | :--- |
| **Bundle / Package ID** | `com.emperorsmartsolutions.<game>` | Identical (`com.emperorsmartsolutions.<game>`) |
| **Firebase Config File** | `Assets/Plugins/Android/google-services.json` | `Assets/Plugins/iOS/GoogleService-Info.plist` |
| **Firebase App ID** | `1:403886749307:android:<hash>` | `1:403886749307:ios:<hash>` |
| **Push Registration Identity** | Firebase Installation ID (`FID`) | FCM Registration Token (`FCM_TOKEN`) |
| **Device Attestation** | Firebase App Check (`Play Integrity`) | Firebase App Check (`App Attest` iOS 14+ / `DeviceCheck` fallback) |
| **Unity SDK** | `com.ess.multigame-notifications` `v1.3.0` (`AndroidNativeFidBridge`) | Same package (`iOSNativeFcmBridge`, auto-selected on `IPhonePlayer`) |
| **Admin Panel Targeting** | Send to **All Platforms**, **Android Only**, or **iOS Only** | Send to **All Platforms**, **Android Only**, or **iOS Only** |

> **Security Rule:** NEVER place your Apple APNs `.p8` key or Firebase service-account JSON inside Unity `Assets/`, Xcode projects, APKs/IPAs, or Git. Keep the `.p8` key strictly inside Firebase Console and your encrypted vault.

---

## Step 1 — One-Time Apple Developer APNs Auth Key (`.p8`) Setup

One Apple APNs Auth Key covers **ALL iOS games** in your Apple Developer Team (no annual certificate renewal required):

1. Sign in to **Apple Developer Portal** → **Certificates, Identifiers & Profiles** → **Keys**.
2. Click **`+`** to create a new key:
   - **Key Name:** `ESS Multi-Game APNs Push Key`
   - Check **`Apple Push Notifications service (APNs)`** → **Continue** → **Register**.
3. Download the `.p8` file (`AuthKey_<KEY_ID>.p8`) **once** (Apple only lets you download it once — store a secure copy in `C:\Users\SYSTEM3\.ess-vault\push-firebase\apple-apns\` and never commit it to Git).
4. Note your **10-character Key ID** (shown on the key detail page) and **10-character Team ID** (top-right under Membership details).
5. Open **Firebase Console** (`emperorsmartsolutions@gmail.com`) → **`ESS-MULTIGAME-NOTIFICATIONS`** → **Project Settings (gear icon)** → **Cloud Messaging** tab → scroll to **Apple app configuration**.
6. Under **APNs Authentication Key**, click **Upload**, select your `.p8` file, enter your **Key ID** and **Team ID**, and click **Upload**.

---

## Step 2 — Enable Firebase App Check for Each Registered iOS Game

1. In **Firebase Console** → **`ESS-MULTIGAME-NOTIFICATIONS`** → **Build** → **App Check** → **Apps**.
2. Click each registered iOS game app (`1:403886749307:ios:...`) → **Register**:
   - Expand **App Attest** (iOS 14+ real devices) → enter your **10-character Apple Team ID** → keep Token TTL at **1 hour** → **Save**.
   - Expand **DeviceCheck** (fallback for iOS 12–13) → upload your DeviceCheck key (or enable App Attest as primary for iOS 14+ targets) → **Save**.

---

## Step 3 — Link the iOS App ID in the ESS Push Admin Panel

1. Open **`https://push.emperorsmartsolutions.com/games`** and click the game you are enabling on iOS.
2. In the **Firebase App Registrations (Android & iOS)** card, click **Link iOS App** (or **Update iOS App**).
3. Enter:
   - **iOS Bundle ID** (matches your Android package ID, e.g., `com.emperorsmartsolutions.nonogramduelstudio`)
   - **Firebase iOS App ID** (`GOOGLE_APP_ID` from `GoogleService-Info.plist`, e.g., `1:403886749307:ios:...`)
   - **Apple Team ID** (optional 10-char Team ID)
4. Click **Save iOS App Link**.

---

## Step 4 — Unity Project iOS Setup (`com.ess.multigame-notifications` `v1.3.0`)

1. Ensure the Unity project references `com.ess.multigame-notifications` **`v1.3.0`** in `Packages/manifest.json`.
2. Copy ONLY that game's verified `GoogleService-Info.plist` (from `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game-ios\<slug>\GoogleService-Info.plist`) to:
   ```text
   Assets/Plugins/iOS/GoogleService-Info.plist
   ```
3. Open `Assets/Resources/ESSNotificationSettings.asset` in the Unity Inspector and set:
   - **Expected Ios Bundle Id:** leave blank to reuse `ExpectedPackageName` automatically (or type the exact iOS Bundle ID).
   - **Expected Ios Firebase App Id:** paste the exact `1:403886749307:ios:...` ID from `GoogleService-Info.plist`.
   - **Apple Team Id:** optional 10-character Team ID.
   - **Enable Apple App Check:** `true` (checked).
   - **Auto Generate Ios Podfile:** `true` (checked).
4. Click **Validate iOS Setup & GoogleService-Info.plist** in the Inspector and confirm zero errors.
5. Switch Build Target to **iOS** and build the Xcode project on macOS.
   - `ESSiOSPostProcessBuild` automatically embeds `GoogleService-Info.plist`, adds `Push Notifications` + `remote-notification` background mode, adds `-ObjC`, and adds `Firebase/Messaging` + `Firebase/AppCheck` to `Podfile`.

---

## Step 5 — Xcode Workspace Build & Optional Rich Image Extension (macOS)

1. In Terminal inside the exported Xcode project directory, run:
   ```bash
   pod install
   ```
2. Open **`Unity-iPhone.xcworkspace`** (always `.xcworkspace`, never `.xcodeproj`).
3. Verify under **Unity-iPhone → Signing & Capabilities**:
   - **Push Notifications** capability is present.
   - **Background Modes → Remote notifications** is checked.
   - **App Attest** capability is enabled (for Firebase App Check on iOS 14+).
4. *(Recommended for `IMAGE` and `IMAGE_URL` expanded lock-screen banners)* Add a **Notification Service Extension** target (`ESSNotificationService`) using the Swift snippet in [`packages/com.ess.multigame-notifications/Documentation/IOS_RICH_NOTIFICATIONS.md`](packages/com.ess.multigame-notifications/Documentation/IOS_RICH_NOTIFICATIONS.md), and add `pod 'Firebase/Messaging'` to the extension target in `Podfile`.
5. Build & run on a **physical iPhone** (iOS simulators do not receive real APNs pushes) or distribute via **TestFlight**.

---

## Step 6 — End-to-End Verification Checklist (iPhone / TestFlight)

1. Launch the game on a physical iPhone and tap **Allow** on the iOS notification permission dialog.
2. Open **`https://push.emperorsmartsolutions.com/devices`** and set the **Platform** filter to **`iOS`**.
3. Confirm the iPhone appears with:
   - Platform badge **`iOS`**
   - Delivery channel **`FCM_TOKEN`**
   - Attestation **`APP_CHECK_VERIFIED`**
   - Permission **`GRANTED`**
4. Open **`https://push.emperorsmartsolutions.com/send`**, select **Specific Users** (or **Segment → iOS Only**), pick ONLY your test iPhone, and test:
   - **Normal Text** → delivers banner & opens the game on tap.
   - **Image Notification** → displays expanded promo image (when `ESSNotificationService` extension is linked).
   - **Image + Clickable URL** → tapping opens the target `https://` webpage in Safari or fires `OnDeepLinkRequested` for in-game schemes.

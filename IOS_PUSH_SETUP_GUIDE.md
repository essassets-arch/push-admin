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

## Registered iOS Apps in `ESS-MULTIGAME-NOTIFICATIONS` (10 Linked Live + 1 Spark Slot Open)

All 10 games below are **already registered in Firebase Console** (`29 / 30` apps on Spark `$0/mo` plan), **verified & backed up** under `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game-ios\<slug>\GoogleService-Info.plist`, and **already linked live** in `https://push.emperorsmartsolutions.com/games`:

| # | Game | Vault Folder (`per-game-ios/<slug>`) | Apple Bundle ID | Firebase iOS App ID (`GOOGLE_APP_ID`) | `GoogleService-Info.plist` SHA-256 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Carrom Clash** | `carrom_clash` | `com.emperorsmartsolutions.carromclash` | `1:403886749307:ios:cbd7e265a15a3f1196d4de` | `16ffe9d2f9c14554f46f7f0c3614feec8e763a57bbb83617ed334f9555838901` |
| 2 | **Neon Ball Runner 3D** | `neon_ball_runner` | `com.emperorsmartsolutions.neonballrunner` | `1:403886749307:ios:82a23b6eeee4a70096d4de` | `458c71e40e4fcdda7d64b6837d97897560dd6a8e189ab97ccb0a919e6b767a72` |
| 3 | **Fruit Slash** | `fruit_slash` | `com.emperorsmartsolutions.fruitslash` | `1:403886749307:ios:43a1e22320609e1196d4de` | `8ade3be572707e1092cb99cc78175cf9469ce1c47e0e4919762a7d473717620b` |
| 4 | **Obsidrop: Tower Smash 3D** | `obsidrop` | `com.obsidrop.game` | `1:403886749307:ios:354eb4b98011727e96d4de` | `de93b9465db8db47f0c02699f59eeb5a60e1ba7c8270561b7eca80bd47a06ab3` |
| 5 | **FLIPORA - Classic Card Game** | `flipora` | `com.aviralshukla.flipora` | `1:403886749307:ios:8eed1e9392ee39a796d4de` | `3798e73ccbe4347c5cba0ef8989803761d8a43b779952539326c98bc2beb9dc8` |
| 6 | **InkClash: Nonogram Duel** | `inkclash` | `com.emperorsmartsolutions.nonogramduelstudio` | `1:403886749307:ios:72094e9038d8117296d4de` | `8a3dbc871ff8c8087eb4f0501a65083b9081578274cc4a0d537e52a2a4ea6669` |
| 7 | **Tic Tac Toe** | `tic_tac_toe` | `com.emperorsmartsolutions.com.tictalctoe` | `1:403886749307:ios:deb467b2ad505a8496d4de` | `1c7769456edf2d70af5ac73591e77e2d612fe64471022a39fc55c948fc013c05` |
| 8 | **Chess Arena** | `chess_arena` | `com.emperorsmartsolutions.com` | `1:403886749307:ios:30fd7c49bc9451b696d4de` | `bae8cbafe82ad947d572fbdf63ffe546146e8e5156aa886ac0bc6a4ebf947e82` |
| 9 | **Smack Sprint** | `smack_sprint` | `com.smacksprint.runner` | `1:403886749307:ios:cdc116fe19e96eef96d4de` | `b6ed72e5ba3ab1ed41fe89eb820c305a708dceb1ccb3587f3ab91b220b47e916` |
| 10 | **Twist & Timber** | `twist_and_timber` | `com.emperorsmartsolution.com` | `1:403886749307:ios:917fb3e0f6181d6b96d4de` | `b3bf591a4717b195204f2e291e7fcda94aea8581cb52d54519f4f897c0a93353` |

> **Note on Game #11 (`Block Grid Zen`):** Apple strictly forbids underscores (`_`) in iOS Bundle IDs, so Firebase blocked `com.emperorsmartsolutions.block_grid_zen_offline`. Your final **30th Spark app slot** is open — as soon as you choose its App Store Connect Bundle ID (for example `com.emperorsmartsolutions.block-grid-zen-offline` or `com.emperorsmartsolutions.blockgridzen`), register it in Firebase Console, set `ExpectedIosBundleId` in `ESSNotificationSettings.asset`, and click **Link iOS App** on `Block Grid Zen` in the Admin Panel.

---

## Step 1 — One-Time Apple Developer APNs Auth Key (`.p8`) Setup

> **Status (`2026-12-26`):**
> - **Apple Developer Team:** `EMPEROR SMART SOLUTIONS` — **Team ID:** `TK76923XQR` (updated live across all 10 iOS apps in Admin Panel)
> - **APNs Auth Key Created:** `ESS Multi Game APNs Push Key` (`Sandbox & Production`, `Team Scoped — All Topics`) — **Key ID:** `6MPV9585D6`
> - **Vault Backup Path:** `C:\Users\SYSTEM3\.ess-vault\push-firebase\apple-apns\AuthKey_6MPV9585D6.p8` (never commit to Git or place in Unity)
> - **Firebase App Check (`App Attest`):** **10 / 10 iOS apps REGISTERED & VERIFIED** (`Team ID: TK76923XQR`, TTL `1 hour`)
> - **Firebase Cloud Messaging APNs `.p8` Upload:**
>   - `Carrom Clash (iOS)` **Production APNs Auth Key:** **ACTIVE & VERIFIED** (`6MPV9585D6` / `TK76923XQR`).
>   - Note: Firebase stores APNs `.p8` keys **per iOS app and per environment** (`Production` for App Store + TestFlight, `Development` for Xcode USB debug). Upload the exact same `AuthKey_6MPV9585D6.p8` (`Key ID: 6MPV9585D6`, `Team ID: TK76923XQR`) to each remaining iOS app tab under `Cloud Messaging → Apple app configuration`.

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

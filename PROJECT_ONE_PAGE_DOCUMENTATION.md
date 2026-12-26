# ESS Multi-Game Push Notification Center — 1-Page Project Documentation

> **Live Admin Panel:** `https://push.emperorsmartsolutions.com` · **Live Central API:** `https://push-api.emperorsmartsolutions.com/api/v1`  
> **Central Firebase Project:** `ESS-MULTIGAME-NOTIFICATIONS` (`ess-multigame-notifications`, Sender ID `403886749307`)  
> **Workspace:** `D:\push-admin` · **Production Host:** Contabo VPS (`95.111.242.173`, `/srv/apps/ess-push-admin/`)

---

## 1. Project Overview & Architecture

The **ESS Multi-Game Push Notification Center** is a centralized, multi-platform (**Android + iOS**) push notification management platform built for Emperor Smart Solutions' catalog of mobile Unity games. Instead of switching between Firebase Console or per-game backends, studio operators manage every game, player installation, template, scheduled broadcast, and analytics funnel from **one full-width Next.js Admin Panel** backed by **one NestJS API + BullMQ worker**, **one PostgreSQL 18 database**, **one Redis 8 (`noeviction`) queue/rate-limit store**, and **one reusable Unity UPM SDK (`com.ess.multigame-notifications` v1.3.0)**.

| Layer | Technology | Role & Key Guarantees |
| :--- | :--- | :--- |
| **Admin Panel (`apps/admin`)** | Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, Recharts, Lucide | Light Pillio + Notify full-width SaaS UI, server-protected session cookies, 14 pages, responsive desktop + mobile |
| **Backend & Workers (`apps/api`)** | NestJS (TypeScript strict), Prisma ORM, BullMQ, `firebase-admin` v14.7, `rate-limiter-flexible` | Versioned `/api/v1` REST API, 500-recipient FCM multicast fan-out, IST/UTC scheduler + 60s PostgreSQL reconciler, AES-256-GCM token/FID encryption |
| **Shared Contracts (`packages/shared`)** | TypeScript + Zod | Shared enums, role permission matrix, safe HTTPS/click-URL validator, `{{variable}}` template parser |
| **Unity SDK (`packages/com.ess.multigame-notifications`)** | Unity UPM v1.3.0 (C#, Android Java FID + Play Integrity bridge, iOS Obj-C++ FCM + Apple App Attest bridge) | Zero-secret client integration, automatic FID/token registration & refresh, Android 13+ & iOS permissions, rich banner images, click URL / deep-link routing |
| **Database & Queue** | PostgreSQL 18 (20 normalized tables) + Redis 8 (`noeviction`, AOF) | Strict per-game isolation, daily store-download reporting, immutable audit & delivery logs, daily `02:30 UTC` `pg_dump -Fc` backups |

---

## 2. Complete Page-by-Page Map & Functionality (All 14 Routes)

### Global Workspace Chrome (`AppShell` + `CookieConsentBanner`)
- **Light Collapsible Sidebar:** Organized by usage frequency (**Core Operations → Registry & Assets → Insights → System + Sign Out + Privacy/Terms**); collapses to icons on desktop and slides out as a drawer on mobile.
- **Floating Topbar:** Global **Quick Jump (`Ctrl+K` / `⌘ K`)** modal searching pages and games instantly, live Firebase project indicator (`ESS-MULTIGAME-NOTIFICATIONS`), primary `+ Send Notification` shortcut, and top-right Admin Profile chip.
- **First-Visit Cookie & Privacy Banner:** Non-blocking banner offering `Accept All`, `Essential Only`, and granular `Manage Preferences` modal (stored in `localStorage`).

---

### Core Operations

| Route | Page | What You Can Do Here |
| :--- | :--- | :--- |
| **`/overview`** | **Overview** (Dashboard) | • Filter by **Today, Yesterday, Last 7 Days, Last 30 Days, or Custom Range (IST)**.<br>• Inspect **6 clickable KPI cards** linking straight to filtered views: *Registered Games*, *Active Devices*, *Campaigns*, *Accepted*, *Failed Sends*, and *Confirmed Opens*.<br>• View the **Daily Delivery & Engagement Bar Chart** (*Submitted → Accepted by Firebase → Displayed → Opened*) with an explicit honest-metrics definition.<br>• Monitor the **Attention Queue** (*Upcoming Scheduled*, *Retryable Failures*, *Device Token Hygiene*), **Targeting Coverage** progress bar, and **Recent Campaign Activity** table. |
| **`/send`** | **Send Notification** (Composer) | • **6 Target Modes:** `One Game`, `Multiple Games`, `All Games` (protected by mandatory affected-games confirmation modal), `Specific Users` (searchable multi-device picker up to 500 active devices), `Game Topic` (`ess_game_<slug>_<suffix>`), and `Segment` (Platform *Android/iOS*, App Version, Locale, Country, Permission, Active Days).<br>• **Live Audience Estimator:** Debounced real-time count of verified eligible installations before sending.<br>• **Template Auto-Fill:** Pick any saved template and fill dynamic `{{variable}}` placeholders.<br>• **3 Notification Types:**<br>&nbsp;&nbsp;1. **Normal Text** — Title, body & app icon; opens the game on tap.<br>&nbsp;&nbsp;2. **Image Notification** — Promotional banner image shown in expanded notification.<br>&nbsp;&nbsp;3. **Image + Clickable URL** — Promotional banner + public `https://` webpage or in-game deep link (`essgame://...`).<br>• **Drag-and-Drop Image Upload:** Automatically resizes & compresses images in-browser up to `1024×512` (`< 450 KB`) so Android & iOS reliably display banners, or accepts any public HTTPS image URL.<br>• **Advanced Options:** Category, Language (`English`, `Hindi`, `Gujarati`), Priority (`High` / `Normal`), up to 15 custom key-value data fields, **Send Immediately** or **Schedule for Later (IST → UTC)**.<br>• **Sticky Live Mobile Preview:** Instant lock-screen preview of text, banner image, and click destination + **Send Immediately**, **Schedule Campaign**, **Save Draft**, and **Send Test** (single-device preview). |
| **`/campaigns`** | **Campaigns** | • Browse full paginated campaign history with live search and filters for **Notification Type**, **Status** (*Draft, Scheduled, Queued, Sending, Completed, Partially Failed, Failed, Cancelled*), **Target Mode**, and **Game**.<br>• Auto-refreshes every **3.5 seconds** while any campaign is `Queued` or `Sending`.<br>• Shows Accepted/Failed counts, Displayed/Opened telemetry, and quick link to **Safe Retry** on failed runs. |
| **`/campaigns/[id]`** | **Campaign Detail** | • Inspect **4 Funnel KPIs** (*Submitted*, *Accepted by Firebase*, *Failed Sends*, *App Telemetry Opens*) + **Delivery Acceptance Progress** bar.<br>• Review full message copy, promotional banner preview, click destination, and targeted games list.<br>• Inspect paginated **Delivery Records** per device/topic with **`Android` / `iOS` platform badges**, retry lineage (`#attempt`, `Retry`), Firebase message IDs, and error classification (`Retryable` vs `Permanent`).<br>• Auto-refreshes every **2.5 seconds** while in-flight; supports manual **Refresh**, **Safe Retry Failed** (retries only transient failures on active devices—never duplicates accepted sends), and **Cancel** (gracefully syncs if already completed). |
| **`/scheduled`** | **Scheduled Notifications** | • Filter by segmented tabs: **All, Upcoming, Sent, Cancelled**.<br>• Displays send times in **Asia/Kolkata (IST)** alongside exact stored **UTC** timestamps.<br>• **Reschedule** upcoming campaigns to a new IST date/time or **Cancel** before dispatch. |

---

### Registry & Assets

| Route | Page | What You Can Do Here |
| :--- | :--- | :--- |
| **`/games`** | **Games** | • Search and filter all registered games by **Status** (*Active, Paused, Draft*) and **Targeting** (*Enabled, Paused*).<br>• **Add Game** (auto-generates one-time Unity signing credentials) and **Edit Game** (version, channel ID, deep-link scheme, status, targeting).<br>• Toggle **Per-Game Campaign Targeting** live with an inline switch; jump directly to `/send?gameId=...` or Game Detail. |
| **`/games/[id]`** | **Game Detail** | • Two segmented tabs: **Overview & Stats** and **Integration Keys**.<br>• View per-game KPIs (*Active Valid Devices*, *Stale/Invalid Tokens*, *Accepted*, *Confirmed Opens*), Android & iOS **Firebase App Registrations**, and **Link / Update iOS App** modal (`Firebase iOS App ID`, `Apple Bundle ID`, `Apple Team ID`).<br>• **Rotate Integration Key** with a zero-downtime **14-day grace period** for existing live builds. |
| **`/devices`** | **Devices** | • **Detailed Device Breakdown Header:** Live scoped cards for *Registered Devices* (clickable `Android` / `iOS` split), *Active Devices (30d)*, clickable *Permission Breakdown* (`Allowed`, `Denied`, `Provisional`, `Unknown`), and *Eligible for Push & Token Health* (`Valid`, `Stale`, `Invalid`, `Verified`).<br>• Search installations by UUID, device model, or masked identifier; filter by **Game, App Version, Registration Status, Platform (`Android` / `iOS`), Permission Status (`Granted / Provisional / Denied / Not Asked / Unknown`), Token State, Stale Tokens, and Duplicate Registrations**.<br>• Click any row to open the **Slide-Over Inspection Drawer** showing metadata, subscribed game topics, recent deliveries, and **Disable / Re-Enable / Revoke** controls. |
| **`/templates`** | **Templates** | • Card-grid library of reusable **English, Hindi, and Gujarati** notification templates filtered by search, language, and game (*General* or specific title).<br>• Live `{{variable}}` syntax validator detects placeholders automatically.<br>• Supports all **3 Notification Types** (`Normal Text`, `Image`, `Image + URL`) with direct mobile-optimized banner upload, full CRUD (**Create, Edit, Delete**), and 1-click **Use** in `/send`. |

---

### Insights, System, Auth & Legal

| Route | Page | What You Can Do Here |
| :--- | :--- | :--- |
| **`/analytics`** | **Device & Notification Analytics** | • Unified filters: **Date Range** (*Today, Yesterday, 7d, 30d, Custom*), **Platform** (*Android + iOS / Android / iOS*), and **Game** (*All Games* or single game).<br>• **Automated Store Downloads Sync:** Connects directly to **Google Play Console** (`pubsite_prod_5145311255474142610` read-only bulk reports) and **Apple App Store Connect** (Vendor `95192769`, read-only `Sales and Reports` key) with automatic 6-hour background syncing, 1-click **`Sync Stores Now`**, and manual/CSV backfill modal.<br>• **Downloads & Installations Funnel:** Separately displays **Store-Reported Downloads** (Play + App Store), **Registered Devices**, **Notification Allowed**, **Eligible Devices**, plus **Active Devices (30d)**, **Permission Denied**, **Valid Tokens**, and **Failed Sends**.<br>• **Device Permission Analytics:** Interactive progress breakdown across *Allowed*, *Provisional (iOS)*, *Denied*, *Not Asked*, and *Unknown* linking straight to filtered `/devices` views + Token Health strip.<br>• **Notification Delivery Funnel:** Distinct step-by-step funnel for *Submitted → Accepted by Firebase → Received → Displayed → Clicked / Opened* + *Failed Attempts*.<br>• **Click & Open Analytics:** Confirmed tap telemetry showing Campaign, Game, Platform, Device, Notification ID, and IST timestamp.<br>• **Date-Wise Chart, Failure Diagnostics, Game-Wise Performance & Campaign-Wise Performance Tables.** |
| **`/admins`** | **Admins & Settings** | • **Team Accounts Tab:** Create/edit studio accounts, assign roles, reset passwords (with show/hide toggle), and manage Active/Disabled/Locked status.<br>• **Firebase Connection Tab:** Live connection & Dry-Run health status for `ESS-MULTIGAME-NOTIFICATIONS` + list of all registered Android/iOS Firebase apps.<br>• **Activity Log Tab:** Searchable, paginated immutable audit log of every admin mutation with a **Slide-Over Before/After JSON Drawer**. |
| **`/login`** | **Sign In** | • Studio authentication with inline email/password validation, **show/hide password toggle**, remember-browser option, Enter-key submit, and safe post-login redirect. |
| **`/privacy`** & **`/terms`** | **Legal Pages** | • Plain-English **Privacy Policy** (data minimization, cookies, player opt-out, DPDP contact) and **Terms of Use** (authorized studio use, responsible messaging, auditability). |

---

## 3. Role-Based Permissions Matrix

| Role | Overview & Analytics | Send / Retry / Cancel | Schedules | Games & iOS Links | Devices Manage | Templates | Team & Firebase / Audit |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Super Admin** (`SUPER_ADMIN`) | Read | Full | Full | Full | Full | Full | Full (Manage Admins + Audit) |
| **Admin** (`ADMIN`) | Read | Full | Full | Full | Full | Full | Read Firebase & Audit |
| **Campaign Manager** (`CAMPAIGN_MANAGER`) | Read | Create / Send / Retry | Full | Read | Read | Full | — |
| **Viewer** (`VIEWER`) | Read | Read Only | Read | Read | Read | Read | — |

---

## 4. Core Technical Guarantees & API Endpoints (`/api/v1`)

- **Honest Delivery Telemetry:** Strictly separates `Submitted → Accepted by Firebase → Received (app event) → Displayed (app event) → Opened (app event)`—Firebase acceptance is never reported as confirmed phone delivery.
- **Security & Secret Hygiene:** Passwords hashed with **Argon2id**; `HttpOnly` + `SameSite=Lax` + CSRF-protected admin sessions with refresh-token reuse detection; Firebase service-account key stored strictly read-only on backend (`/run/secrets/firebase-service-account.json`, never in APKs/DB/Git); device tokens & FIDs encrypted at rest with **AES-256-GCM**; production Unity registrations verified via **Firebase App Check (Google Play Integrity on Android / Apple App Attest on iOS)** + Redis distributed rate limiting.
- **API Route Groups:** `/auth` (`login`, `refresh`, `logout`, `me`) · `/games` (`CRUD`, `statistics`, `firebase-apps`, `sdk-keys/rotate`) · `/installations` (`register`, `refresh`, `token`, `heartbeat`, `unregister`, `revoke`, `status`, `topics/sync`, admin `summary`, list/inspect/disable/revoke) · `/campaigns` (`estimate`, `CRUD`, `deliveries`, `send`, `test`, `cancel`, `retry`) · `/schedules` (`CRUD`, `cancel`) · `/templates` (`CRUD`) · `/media` (`notification-images` upload & serve) · `/events/ingest` (with `notificationId` click tracking) · `/analytics` (`overview`, `publisher`, `store-downloads`, `store-downloads/import`, `games`, `campaigns`, `deliveries`) · `/firebase` (`projects`, `apps`) · `/admins` (`CRUD`, `roles`) · `/audit-logs` · `/health` (`/` & `/ready`).

# 03 — Product IA, Visual Direction Spec & UI/UX Craft Blueprint (`docs/03-DESIGN-AND-GEOMETRY.md`)

> **ESS Anti-Slop & Zero-Jargon Mandate:** Every screen has ONE clear operator purpose, clickable KPIs, real PostgreSQL data (zero mocks/placeholders), complete CRUD + 4 UI states, and 100% plain human product copy (zero `JWT`, `RBAC`, `Prisma`, `Redis`, `PostgreSQL`, `HttpOnly`, `AES-256`, or internal stack jargon in user-facing labels!).

---

## 1. Top-5 Push Notification Platform Reverse-Engineering Benchmark

| Category Leader | Core Workflow Strength | Composer & Preview Pattern | Targeting & Safety Guardrail | Exploitable Gap We Solve Better |
| :--- | :--- | :--- | :--- | :--- |
| **OneSignal** | Clean left rail, fast audience estimator, clear delivery status breakdown | Side-by-side Android preview + live character count warnings (`40` title / `120` body) | Pre-send audience estimate + test-device send button | Single-app siloed workspace — switching across 18 games requires 18 separate app logins/tabs! Our **Multi-Game Selector** sends to 1, N, or All Games in ONE flow. |
| **Firebase Cloud Messaging Console** | Familiar Google Material clarity, direct test-token send, topic & app targeting | Step-by-step wizard (Notification → Target → Scheduling → Additional Options) | Explicit target validation before publish | Clumsy multi-app cross-game campaigns, weak device inspection/masking, no reusable Hindi+English variable templates, no safe transient-only retry! |
| **Braze** | Executive funnel hierarchy (Submitted → Delivered → Opened), strong scheduling TZ clarity | Template library + variable preview fallback + deep-link schema picker | Confirmation guardrails on broad broadcasts + audit trail | Heavy enterprise complexity; operators need a 30-second studio composer, not a 12-screen Canvas builder. |
| **CleverTap** | Strong Indian regional language support (EN/HI), timezone-aware scheduling (`Asia/Kolkata`) | Bilingual copy preview + notification channel & priority selectors | Error-code breakdown diagnostics (invalid token vs throttle) | Expensive seat pricing and opaque delivery vs acceptance definitions; we show **honest, transparent denominators** everywhere. |
| **Novu** | Crisp light workspace paired with high-contrast dark navigation rail, clean tabular metrics | Split-pane composer (form left, live device preview right) + clean JSON key-value editor | Clear status pills + idempotent retry actions | Focused on developer transactional triggers rather than studio-wide multi-game live campaigns. |

---

## 2. Bespoke Visual Direction Spec (Anti-Slop Design System)

Matches the Master Prompt's explicit aesthetic (*modern dark navy sidebar + clean light dashboard workspace + professional typography + compact stat cards + subtle borders*) without generic rainbow AI gradients or muddy Tailwind defaults:

### 2.1 Surface, Color & Semantic Tokens (`apps/admin/src/styles/tokens.css`)
| Token | Hex Value | Usage |
| :--- | :--- | :--- |
| `--sidebar-bg` | `#0B1528` | Deep maritime-ink navy left navigation rail |
| `--sidebar-surface` | `#12203A` | Active nav item fill, sidebar user card |
| `--sidebar-border` | `#1E3050` | Subtle 1px divider inside navy rail |
| `--sidebar-text` | `#CBD5E1` / `#FFFFFF` (active) | Crisp legible contrast (`>= 7:1` WCAG AAA on active) |
| `--canvas-bg` | `#F6F7F9` | Cool gallery-alabaster workspace canvas (never harsh `#FFFFFF` glare) |
| `--surface-card` | `#FFFFFF` | Elevated content cards, tables, composer panels |
| `--border-subtle` | `#E4E8F0` | Hairline 1px structural borders |
| `--text-primary` | `#0F172A` | Primary headings & high-signal data cells |
| `--text-secondary` | `#475569` | Labels, secondary descriptions, timestamps |
| `--brand-primary` | `#1D4ED8` (hover `#1E40AF`) | Primary CTAs (`Send Notification`, `+ Add Game`), active rings |
| `--brand-soft` | `#EFF6FF` | Selected game pills, subtle active tint |
| `--status-success` | `#15803D` (bg `#DCFCE7`) | Active, Completed, Granted, Valid Token, FCM Accepted |
| `--status-warning` | `#B45309` (bg `#FEF3C7`) | Scheduled, Partially Failed, Stale Token, Draft |
| `--status-danger` | `#B91C1C` (bg `#FEE2E2`) | Failed, Revoked, Invalid Token, Unregistered |
| `--status-info` | `#0369A1` (bg `#E0F2FE`) | Queued, Processing |

### 2.2 Typography & Density
- **Headings / UI:** `Plus Jakarta Sans` (`600` / `700` headings, `-0.02em` tracking) paired with `Inter` (`400` / `500` body & dense table cells) via `next/font/google`.
- **Numbers, Timestamps, IDs & Masked Tokens:** `JetBrains Mono` with `font-variant-numeric: tabular-nums` so KPI counts, percentages, and UTC/IST timestamps align vertically with zero jitter.
- **Iconography:** `lucide-react` (`1.75px` consistent stroke weight, `16px–20px` sizing).
- **Spacing:** `4px` base grid, `16px–24px` card padding, `240px` desktop sidebar (`68px` collapsed icon rail), slide-out drawer on `< 1024px`.

---

## 3. Frequency-Ordered Sidebar Sitemap & Exact 9 Required Pages

Matches BOTH the Master Prompt's exact 9 modules AND ESS's **Core → Management → Insights → System** workflow order:

```text
┌─────────────────────────────────────────────┐
│ [ ESS Push ]   Multi-Game Notification Hub  │  ← Brand Anchor (1 Firebase Project badge)
├─────────────────────────────────────────────┤
│ CORE OPERATIONS                             │
│   1. Overview            (/overview)        │  ← Command Center (Clickable KPIs + Charts + Queue)
│   2. Send Notification   (/send)            │  ← Primary Split-Pane Composer + Android Preview
│   3. Campaigns           (/campaigns)       │  ← History, Statuses, Details & Safe Retry
│   4. Scheduled           (/scheduled)       │  ← Upcoming IST/UTC Schedule Queue
│                                             │
│ REGISTRY & ASSETS                           │
│   5. Games               (/games)           │  ← 18+ Games Registry, Package & App IDs, Toggle
│   6. Devices             (/devices)         │  ← Installations, Masked Tokens, Stale/Dup Audit
│   7. Templates           (/templates)       │  ← Reusable English & Hindi Variable Templates
│                                             │
│ INSIGHTS                                    │
│   8. Analytics           (/analytics)       │  ← Honest Funnel, Game-Wise & Campaign-Wise Stats
│                                             │
│ ─────────────────────────────────────────── │  ← Pinned Bottom Divider
│ SYSTEM                                      │
│   9. Admins & Settings   (/admins)          │  ← Team Accounts, Roles, Firebase Status, Activity Log
├─────────────────────────────────────────────┤
│ [ Karan M. · Super Admin ]       [Sign Out] │  ← Account Footer + Privacy/Terms links
└─────────────────────────────────────────────┘
```

- **Role-Aware Sidebar:** `VIEWER` hides `Send Notification` write actions and `Admins & Settings` team mutation controls; `CAMPAIGN_MANAGER` sees `Overview` → `Analytics`; `ADMIN` adds `Games` & `Devices` controls + Activity Log; `SUPER_ADMIN` sees all 9 sections including Admin User management.
- **Global Top Bar:** Breadcrumbs + Page Title + Quick Search (`Ctrl+K` jumping to any Game, Campaign, Template, or Page) + consistent top-right primary CTA (`+ Send Notification` / `+ Add Game` / `+ New Template`).

---

## 4. Command-Center Dashboard (`/overview`) & Screen-Type Matrix

### 4.1 Overview Command Center Layout (Zero Full CRUD Tables on Dashboard!)
- **Header:** `"Overview"` + Date Filter pills (`Today`, `Yesterday`, `Last 7 Days`, `Last 30 Days`, `Custom Range`) + Primary CTA `[ + Send Notification ]`.
- **Top Metric Strip (6 Clickable KPI Cards — Every Card Navigates to Its Pre-Filtered Module):**
  1. **Registered Games** *(Active / Total)* → `/games`
  2. **Active Installations** *(Active / Total Registered)* → `/devices?status=ACTIVE`
  3. **Campaigns Sent** *(Total in Range)* → `/campaigns`
  4. **Accepted by Firebase** *(Accepted / Submitted %)* → `/analytics`
  5. **Failed Sends** *(Permanent + Retryable)* → `/campaigns?status=PARTIALLY_FAILED`
  6. **Confirmed Opens & Scheduled** *(Opens tracked + Upcoming count)* → `/scheduled`
- **Middle Row (65% / 35%):**
  - **Left (65%):** Delivery Funnel & Daily Trend Chart (`Submitted` vs `Accepted by Firebase` vs `Confirmed Displayed` vs `Confirmed Opened` — transparent legend & hover tooltips).
  - **Right (35%):** **Attention Queue** (Upcoming Scheduled Campaigns in next 24h, Partially Failed campaigns eligible for Safe Retry, Stale/Invalid Token count with 1-click jump to `/devices?onlyStale=true`).
- **Bottom Row:** Compact **Recent Campaign Activity** (latest 6 campaigns only — Name, Target Games chips, Status pill, Accepted/Failed, IST timestamp, `[ View All → ]`).

### 4.2 Strict Screen-Type Decision Matrix
| Workflow | Container Type | Details |
| :--- | :--- | :--- |
| **Browse Games, Devices, Campaigns, Scheduled, Templates** | **Dedicated List Page** | Filter toolbar + debounced search (`AbortController`) + high-signal 5–6 column table + server pagination + URL-synced query params |
| **Quick Inspect Device / Template / Audit Entry** | **Slide-Over Drawer (`480px`)** | Opens without losing table scroll; shows masked token, permission status, recent deliveries, quick Disable/Revoke action |
| **Deep Game Detail (`/games/:id`) & Campaign Detail (`/campaigns/:id`)** | **Dedicated Detail Page w/ Inner Tabs** | Game Detail tabs: *Overview & Stats, Registered Devices, Campaigns, Integration Keys*; Campaign Detail tabs: *Summary & Funnel, Per-Game Breakdown, Delivery Log (w/ Error Codes), Safe Retry* |
| **Send Notification (`/send`)** | **Split-Pane Dedicated Composer** | Left 62%: Target Selector (All Games / Single / Multi-Select / Game Topic / Segment) + Live Audience Estimate Banner + Template Picker + Title/Body (40/120 char hints) + Optional Image URL + Deep Link + Key-Value Data + Schedule (`Asia/Kolkata` display, UTC preview); Right 38% sticky: **Live Android Lock-Screen & Expanded Notification Shade Preview** + `[ Send Test ]` + `[ Save Draft ]` + `[ Schedule ]` + `[ Send Now ]` |
| **All-Games Send Confirmation, Send Test Device Picker, Delete / Cancel / Revoke Confirmations, Add/Edit Game, Add Admin** | **Centered Modal (`480px–540px`)** | **All-Games Confirmation Modal** explicitly lists every affected game badge + total estimated active installation count + explicit checkbox/confirmation before sending! |
| **Admins & Settings (`/admins`)** | **Tabbed System Workspace** | Clean tabs: *Admin Team*, *Firebase Project Connection (read-only status & registered apps)*, *Activity Log* |

---

## 5. Non-Negotiable Auth, CRUD, Privacy & Plain-Copy Checklists

1. **Login Page (`/login`):**
   - Clean split or centered studio card (zero dark-pattern hype, zero technical jargon like *"JWT / Argon2id / HttpOnly"*).
   - Plain copy: `"ESS Notification Center"` · `"Sign in to manage game notifications"` · `"Keep me signed in on this browser"`.
   - Accessible **Show/Hide Password eye toggle** (`type="button"`, `aria-label="Show password"`), inline validation + friendly server error banner, Enter-key submit, loading spinner + double-submit lock, forgot-password admin contact hint.
2. **All 4 UI States on Every Data Module:**
   - **Loading:** Shimmer skeleton matching exact table/card geometry.
   - **Empty:** Purposeful empty illustration/icon + clear explanation + primary CTA (`"Register your first game"`, `"Compose your first campaign"`).
   - **Error:** Plain-English error alert + `[ Try Again ]` button.
   - **Populated:** Crisp `tabular-nums` data, allowlisted column sort headers, server pagination (`Showing 1–25 of X`).
3. **Website Privacy, Cookie Consent & Legal Routes:**
   - Accessible non-blocking **Cookie & Privacy Consent Banner** on first visit (`Accept All`, `Essential Only`, `Manage Preferences` with Essential Session locked ON + Analytics toggle persisted in versioned `localStorage`).
   - Dedicated plain-English **`/privacy`** and **`/terms`** pages linked in the consent banner and footer.
   - Zero on-load browser permission nags.
4. **Live Browser QA Requirement (Phase 3 Exit Gate):**
   - Inspect every route at desktop (`1440×900`) and mobile (`375×812`) via Chrome DevTools / `/browser`, verifying password toggle, all-games confirmation modal, live preview updates, drawers, filters, pagination, and zero console/network errors before declaring Phase 3 complete.

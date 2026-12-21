# GAME_BY_GAME_PUSH_INTEGRATION_STATUS.md
## ESS Multi-Game Push Notification Rollout Tracker (All 17 Approved Google Play Games)

- **Last Updated:** `2026-12-19`
- **Shared Package Version:** `com.ess.multigame-notifications` **`v1.1.0`**
- **Cloud Readiness (Verified 2026-12-19):**
  - **Firebase App Check (`Play Integrity`, 1h TTL):** **`17 / 17` Approved Games REGISTERED** (`134` verified SHA fingerprints added; `SlinkByte` untouched; global API enforcement unchanged)
  - **Google Play Console Play Integrity API:** **`17 / 17` Approved Games LINKED to `403886749307`** (`10,000/day` quota each; legacy `carrom-clash-c3efc` untouched)
  - **IAM Hygiene Verified:** `emperorsmartsolutions@gmail.com` = sole **Owner** · `karanmack5356@gmail.com` = **`Viewer` ONLY** (`roles/editor` removed)
  - **Portable Copy-Paste Transfer Kit:** `C:\Users\SYSTEM3\.ess-vault\push-firebase\ALL_17_GAMES_OTHER_DEVICE_PACK.md` + `ESS_Push_Other_Device_Transfer_Kit.zip` (all 17 zero-edit per-game kits + shared UPM package, zero server secrets)
- **Operational Environment State (Verified):**
  - Local API (`http://127.0.0.1:4400/api/v1/health/ready`): **`FCM_DRY_RUN=true`**
  - Production Contabo VPS (`https://push-api.emperorsmartsolutions.com/api/v1/health/ready`): **`FCM_DRY_RUN=false`** (`ALLOW_DEV_UNATTESTED_REGISTRATION=false`; Admin UI `activeTokens` + `favicon.ico`/`icon.svg` live; **`3+` live Play Store `APP_CHECK_VERIFIED` · `GRANTED` devices on `InkClash v2.2.5`**)

---

## 1. Stage 2 Approved 3-Game Local Rollout Queue (Sequential — Stop After Each Game)

| Seq | Game | Exact Android Package ID | Firebase App ID (`ess-multigame-notifications`) | Audit Status | Current Integration Stage | Unity 6 Tests | Signed / Dev Binary Audit | Firebase App Check & Play Track | Gate Status |
|---:|---|---|---|---|---|---|---|---|---|
| **1** | **Block Grid Zen** | `com.emperorsmartsolutions.block_grid_zen_offline` | `1:403886749307:android:84e86a26eebf5b0a96d4de` | `REQUIRES_APP_UPDATE` | **Integrated `v1.1.0`** (App Check Play Integrity + `ess_block_grid_alerts`) | **PASS (`49/49`)** (`35` EditMode + `14` PlayMode) | **PASS (`10/10` Dev APK)** (`36.74 MB`, `SHA-256: E9F1E2DA...`, `PLAY_INTEGRITY_FACTORY=True`, `SECRET_LEAKS=0`) | S25 FE local QA **PASS (`8/8`)**; Play Internal Testing AAB held pending approval | **STAGE 2 GAME #1 PASSED** |
| **2** | **InkClash: Nonogram Duel** | `com.emperorsmartsolutions.nonogramduelstudio` | `1:403886749307:android:23ab97e7aa02b11c96d4de` | `REQUIRES_APP_UPDATE` | **Integrated `v1.1.0` + Fresh Signed `v2.2.5 (10)` AAB** (Play Integrity App Check + `PromptOnceOnFirstInit` Android 13+ prompt + `emperor_duel_alerts` + preserved `2.4.2` & `InkClashBrandAudio.androidlib`) | **PASS (`76/76`)** (`62` EditMode + `14` PlayMode on `v2.2.5 (10)`) | **PASS (`24/24` Fresh Signed AAB)** (`75.86 MB`, `InkClash_v2.2.5_vc10.aab`, `SHA-256: 7C10B8E0...`, `jarsigner` verified, ARM64+ARMv7, `PLAY_INTEGRITY=True`, `ADMOB=True`, `SECRET_LEAKS=0`) | **Play Integrity API LINKED** (`403886749307`, IAM reverted to `Viewer`) + **Firebase App Check REGISTERED** (6 SHA fingerprints); **Production `10 (2.2.5)` SUBMITTED — IN GOOGLE PLAY REVIEW** (Managed publishing Off, `0` blocking errors) | **SUBMITTED TO GOOGLE PLAY PRODUCTION — IN REVIEW** |
| **3** | **The Snack & Ladder Multiplayer** | `com.emperorsmartsolutions.snackandladdermultiplayer` | `1:403886749307:android:1efc5c0c0117d12e96d4de` | `REQUIRES_APP_UPDATE` | **HELD (0 files modified)** | Pending | Pending | Pending | **ON HOLD until explicitly approved** |

---

## 2. Strictly Untouched / Excluded / Unaudited Games (`14` Approved + `3` Excluded)

| Category | Count | Games | Touch Status |
| :--- | :---: | :--- | :--- |
| **`MIGRATION_HOLD`** | `1` | `#2 Carrom Clash` (`com.emperorsmartsolutions.carromclash`, live GA4 on `carrom-clash-c3efc`) | **100% UNTOUCHED** (`targetingEnabled = false`) |
| **`BLOCKED`** | `2` | `#8 FLIPORA` (`com.aviralshukla.flipora`), `#17 Sniper: Shadow Protocol` (`com.emperorsmartsolutions.shadowprotocol`) | **100% UNTOUCHED** |
| **`NOT_AUDITED` (Off-Disk Repos)** | `10` | `#1 Obsidrop`, `#3 Tic Tac Toe`, `#5 Smack Sprint`, `#6 Twist & Timber`, `#7 Fruit Slash`, `#10 Neon Ball Runner 3D`, `#13 Brick Glide`, `#14 Squad Breach`, `#15 Apex Trail`, `#16 Playzo Bowling` | **100% UNTOUCHED** (awaiting repo paths & individual audits) |
| **External-Device Integrated (Cloud Linked)** | `1` | `#4 Chess Arena` (`com.emperorsmartsolutions.com`, `1:403886749307:android:73ddd2fa3420a93996d4de`) | **Firebase 8/8 SHAs + App Check Play Integrity REGISTERED + Play Integrity API LINKED (`403886749307`, IAM reverted to `Viewer`)** — ready for `ChessArena-v1.0.8-c9.aab` Internal testing upload |
| **Explicitly Excluded** | `3` | `SlinkByte` (`targetingEnabled = false`), `Ludo Vibe`, `AMAZING BRICKS` | **100% UNTOUCHED** |

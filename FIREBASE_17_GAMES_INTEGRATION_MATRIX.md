# Firebase 17-Game Integration Matrix (`ESS-MULTIGAME-NOTIFICATIONS`)

**Last Updated:** 2026-12-18  
**Central Firebase Project:** `ess-multigame-notifications` (Project Number / Sender ID: `403886749307`)  
**Google Account Owner:** `emperorsmartsolutions@gmail.com` (`karanmack5356@gmail.com` = `Viewer` only)  
**Shared Unity UPM Package:** `com.ess.multigame-notifications` (`v1.0.0`)

---

## 1. Approved 17-Game Rollout Status Matrix

| # | Game | Android Package ID | Firebase Android App ID (`mobilesdk_app_id`) | Vault `google-services.json` | Local Repo Status | Unity / Gradle Baseline | Targeting Enabled (DB) | Rollout Phase Status |
|---:|---|---|---|---|---|---|---|---|
| 1 | **Block Grid Zen** *(Pilot)* | `com.emperorsmartsolutions.block_grid_zen_offline` | `1:403886749307:android:84e86a26eebf5b0a96d4de` | Verified (1-client) | Cloned (`game_011_block_grid_zen_offline`) | Unity `6000.3.29f1` / Gradle `9.3.1` / AGP `9.1.1` | `true` *(prod & local DB; `FCM_DRY_RUN=true` safe default)* | **PHASE D PASSED ON PHYSICAL S25 FE (45/45 Unity tests + Dev APK + Live FID Registration + Real Foreground/Background/Terminated FCM Push + DB Telemetry verified; Play Integrity App Check pending Play Internal Testing AAB; Phase E held pending approval)** |
| 2 | **InkClash: Nonogram Duel** | `com.emperorsmartsolutions.nonogramduelstudio` | `1:403886749307:android:23ab97e7aa02b11c96d4de` | Verified (1-client) | Cloned (`game_001_nonogram_duel_studio`) | Unity `6000.3.29f1` (preserve `com.unity.mobile.notifications: 2.4.2`, `emperor_duel_alerts`, `InkClashBrandAudio.androidlib`, `callbackOrder = 50`) | `true` *(no devices until Phase E)* | **QUEUED FOR PHASE E (Held awaiting approval)** |
| 3 | **The Snack & Ladder Multiplayer** | `com.emperorsmartsolutions.snackandladdermultiplayer` | `1:403886749307:android:1efc5c0c0117d12e96d4de` | Verified (1-client) | Cloned | Unity `6000.x` | `true` *(no devices until Phase E)* | **QUEUED FOR PHASE E (Held)** |
| 4 | **FLIPORA – Classic Card Game** | `com.aviralshukla.flipora` | `1:403886749307:android:2131a7b50011b61796d4de` | Verified (1-client) | Cloned (has pre-existing Git conflict & `minifyRelease=true`) | Requires Git conflict review + `proguard-ess-notifications.pro` + separate AdMob test-ID review | `true` *(no devices until Phase E)* | **BLOCKED / PHASE E REVIEW REQUIRED** |
| 5 | **Carrom Clash** *(Protected)* | `com.emperorsmartsolutions.carromclash` | `1:403886749307:android:ee1e52da3229272296d4de` | Verified (Vault only — NOT copied to game) | Cloned (`game_021_carrom_clash` — **100% UNTOUCHED**) | Legacy Firebase project `carrom-clash-c3efc` (OAuth `carromclash://oauth`, Analytics, AdMob, Unity Ads) | `false` | **MIGRATION_HOLD (DO NOT TOUCH without separate migration approval)** |
| 6 | **Obsidrop: Tower Smash 3D** | `com.obsidrop.game` | `1:403886749307:android:d1ef977f7ab863a996d4de` | Verified (1-client) | Not cloned locally | Pending repo discovery | `true` *(no devices)* | **AWAITING REPO (Phase E)** |
| 7 | **Tic Tac Toe** | `com.emperorsmartsolutions.com.tictalctoe` | `1:403886749307:android:16a2b18306e4620796d4de` | Verified (1-client) | Not cloned locally | Pending repo discovery | `true` *(no devices)* | **AWAITING REPO (Phase E)** |
| 8 | **Chess Arena** | `com.emperorsmartsolutions.com` | `1:403886749307:android:73ddd2fa3420a93996d4de` | Verified (1-client) | Not cloned locally | Pending repo discovery | `true` *(no devices)* | **AWAITING REPO (Phase E)** |
| 9 | **Smack Sprint** | `com.smacksprint.runner` | `1:403886749307:android:a85543acf553842596d4de` | Verified (1-client) | Not cloned locally | Pending repo discovery | `true` *(no devices)* | **AWAITING REPO (Phase E)** |
| 10 | **Twist & Timber** | `com.emperorsmartsolution.com` | `1:403886749307:android:b481cc152a09bf6796d4de` | Verified (1-client) | Not cloned locally | Pending repo discovery | `true` *(no devices)* | **AWAITING REPO (Phase E)** |
| 11 | **Fruit Slash** | `com.emperorsmartsolutions.fruitslash` | `1:403886749307:android:c8543460fc942eee96d4de` | Verified (1-client) | Not cloned locally | Pending repo discovery | `true` *(no devices)* | **AWAITING REPO (Phase E)** |
| 12 | **Neon Ball Runner 3D** | `com.emperorsmartsolutions.neonballrunner` | `1:403886749307:android:d2788a196ded220696d4de` | Verified (1-client) | Not cloned locally | Pending repo discovery | `true` *(no devices)* | **AWAITING REPO (Phase E)** |
| 13 | **Brick Glide** | `com.brickrush.game` | `1:403886749307:android:c55a7f0774f7afe596d4de` | Verified (1-client) | Not cloned locally | Pending repo discovery | `true` *(no devices)* | **AWAITING REPO (Phase E)** |
| 14 | **Squad Breach: Bridge War 3D** | `com.emperorsmartsolutions.squadbreach` | `1:403886749307:android:7ff000f4ecd7318496d4de` | Verified (1-client) | Not cloned locally | Draft/Rejected — targeting locked OFF | `false` | **DISABLED / AWAITING REPO** |
| 15 | **Apex Trail** | `com.emperorsmartsolutions.apextrail` | `1:403886749307:android:e720b21da1eb415696d4de` | Verified (1-client) | Not cloned locally | Draft/Rejected — targeting locked OFF | `false` | **DISABLED / AWAITING REPO** |
| 16 | **Playzo Bowling** | `com.emperorsmartsolutions.playzobowling` | `1:403886749307:android:aa0a857e2af1a4d796d4de` | Verified (1-client) | Not cloned locally | Draft/Rejected — targeting locked OFF | `false` | **DISABLED / AWAITING REPO** |
| 17 | **Sniper: Shadow Protocol** | `com.emperorsmartsolutions.shadowprotocol` | `1:403886749307:android:9e849c067004847296d4de` | Verified (1-client) | Not cloned locally | Draft/Rejected — targeting locked OFF | `false` | **DISABLED / AWAITING REPO** |

---

## 2. Explicitly Excluded Applications (Never Included in Rollout)

| App | Package ID | Status |
| :--- | :--- | :--- |
| **SlinkByte** | `com.emperorsmartsolutions.slinkbyte` | Previously registered in Firebase, strictly excluded from 17-game rollout; `targetingEnabled = false`. |
| **Ludo Vibe** | Pending Play Console verification | Unregistered and excluded until final Android package ID and registration approval are confirmed. |
| **AMAZING BRICKS** | Pending Play Console verification | Unregistered and excluded until final Android package ID and registration approval are confirmed. |

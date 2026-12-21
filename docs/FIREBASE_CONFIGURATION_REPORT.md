# Firebase Configuration Report — ESS Multi-Game Push Notification Center

- **Completed Date:** `2026-12-18`
- **Firebase Project Name:** `ESS-MULTIGAME-NOTIFICATIONS`
- **Firebase Project ID:** `ess-multigame-notifications`
- **Firebase Project Number / FCM Sender ID:** `403886749307`
- **Primary Owner Account:** `emperorsmartsolutions@gmail.com` (`Emperor Smart Solutions` — **Sole Active Owner**)
- **Secondary Account (Least Privilege):** `karanmack5356@gmail.com` (**Active `Viewer` only** — initial Owner invite revoked and replaced with `Viewer`, verified `2026-12-18`)
- **Firebase Cloud Messaging API (V1):** **ENABLED** *(Legacy API: Disabled)*
- **Google Analytics:** Enabled (linked to studio `Emperor Smart Solutions` Analytics account)
- **Firebase Admin SDK Service Account Email:** `firebase-adminsdk-fbsvc@ess-multigame-notifications.iam.gserviceaccount.com`

---

## 1. Local Secret Vault Locations (Outside Git — Zero Secrets in Repo)

| Artifact | Local Vault Path | Git Status |
| :--- | :--- | :--- |
| Firebase Admin SDK Private Key JSON | `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json` | Outside Git (strictly backend-only) |
| Combined 18-Client `google-services.json` | `C:\Users\SYSTEM3\.ess-vault\push-firebase\google-services-all-18.json` | Outside Git |
| 18 Individually Scoped Per-Game `google-services.json` Files | `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<game_slug>\google-services.json` | Outside Git (copied per game during Phase 4/6 Unity integration) |
| Pre-Migration Backup Snapshot (SHA-256 Verified) | `C:\Users\SYSTEM3\.ess-vault\backups\firebase_pre_migration_20261218_134450\` | Preserved untouched (`carrom-clash-c3efc`, manifests, Gradle templates) |

---

## 2. Verified Registered Android Applications (18 / 18)

| # | Game Slug | App Nickname | Exact Verified Android Package ID | Exact Firebase Android App ID | Scoped Vault File |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | `block_grid_zen` | Block Grid Zen | `com.emperorsmartsolutions.block_grid_zen_offline` | `1:403886749307:android:84e86a26eebf5b0a96d4de` | `per-game/block_grid_zen/google-services.json` |
| 2 | `inkclash` | InkClash: Nonogram Duel | `com.emperorsmartsolutions.nonogramduelstudio` | `1:403886749307:android:23ab97e7aa02b11c96d4de` | `per-game/inkclash/google-services.json` |
| 3 | `snack_and_ladder` | The Snack & Ladder Multiplayer | `com.emperorsmartsolutions.snackandladdermultiplayer` | `1:403886749307:android:1efc5c0c0117d12e96d4de` | `per-game/snack_and_ladder/google-services.json` |
| 4 | `slinkbyte` | SlinkByte | `com.emperorsmartsolutions.slinkbyte` | `1:403886749307:android:7bfa85e55b0c276e96d4de` | `per-game/slinkbyte/google-services.json` |
| 5 | `flipora` | FLIPORA - Classic Card Game | `com.aviralshukla.flipora` | `1:403886749307:android:2131a7b50011b61796d4de` | `per-game/flipora/google-services.json` |
| 6 | `carrom_clash` | Carrom Clash | `com.emperorsmartsolutions.carromclash` | `1:403886749307:android:ee1e52da3229272296d4de` | `per-game/carrom_clash/google-services.json` |
| 7 | `obsidrop` | Obsidrop: Tower Smash 3D | `com.obsidrop.game` | `1:403886749307:android:d1ef977f7ab863a996d4de` | `per-game/obsidrop/google-services.json` |
| 8 | `tic_tac_toe` | Tic Tac Toe | `com.emperorsmartsolutions.com.tictalctoe` | `1:403886749307:android:16a2b18306e4620796d4de` | `per-game/tic_tac_toe/google-services.json` |
| 9 | `chess_arena` | Chess Arena | `com.emperorsmartsolutions.com` | `1:403886749307:android:73ddd2fa3420a93996d4de` | `per-game/chess_arena/google-services.json` |
| 10 | `smack_sprint` | Smack Sprint | `com.smacksprint.runner` | `1:403886749307:android:a85543acf553842596d4de` | `per-game/smack_sprint/google-services.json` |
| 11 | `twist_and_timber` | Twist & Timber | `com.emperorsmartsolution.com` | `1:403886749307:android:b481cc152a09bf6796d4de` | `per-game/twist_and_timber/google-services.json` |
| 12 | `fruit_slash` | Fruit Slash | `com.emperorsmartsolutions.fruitslash` | `1:403886749307:android:c8543460fc942eee96d4de` | `per-game/fruit_slash/google-services.json` |
| 13 | `neon_ball_runner` | Neon Ball Runner 3D | `com.emperorsmartsolutions.neonballrunner` | `1:403886749307:android:d2788a196ded220696d4de` | `per-game/neon_ball_runner/google-services.json` |
| 14 | `brick_glide` | Brick Glide | `com.brickrush.game` | `1:403886749307:android:c55a7f0774f7afe596d4de` | `per-game/brick_glide/google-services.json` |
| 15 | `playzo_bowling` | Playzo Bowling | `com.emperorsmartsolutions.playzobowling` | `1:403886749307:android:aa0a857e2af1a4d796d4de` | `per-game/playzo_bowling/google-services.json` |
| 16 | `apex_trail` | Apex Trail | `com.emperorsmartsolutions.apextrail` | `1:403886749307:android:e720b21da1eb415696d4de` | `per-game/apex_trail/google-services.json` |
| 17 | `squad_breach` | Squad Breach: Bridge War 3D | `com.emperorsmartsolutions.squadbreach` | `1:403886749307:android:7ff000f4ecd7318496d4de` | `per-game/squad_breach/google-services.json` |
| 18 | `sniper_shadow_protocol` | Sniper: Shadow Protocol | `com.emperorsmartsolutions.shadowprotocol` | `1:403886749307:android:9e849c067004847296d4de` | `per-game/sniper_shadow_protocol/google-services.json` |

*(Deferred cleanly per approval: **Ludo Vibe** will be registered as App #19 once its final Play Store package ID is confirmed. Zero existing projects such as `carrom-clash-c3efc` were modified or deleted.)*

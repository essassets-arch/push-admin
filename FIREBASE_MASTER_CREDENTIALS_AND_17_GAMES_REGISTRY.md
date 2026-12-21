# FIREBASE_MASTER_CREDENTIALS_AND_17_GAMES_REGISTRY.md
## ESS Central Firebase Credential & 17-Game Registry Master Reference

- **Audit Date:** `2026-12-18`
- **Audit Mode:** **100% Strictly Read-Only** — zero credentials regenerated, zero Firebase/IAM/API changes, zero Unity project edits, zero backend/DB/Redis/`.env` changes, zero notifications sent.
- **Secret Hygiene Attestation:** **Zero secrets, private keys, passwords, or raw API/auth tokens appear in this document.** Every underlying credential file was verified directly on disk without printing secret contents.
- **Overall Readiness Classification:** **`PARTIALLY VERIFIED`** *(All 17/17 Firebase registrations, App IDs, `google-services.json` checksums, backups, and the 2048-bit RSA service account file are 100% verified; live FCM HTTP v1 network send, `firebase-admin` v14.7.0 FID upgrade, additive FID schema columns, and Play Integrity/App Check attestation remain pending Gate C/D execution).*

---

## 1. Executive Summary

| Verification Dimension | Verified Result | Status |
| :--- | :--- | :---: |
| **Central Firebase Project** | `ESS-MULTIGAME-NOTIFICATIONS` (`ess-multigame-notifications`, Project # / Sender ID `403886749307`) under sole Owner `emperorsmartsolutions@gmail.com` (`karanmack5356@gmail.com` = `Viewer`) | **`VERIFIED`** |
| **Approved 17-Game Android Registrations** | **17 / 17** registered as distinct Android apps inside the single central Firebase project; **17 / 17** match PostgreSQL `games` + `firebase_android_apps` | **`VERIFIED`** |
| **Per-Game `google-services.json` Files** | **17 / 17** exist, valid JSON, single-client isolated (`client.length === 1`), exact package ID & project match, **17 / 17** SHA-256 match backup mirror & `SHA256_CHECKSUMS.txt` | **`VERIFIED`** |
| **Central Firebase Service Account** | Exists outside Git at `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json`; valid JSON (`type: service_account`); cryptographically valid **RSA 2048-bit** private key; matches `ess-multigame-notifications`; loaded cleanly by running NestJS backend (`firebaseAdmin: "initialized"`) | **`VERIFIED`** *(file & local SDK init)* / **`UNVERIFIED`** *(live Google OAuth + FCM HTTP v1 network send withheld under `FCM_DRY_RUN=true`)* |
| **FID Delivery & Backend SDK Alignment** | Installed `firebase-admin` is **`13.10.0`** (legacy `tokens` API only). Official FID targeting (`fid` / `fids` via `FidMulticastMessage`) requires upgrading to **`firebase-admin ^14.7.0`** + additive FID columns in Prisma (Gate C). | **`PARTIALLY VERIFIED`** |
| **Carrom Clash & Excluded Games Protection** | `Carrom Clash` live repo remains bit-for-bit untouched on `carrom-clash-c3efc`; `SlinkByte`, `Ludo Vibe`, and `AMAZING BRICKS` remain excluded/disabled | **`VERIFIED`** |
| **Security & Secret-Leak Scan** | **0** private keys or service-account JSONs in `D:\push-admin`, **0** across all 8 local Unity repos, **0** across all **30** local APK/AAB build archives; strict NTFS ACLs on vault folder | **`VERIFIED`** *(with 3 Gate C hardening items flagged)* |

---

## 2. Central Firebase Project Information

Verified directly across `firebase-service-account.json`, all 17 per-game `google-services.json` files, `registration_manifest.json`, PostgreSQL `firebase_projects`, and live local backend `/api/v1/health/ready`:

| Field | Verified Value | Source Verified |
| :--- | :--- | :--- |
| **Primary Google Account (Sole Owner)** | `emperorsmartsolutions@gmail.com` | Firebase Console IAM (verified post-reload in Phase 1.5B) |
| **Secondary Account (Least Privilege)** | `karanmack5356@gmail.com` (**`Viewer`** only · `0` pending invites) | Firebase Console IAM (corrected & verified in Phase 1.5B) |
| **Firebase Project Display Name** | `ESS-MULTIGAME-NOTIFICATIONS` | `firebase_projects.display_name` & Registration Report |
| **Firebase Project ID** | `ess-multigame-notifications` | `firebase-service-account.json` + all 17 `google-services.json` |
| **Firebase Project Number** | `403886749307` | All 17 `google-services.json` (`project_info.project_number`) |
| **FCM Sender ID** | `403886749307` | Identical to Project Number (`firebase_projects.fcm_sender_id`) |
| **Messaging API** | **Firebase Cloud Messaging API (HTTP v1)** — Enabled (Legacy API Disabled) | Firebase Console Cloud Messaging settings |
| **Backend Runtime** | NestJS 11 (`D:\push-admin\apps\api`, Node `v22.23.5`, TypeScript strict) | Verified live on `http://127.0.0.1:4400/api/v1` |
| **Database** | PostgreSQL `18` (`ess_push_center`) + Prisma ORM `6.19.3` (19 tables) | Verified live (`database: "ok"`) |
| **Queue & Rate-Limit Store** | Redis `8.12.2` (`redis:8-alpine`, `noeviction`, `appendonly=yes`, `127.0.0.1:6385`) + BullMQ `5.49.1` | Verified live (`redis: "ok"`, `bullmq: "active"`) |
| **Admin Panel** | Next.js `16.5.3` App Router (`D:\push-admin\apps\admin`, Tailwind CSS 4) | Verified live on `http://127.0.0.1:3400` |
| **Unity Integration Package** | `ESS.MultiGameNotifications` (`Packages/com.ess.multigame-notifications/`, planned Gate B) | Architecture approved; awaiting Gate B approval |

---

## 3. Approved 17-Game Registry

All 17 approved games verified 1-to-1 across Google Play Console, Firebase `ess-multigame-notifications`, vault per-game `google-services.json`, and PostgreSQL `games` + `firebase_android_apps`:

| No. | Game | Exact Android Package ID | Internal Slug | Play Console Status | DB Status / Targeting | Registration Verified |
| :-: | :--- | :--- | :--- | :--- | :--- | :---: |
| 1 | Obsidrop: Tower Smash 3D | `com.obsidrop.game` | `obsidrop` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 2 | Carrom Clash | `com.emperorsmartsolutions.carromclash` | `carrom_clash` | Production | `PAUSED` / **`false`** *(Hold)* | `VERIFIED` |
| 3 | Tic Tac Toe | `com.emperorsmartsolutions.com.tictalctoe` | `tic_tac_toe` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 4 | Chess Arena | `com.emperorsmartsolutions.com` | `chess_arena` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 5 | Smack Sprint | `com.smacksprint.runner` | `smack_sprint` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 6 | Twist & Timber | `com.emperorsmartsolution.com` | `twist_and_timber` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 7 | Fruit Slash | `com.emperorsmartsolutions.fruitslash` | `fruit_slash` | Production *(In review)* | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 8 | FLIPORA – Classic Card Game | `com.aviralshukla.flipora` | `flipora` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 9 | The Snack & Ladder Multiplayer | `com.emperorsmartsolutions.snackandladdermultiplayer` | `snack_and_ladder` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 10 | Neon Ball Runner 3D | `com.emperorsmartsolutions.neonballrunner` | `neon_ball_runner` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 11 | Block Grid Zen *(Pilot)* | `com.emperorsmartsolutions.block_grid_zen_offline` | `block_grid_zen` | Production | `ACTIVE` / `true` *(Pilot)* | `VERIFIED` |
| 12 | InkClash: Nonogram Duel | `com.emperorsmartsolutions.nonogramduelstudio` | `inkclash` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 13 | Brick Glide | `com.brickrush.game` | `brick_glide` | Production | `ACTIVE` / `true` *(see Sec. 15)* | `VERIFIED` |
| 14 | Squad Breach: Bridge War 3D | `com.emperorsmartsolutions.squadbreach` | `squad_breach` | Draft *(In review)* | `DRAFT` / **`false`** | `VERIFIED` |
| 15 | Apex Trail | `com.emperorsmartsolutions.apextrail` | `apex_trail` | Draft *(In review)* | `DRAFT` / **`false`** | `VERIFIED` |
| 16 | Playzo Bowling | `com.emperorsmartsolutions.playzobowling` | `playzo_bowling` | Draft *(In review)* | `DRAFT` / **`false`** | `VERIFIED` |
| 17 | Sniper: Shadow Protocol | `com.emperorsmartsolutions.shadowprotocol` | `sniper_shadow_protocol` | Draft *(Rejected)* | `PAUSED` / **`false`** | `VERIFIED` |

---

## 4. Individual Firebase Android App IDs (`mobilesdk_app_id`)

Every `mobilesdk_app_id` below was extracted directly from its individual `google-services.json` file and cross-verified against PostgreSQL `firebase_android_apps` (**17 / 17 exact match**, **0 invented values**):

| No. | Game | Android Package ID | Firebase Project ID | Project # | Verified Firebase Android App ID (`mobilesdk_app_id`) | DB Match |
| :-: | :--- | :--- | :--- | :---: | :--- | :---: |
| 1 | Obsidrop: Tower Smash 3D | `com.obsidrop.game` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:d1ef977f7ab863a996d4de` | `MATCH` |
| 2 | Carrom Clash | `com.emperorsmartsolutions.carromclash` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:ee1e52da3229272296d4de` | `MATCH` |
| 3 | Tic Tac Toe | `com.emperorsmartsolutions.com.tictalctoe` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:16a2b18306e4620796d4de` | `MATCH` |
| 4 | Chess Arena | `com.emperorsmartsolutions.com` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:73ddd2fa3420a93996d4de` | `MATCH` |
| 5 | Smack Sprint | `com.smacksprint.runner` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:a85543acf553842596d4de` | `MATCH` |
| 6 | Twist & Timber | `com.emperorsmartsolution.com` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:b481cc152a09bf6796d4de` | `MATCH` |
| 7 | Fruit Slash | `com.emperorsmartsolutions.fruitslash` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:c8543460fc942eee96d4de` | `MATCH` |
| 8 | FLIPORA – Classic Card Game | `com.aviralshukla.flipora` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:2131a7b50011b61796d4de` | `MATCH` |
| 9 | The Snack & Ladder Multiplayer | `com.emperorsmartsolutions.snackandladdermultiplayer` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:1efc5c0c0117d12e96d4de` | `MATCH` |
| 10 | Neon Ball Runner 3D | `com.emperorsmartsolutions.neonballrunner` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:d2788a196ded220696d4de` | `MATCH` |
| 11 | Block Grid Zen | `com.emperorsmartsolutions.block_grid_zen_offline` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:84e86a26eebf5b0a96d4de` | `MATCH` |
| 12 | InkClash: Nonogram Duel | `com.emperorsmartsolutions.nonogramduelstudio` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:23ab97e7aa02b11c96d4de` | `MATCH` |
| 13 | Brick Glide | `com.brickrush.game` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:c55a7f0774f7afe596d4de` | `MATCH` |
| 14 | Squad Breach: Bridge War 3D | `com.emperorsmartsolutions.squadbreach` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:7ff000f4ecd7318496d4de` | `MATCH` |
| 15 | Apex Trail | `com.emperorsmartsolutions.apextrail` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:e720b21da1eb415696d4de` | `MATCH` |
| 16 | Playzo Bowling | `com.emperorsmartsolutions.playzobowling` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:aa0a857e2af1a4d796d4de` | `MATCH` |
| 17 | Sniper: Shadow Protocol | `com.emperorsmartsolutions.shadowprotocol` | `ess-multigame-notifications` | `403886749307` | `1:403886749307:android:9e849c067004847296d4de` | `MATCH` |

---

## 5. Per-Game `google-services.json` Mapping & SHA-256 Verification

All 17 files reside in `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\google-services.json` and are bit-for-bit mirrored in `C:\Users\SYSTEM3\.ess-vault\backups\firebase_17games_registered_20261218\per-game\<slug>\google-services.json`. Every file contains **strictly `1` client entry (`client.length === 1`)** so no APK ever bundles another game's client metadata:

| No. | Slug | Vault File Path | Exists / Valid JSON / Pkg Match | Backup & Checksum Match | Verified Full SHA-256 Checksum |
| :-: | :--- | :--- | :---: | :---: | :--- |
| 1 | `obsidrop` | `...\per-game\obsidrop\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `6FE107C560B80D726F4AFB58F6F40930F7A45531BFEBC83B80AE39347882A7FE` |
| 2 | `carrom_clash` | `...\per-game\carrom_clash\google-services.json` *(HOLD — NOT copied to repo)* | `YES / YES / MATCH` | `MATCH / MATCH` | `D1A24CD845F6B79085BE99272FBD29D202E33A42F572BC6E1E9C8C97AAA2CAE3` |
| 3 | `tic_tac_toe` | `...\per-game\tic_tac_toe\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `4830FB275E6FA8A6D3CEED133AAC3056EAFFF757B386352BD9FCA430BF0F7DE2` |
| 4 | `chess_arena` | `...\per-game\chess_arena\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `836834131FFCDBB0D37D680F0D1155EBB46E85D142B4D1D5BA226B7DB2C37C7F` |
| 5 | `smack_sprint` | `...\per-game\smack_sprint\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `1F0A004FB6FF405686260D414C70784273E7DB38A060B290571D497D7EE1F5F9` |
| 6 | `twist_and_timber` | `...\per-game\twist_and_timber\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `BEBCE3055954CF5CCD049E8800C4B6FBA0E0F1D30DF10C3B4A7B1C610F601C71` |
| 7 | `fruit_slash` | `...\per-game\fruit_slash\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `09D8835BD3F854803DB715179CBF1E3415355C703C59E9B74AD70C0BF82CC957` |
| 8 | `flipora` | `...\per-game\flipora\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `C8672557E45A1D1E9908970012920CAEDC8FC6814556509963D3A338292136E0` |
| 9 | `snack_and_ladder` | `...\per-game\snack_and_ladder\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `9641B3ADB881410B2DE4FB251FECACA1CE86093DEEA0D06738A76813FE815A19` |
| 10 | `neon_ball_runner` | `...\per-game\neon_ball_runner\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `6BD7C08A56506D403FBC8A147D31DE687F174B978C787FA2202F972A0F1C01D7` |
| 11 | `block_grid_zen` | `...\per-game\block_grid_zen\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `2BE7C5191FA14C52CEF6759E8F437BF1867966AE9D4252191FEC492178ED05CB` |
| 12 | `inkclash` | `...\per-game\inkclash\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `B325E558ACDC290940867AA0D1B5B3E0651279B09795EFACA162EF6C1B293FB4` |
| 13 | `brick_glide` | `...\per-game\brick_glide\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `0F2343080FDFB7AB9EDD1AC988737F4ED027E6A452E2E13D803E2CFE7B2F0F43` |
| 14 | `squad_breach` | `...\per-game\squad_breach\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `0C3CF0C1A3278F49B0E3A5780B51403B3E60D48E9AA7E9CFA9C7A10B8450F65D` |
| 15 | `apex_trail` | `...\per-game\apex_trail\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `EBBDCC05D8FFBF7CB144454F6FD5077F7B0135691F5D59671A4B2871858B96BE` |
| 16 | `playzo_bowling` | `...\per-game\playzo_bowling\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `068F54A1937B211E19576D25FDF869DCB711C1A22D45F35A4A83D3C0991ADCBE` |
| 17 | `sniper_shadow_protocol` | `...\per-game\sniper_shadow_protocol\google-services.json` | `YES / YES / MATCH` | `MATCH / MATCH` | `99EBB41C66FFCDD8337BE83B2A7ECB79EAAABDB4CAC9436DB76F4AABC9C2DC1E` |

*(Full base path prefix for all rows above: `C:\Users\SYSTEM3\.ess-vault\push-firebase\`)*

---

## 6. Central Firebase Service Account

Verified directly without printing any secret contents:

| Property | Verified Result |
| :--- | :--- |
| **Credential Name** | Central Firebase Admin SDK Service Account |
| **Exact File Path** | `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json` |
| **File Exists** | **`YES`** |
| **JSON Validity** | **`VALID`** |
| **Credential Type** | `service_account` |
| **Service Account Email** | `firebase-adminsdk-fbsvc@ess-multigame-notifications.iam.gserviceaccount.com` |
| **Associated Project ID** | `ess-multigame-notifications` (**EXACT MATCH**) |
| **`private_key_id` Field** | **Present** *(non-empty, >= 16 chars — value redacted)* |
| **`private_key` Field** | **Present & Cryptographically Valid** — verified via Node.js `crypto.createPrivateKey()` as valid **RSA 2048-bit PEM** (`BEGIN PRIVATE KEY` / `END PRIVATE KEY` — zero key bytes printed) |
| **OAuth Token Endpoint (`token_uri`)** | `https://oauth2.googleapis.com/token` |
| **NTFS File Permissions (`icacls`)** | Restricted strictly to `NT AUTHORITY\SYSTEM`, `BUILTIN\Administrators`, and `DESKTOP-OSKHQLU\SYSTEM3` (no `Everyone` or `Users` read access) |
| **Firebase Admin SDK Compatibility** | Loaded cleanly by NestJS `FirebaseMessagingService` (`GET /api/v1/health/ready` → `firebaseAdmin: "initialized"`); **however**, live Google OAuth token minting & live FCM HTTP v1 API delivery have **NOT** yet been executed (`FCM_DRY_RUN=true`) |

---

## 7. Complete Credential Master Table

| Credential / Configuration | Quantity | Required For | Required / Optional | Provisioning | Sensitivity | Storage Location | Component Using It | Exists | Verification |
|---|---:|---|---|---|---|---|---|---|---|
| **Firebase Project ID** | 1 | All 17 games & backend | Required | Manually created | Public config | Firebase metadata, DB `firebase_projects`, `.env` | Backend, Unity, Admin | Yes | **Verified** (`ess-multigame-notifications`) |
| **Firebase Project Number** | 1 | All 17 games & FCM | Required | Auto-assigned by GCP | Public config | Firebase metadata, `google-services.json`, DB | Backend, Unity | Yes | **Verified** (`403886749307`) |
| **FCM Sender ID** | 1 | Messaging routing | Required | Auto-assigned by FCM | Public config | Firebase metadata, `google-services.json`, DB | Unity Android, Backend | Yes | **Verified** (`403886749307`) |
| **Firebase Android App ID** | 17 | Individual Android apps | Required | Auto-generated per app | Public config | Per-game `google-services.json`, DB `firebase_android_apps` | Unity Android, Backend targeting | Yes (17/17) | **Verified** (17/17 exact DB + JSON match) |
| **`google-services.json`** | 17 | Unity Android Gradle build | Required | Generated per Firebase app | App config *(contains restricted client API key — keep outside public Git)* | `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\` + mirrored backup | Unity Android build pipeline | Yes (17/17) | **Verified** (17/17 valid JSON + SHA-256 match) |
| **Firebase Service Account JSON** | 1 | NestJS backend auth | Required | Manually generated in Firebase Console | **HIGHLY SENSITIVE** | `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json` (read-only secret mount in prod) | NestJS backend ONLY | Yes | **Verified** (valid JSON + project match + SDK init) |
| **Service Account Private Key** | 1 credential | Signing Google OAuth JWT assertions | Required | Inside service account JSON | **CRITICAL SECRET** | Strictly inside protected service account file (never in Git, DB, frontend, or APK) | `firebase-admin` / `google-auth-library` | Yes | **Presence & RSA-2048 PEM format verified** (never printed) |
| **OAuth Access Token** | Auto-generated | Calling FCM HTTP v1 REST endpoints | Required at send time | Auto-minted & refreshed by `google-auth-library` | **SENSITIVE (short-lived)** | Ephemeral runtime RAM only (never logged or persisted) | NestJS backend (`firebase-admin`) | Runtime | **Unverified live** (`FCM_DRY_RUN=true` prevents external send) |
| **Firebase Installation ID (FID)** | Per installation | Modern FCM app-instance identification & targeting | Required (Target Architecture) | Auto-generated per app install by Firebase Installations | Sensitive installation ID | PostgreSQL `device_installations` (additive FID columns pending Gate C) | Unity SDK + NestJS backend | Runtime | **Schema/SDK upgrade pending Gate B/C** |
| **FCM Registration Token** | Per installation (where used) | Legacy token-based delivery | Legacy / Optional | Auto-generated & refreshed by FCM | **SENSITIVE** | PostgreSQL `device_installations` (masked in Admin UI) | Current Phase 2 backend (`firebase-admin 13.10.0`) | Runtime | **Schema & masking verified** (Phase 2 tests; transitioning to FID in Gate C) |
| **Backend Environment Variables** | 21 vars in `apps/api/.env` | API, DB, Redis, JWT, Encryption, Firebase path | Required | Manually / script provisioned | Mixed (contains secrets) | `D:\push-admin\apps\api\.env` (gitignored) / VPS secret store | NestJS API & BullMQ Workers | Yes | **Names verified** (Sec. 9; never printed) |
| **Firebase Admin SDK** | 1 backend integration | Sending FCM messages | Required | npm dependency in `apps/api/package.json` | Code dependency | `apps/api/node_modules/firebase-admin` | NestJS `FirebaseMessagingService` | Yes (`13.10.0`) | **Partially Verified** — initialized locally, **must upgrade to `^14.7.0` in Gate C for FID `fid`/`fids` targeting** |

---

## 8. Backend Authentication Requirements & Current Implementation Audit

Inspected directly against `D:\push-admin\apps\api\src\modules\firebase\firebase-messaging.service.ts`, `src\config\env.ts`, `src\common\guards\`, and `apps\api\package.json`:

| Requirement | Current NestJS Backend Implementation Status | Gap / Required Action |
| :--- | :--- | :--- |
| **Firebase Admin SDK on Backend Only** | **IMPLEMENTED** — `firebase-admin` exists exclusively in `apps/api`; zero Firebase Admin code or credentials exist in `apps/admin` or any Unity project. | Upgrade `firebase-admin` from `13.10.0` → **`^14.7.0`** in Gate C for FID targeting (`fid`/`fids`). |
| **Service Account Authentication & Project Match** | **IMPLEMENTED** — `FirebaseMessagingService.onModuleInit()` reads `FIREBASE_SERVICE_ACCOUNT_PATH` via `fs.readFileSync`, calls `admin.credential.cert(serviceAccount)` with explicit `projectId: env.FIREBASE_PROJECT_ID`. | Add explicit startup assertion rejecting boot if `serviceAccount.project_id !== env.FIREBASE_PROJECT_ID`. |
| **Secure Credential Loading (Zero DB Plaintext)** | **IMPLEMENTED** — `firebase_projects.credential_vault_ref` stores only the pointer string `env:FIREBASE_SERVICE_ACCOUNT_PATH` (zero private keys in PostgreSQL). | None. |
| **FCM HTTP v1 & Google OAuth Refresh** | **IMPLEMENTED (Library Level)** — `firebase-admin` uses Google Auth Library (`google-auth-library`) to mint and refresh OAuth2 access tokens against `https://oauth2.googleapis.com/token` for FCM HTTP v1. | **NOT YET VERIFIED LIVE** because `FCM_DRY_RUN=true`; verify on restricted QA device in Gate D. |
| **Error Classification & Invalid Registration Cleanup** | **IMPLEMENTED** — `classifyFcmError()` distinguishes `PERMANENT_TOKEN` (`UNREGISTERED`/`INVALID`), `PERMANENT_CONFIG`, and `TRANSIENT`; `DeliveryService` automatically marks invalid installations and retries only transient failures (verified in Phase 2 tests). | Extend error-code handling in Gate C for FID-specific FCM HTTP v1 errors under `firebase-admin ^14.7.0`. |
| **No Private Keys in Frontend / Unity / Git** | **VERIFIED** — `0` private keys in `apps/admin`, `0` in all 8 Unity repos, `0` in 30 APK/AAB archives, `.gitignore` blocks `.env`, `*firebase-adminsdk*.json`, `firebase-service-account.json`, `google-services*.json`. | Initialize Git in `D:\push-admin` before first commit so `.gitignore` actively guards staging. |
| **Installation Registration Security (Zero Static APK Secret)** | **PARTIAL** — Currently implements per-game AES-256-GCM encrypted `game_sdk_keys` HMAC-SHA256 + ±300s timestamp + single-use Redis nonce + package match. | **Gate C Hardening:** Add **Play Integrity / Firebase App Check** attestation issuing ephemeral per-installation signing credentials so no permanent server HMAC secret is ever embedded inside a release APK. |

---

## 9. Environment Variable Inventory (Names ONLY — Zero Values Disclosed)

Inspected read-only against `D:\push-admin\apps\api\.env`, `apps\api\src\config\env.ts`, and `apps\admin\.env.example`:

### 9.1 Backend (`D:\push-admin\apps\api\.env`)
| Variable Name | Sensitivity | Current Status | Notes |
| :--- | :---: | :--- | :--- |
| `FIREBASE_PROJECT_ID` | Public Config | **Present and verified** | Matches `ess-multigame-notifications` |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Path Reference | **Present and verified** | Points to valid vault JSON file; loaded by running API |
| `FCM_DRY_RUN` | Operational Flag | **Present and verified** | Currently `true` (safety lock preventing accidental live pushes) |
| `FIREBASE_CLIENT_EMAIL` | Secret/Config | **Not required by current implementation** | Read directly from mounted service account JSON file |
| `FIREBASE_PRIVATE_KEY` | Critical Secret | **Not required by current implementation** | Read directly from mounted service account JSON file (preferred over multiline `.env` key) |
| `FIREBASE_DATABASE_URL` | Config | **Not required by current implementation** | Realtime Database is not used; FCM only |
| `DATABASE_URL` | **Secret** | **Present and verified** | Connected live to PostgreSQL 18 `ess_push_center` (`database: "ok"`) |
| `REDIS_URL` | Config/Secret | **Present and verified** | Connected live to isolated Redis 8 `noeviction` (`127.0.0.1:6385`, `redis: "ok"`) |
| `REDIS_DISABLED` | Operational Flag | **Present and verified** | `false` locally; forbidden to be `true` in production |
| `JWT_ACCESS_SECRET` | **Critical Secret** | **Present and verified** | Non-empty (>= 32 chars validated by Zod on boot) |
| `JWT_REFRESH_SECRET` | **Critical Secret** | **Present and verified** | Non-empty (>= 32 chars validated by Zod on boot) |
| `APP_ENCRYPTION_KEY` | **Critical Secret** | **Present and verified** | 64-hex-char (32-byte) AES-256-GCM key validated by Zod on boot |
| `JWT_ACCESS_TTL_SEC` | Config | **Present and verified** | Access token lifetime |
| `JWT_REFRESH_TTL_SEC` | Config | **Present and verified** | Refresh token lifetime |
| `NODE_ENV` | Config | **Present and verified** | `development` locally |
| `PORT` / `HOST` | Config | **Present and verified** | Local loopback listener (`127.0.0.1:4400`) |
| `WORKER_MODE` | Config | **Present and verified** | `all` (`api` + BullMQ workers active) |
| `TRUST_PROXY_HOPS` | Security Config | **Present and verified** | Safe proxy IP hop count |
| `CORS_ALLOWED_ORIGINS` | Security Config | **Present and verified** | Restricts allowed admin frontend origins |
| `COOKIE_SECURE` | Security Config | **Present and verified** | `false` on HTTP localhost; enforced `true` in production by `env.ts` |
| `COOKIE_DOMAIN` | Config | **Present (empty — intentional for localhost)** | Populated for production subdomain in Phase 7 |
| `SEED_SUPER_ADMIN_EMAIL` | Config | **Present and verified** | Used only by `prisma:seed` |
| `SEED_SUPER_ADMIN_PASSWORD` | **Secret** | **Present and verified** | Used only by `prisma:seed` |

### 9.2 Admin Panel (`D:\push-admin\apps\admin\.env.example`)
| Variable Name | Sensitivity | Current Status | Notes |
| :--- | :---: | :--- | :--- |
| `API_INTERNAL_URL` | Internal Config | **Present in `.env.example` (defaults safely to `http://127.0.0.1:4400`)** | Used strictly server-side by Next.js `rewrites()` and `server-auth.ts`; never exposed to browser JS |

---

## 10. FID and FCM Token Architecture

### 10.1 Core Identifier Distinctions (Never Conflate or Interchange!)

| Identifier | Scope | Lifecycle | Sensitivity | Usage Rule |
| :--- | :--- | :--- | :---: | :--- |
| **Firebase Android App ID (`mobilesdk_app_id`)** | 1 per registered Android game (17 total) | Static per Firebase Android app registration | Public app config | Identifies WHICH Android game app is connecting inside `ess-multigame-notifications`. |
| **Firebase Installation ID (FID)** | 1 per installed game instance on a device | Auto-generated by Firebase Installations upon install; rotates on reinstall/clear data/unregistration | Sensitive installation ID | **Target modern FCM identifier.** Three ESS games on the same phone produce **3 distinct FIDs** (FID A, FID B, FID C). Must be sent via FCM HTTP v1 **`fid` / `fids`** fields (`firebase-admin >= 14.1.0`), **NOT** assumed to be a legacy token string. |
| **FCM Registration Token** | 1 per installed game instance (when legacy token mode is active) | Auto-generated & refreshed by FCM | **Sensitive registration token** | **Legacy targeting approach.** Mutually exclusive with FID mode when `firebase_messaging_installation_id_enabled = true` is set in AndroidManifest (calling `getToken()` throws an API-disabled exception when FID mode is enabled). |

### 10.2 Actual Currently Supported Method vs Target FID Method
- **Current Phase 2 Backend (`firebase-admin 13.10.0`):** Currently implements `sendEachForMulticast({ tokens })` against `device_installations.fcm_token`. Verified directly against installed `.d.ts` definitions: `firebase-admin 13.10.0` has **no** `fid` / `fids` (`FidMulticastMessage`) fields.
- **Approved Target Architecture (Gate B + Gate C):**
  - **Unity/Android Client:** Enables `<meta-data android:name="firebase_messaging_installation_id_enabled" android:value="true" />` and uses `FirebaseMessaging.RegistrationReceived` / `RegisterAsync()` (Unity SDK `v14.3.0`) or `FirebaseMessagingService.onRegistered(installationId)` / `FirebaseMessaging.getInstance().register()` (Android BoM `35.3.0`), transmitting `identifierType: "FID"` + `firebaseInstallationId`.
  - **NestJS Backend:** Upgrades to **`firebase-admin ^14.7.0`** (`getMessaging().send({ fid })` and `getMessaging().sendEachForMulticast({ fids })`) with additive Prisma FID columns (`identifier_type`, `firebase_installation_id`).

---

## 11. Unity Notification SDK Integration Requirements (`ESS.MultiGameNotifications`)

- **Reusable Package Target:** `Packages/com.ess.multigame-notifications/` (adapter-based `IESSPushProvider`, zero gameplay mutations).
- **Per-Game Isolation:** Each integrated game receives **only its own** single-client `google-services.json` from `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\google-services.json`, verified at build time by an Editor validator against `PlayerSettings.applicationIdentifier` and the expected `mobilesdk_app_id`.
- **Android Toolchain Target (Verified Locally):** Unity `6000.3.29f1` (`Gradle 9.3.1` + `AGP 9.1.1` `plugins {}` DSL) + `com.google.gms.google-services:4.6.0` + `firebase-bom:35.3.0` + `firebase-messaging` + Android 13+ `POST_NOTIFICATIONS` + `firebase_messaging_installation_id_enabled = true` + R8 `-keep` rules (`proguard-user.txt`).
- **Pilot First:** Integrate **only** `Block Grid Zen` (`com.emperorsmartsolutions.block_grid_zen_offline`) in Gate D after Gate B (SDK) and Gate C (Backend FID upgrade) are approved.

---

## 12. Secure Storage and Backup Locations

| Asset | Exact Verified Location | Backup / Redundancy | Access Control Verified |
| :--- | :--- | :--- | :--- |
| **Central Service Account JSON** | `C:\Users\SYSTEM3\.ess-vault\push-firebase\firebase-service-account.json` | Outside Git; keep encrypted offline backup before VPS deploy | `SYSTEM`, `Administrators`, `SYSTEM3` ONLY (`icacls` verified) |
| **17 Scoped `google-services.json` Files** | `C:\Users\SYSTEM3\.ess-vault\push-firebase\per-game\<slug>\google-services.json` | Mirrored 17/17 bit-for-bit in `C:\Users\SYSTEM3\.ess-vault\backups\firebase_17games_registered_20261218\per-game\` | Outside Git; `SYSTEM`, `Administrators`, `SYSTEM3` ONLY |
| **Registration Manifest & Checksums** | `C:\Users\SYSTEM3\.ess-vault\backups\firebase_17games_registered_20261218\{registration_manifest.json, SHA256_CHECKSUMS.txt, google-services-all-18.json}` | 18 SHA-256 entries (17 approved + SlinkByte) — **17/17 approved files match live SHA-256** | Outside Git |
| **Pre-Migration Safety Backup** | `C:\Users\SYSTEM3\.ess-vault\backups\firebase_pre_migration_20261218_134450\` + `C:\Users\SYSTEM3\.ess-vault\carrom_google-services.json` | Verified bit-for-bit identical (`6ED643AC...`) to live Carrom Clash config | Outside Git |

---

## 13. Carrom Clash Migration Protection

Verified directly on disk (100% read-only):

- **Live Unity Config Path:** `D:\projects\admob100\unity\games\game_021_carrom_clash\Assets\Plugins\Android\google-services.json`
- **Live Firebase Project Preserved:** **`carrom-clash-c3efc`** (`project_number: 861368550885`)
- **Live Firebase App ID Preserved:** `1:861368550885:android:c69f0b3bfee30832935b0c` (`com.emperorsmartsolutions.carromclash`)
- **Live SHA-256:** `6ED643AC7F23C51F746C6BD79B6560497774C3521DFDD550FA3B8E578D5CCF3D` — **`MATCH` (`backupSha256Match: true`)** against `C:\Users\SYSTEM3\.ess-vault\carrom_google-services.json`.
- **Preserved Production Systems:** GA4 Property `570370143`, `carromclash://oauth` (Google/Snapchat/Facebook login), `CarromFirebaseAnalyticsBridge.java`, `play-services-ads:23.6.0`, `unity-ads:4.22.0`, `AndroidManifest.xml`, custom Gradle templates, and release signing.
- **Central Push Center Status:** Registered in `ess-multigame-notifications` (`1:403886749307:android:ee1e52da3229272296d4de`) with vault config stored on hold, **database `targeting_enabled = false`, `status = PAUSED`**. Zero migration permitted without separate explicit approval.

---

## 14. Excluded Games and Registrations

| Application | Package ID | Firebase / Vault State | Rollout Status |
| :--- | :--- | :--- | :--- |
| **SlinkByte** | `com.emperorsmartsolutions.slinkbyte` | Additional previously registered app in `ess-multigame-notifications` (`1:403886749307:android:7bfa85e55b0c276e96d4de`, vault SHA-256 `2BA92C33C9A5F282616985A6589D21D628E3102855784E9A8D3367DC87D4BB8C`) | **OUTSIDE APPROVED 17-GAME SCOPE** — `status = DRAFT`, `targeting_enabled = false`. Do not integrate without approval. |
| **Ludo Vibe** | Unset for Android (`Standalone: com.DefaultCompany.2D-URP`) | **NOT registered** in Firebase or PostgreSQL | **EXCLUDED** (Unity `6000.6.11f1` also missing AndroidPlayer). |
| **AMAZING BRICKS** (`D:\bricks`) | `com.amazingbricks.game` | **NOT registered** in Firebase or PostgreSQL *(distinct from approved #13 Brick Glide `com.brickrush.game`)* | **EXCLUDED**. |
| **Draft & Rejected Approved Games (#14–#17)** | `squadbreach`, `apextrail`, `playzobowling`, `shadowprotocol` | Registered in Firebase & vault; DB **`targeting_enabled = false`** | **HOLD** — Targeting stays disabled until Play Store approval & physical QA. |

---

## 15. Security Audit Findings (11-Point Read-Only Inspection)

| # | Security Risk Audited | Observed Result | Severity / Finding |
| :-: | :--- | :--- | :--- |
| 1 | **Service account private key committed to Git** | `D:\push-admin` has `.gitignore` blocking `.env` & `*firebase-adminsdk*.json` / `firebase-service-account.json`; `0` SA files inside `D:\push-admin` (`git` not initialized yet). | **PASS** *(Low note: run `git init` cleanly before first commit so `.gitignore` actively protects repo).* |
| 2 | **Service account private key inside Unity projects** | Scanned `Assets/` across all **8** local Unity repos (`Block Grid Zen`, `InkClash`, `Carrom Clash`, `FLIPORA`, `Snack & Ladder`, `SlinkByte`, `LudoVibe`, `bricks`): **`0` service account files, `0` private key hits**. | **PASS** |
| 3 | **Private key / service account inside APK/AAB** | Inspected ZIP entry tables across all **30** local `.apk`/`.aab` build archives (`4` Block Grid Zen, `7` InkClash, `17` Carrom Clash, `2` Snack & Ladder): **`0` suspect entries**. | **PASS** |
| 4 | **Secrets inside Markdown / source files** | Scanned `D:\push-admin` (all `.md`, `.ts`, `.json`, `.yml`, excluding `.env`/`node_modules`/`dist`/`.next`): **`0` actual secrets** (only 2 benign audit-prose mentions of the pattern string `AIzaSy` in `PHASE_2_PREFLIGHT_REPORT.md:47` & `PHASE_2_BACKEND_AUDIT_REPORT.md:57`). | **PASS** |
| 5 | **Publicly exposed credential folders** | Verified via Windows `icacls` on `C:\Users\SYSTEM3\.ess-vault\push-firebase` and `firebase-service-account.json`: access restricted strictly to `SYSTEM`, `Administrators`, and `SYSTEM3`. | **PASS** |
| 6 | **Duplicate or mismatched Firebase configurations** | All 17 approved per-game `google-services.json` files contain strictly `1` client entry matching its exact package ID (`0` duplicates, `0` cross-game leaks). *(Note: `C:\Users\SYSTEM3\Downloads\` still contains old external developer downloads for `flipora-c5eac` and `chess-arena-b9391` outside the vault — never copy from Downloads!)* | **PASS** *(Operational note on Downloads folder)* |
| 7 | **Wrong Firebase project association** | All 17 vault configs + service account + DB `firebase_projects` bind strictly to `ess-multigame-notifications` (`403886749307`); `Carrom Clash` live repo stays on `carrom-clash-c3efc`. | **PASS** |
| 8 | **Incorrect package ID mapping** | All 17/17 vault `google-services.json` files and DB `games` rows match the exact approved Play Console package IDs verbatim (including `tictalctoe`, `com.aviralshukla.flipora`, `com.emperorsmartsolution.com`). *(Local `FLIPORA` repo `ProjectSettings.asset` has an unresolved Git conflict `UU` — flagged in Gate A).* | **PASS (Vault/DB)** / **BLOCKED (FLIPORA local repo)** |
| 9 | **Unprotected backend registration endpoints** | All `/api/v1/installations/*` & `/api/v1/events/ingest` endpoints enforce `GameHmacGuard` (HMAC-SHA256 + ±300s timestamp + single-use Redis nonce + Redis rate limit) — **zero** unauthenticated registration routes exist. **However**, static per-game HMAC secrets MUST NOT be embedded in release APKs (per Master Implementation Prompt Sec. 9). | **MEDIUM (Gate C Action)** — Upgrade to Play Integrity / Firebase App Check attestation issuing ephemeral per-installation credentials before release APKs. |
| 10 | **Missing installation ownership validation** | `InstallationsService` and `EventsService` bind every write strictly to `req.authenticatedGame.id` & `firebaseAndroidAppId` (rejecting spoofed `packageId` with `403 PACKAGE_ID_MISMATCH`, verified in Phase 2 tests). | **PASS** |
| 11 | **Unauthorized cross-game targeting & premature activation** | `TargetingService` strictly joins `Game → GameFirebaseApp → DeviceInstallation` and enforces `ess_game_<slug>_*` topic prefixes (verified in Phase 2 tests). **Observation:** Local dev seed currently has `targeting_enabled = true` on the 12 published games (`carrom_clash` + 5 draft/rejected are `false`), whereas production rollout rules require keeping unintegrated games disabled until each passes physical QA. | **MEDIUM (Gate C/F Action)** — Add `integration_status` column and default unintegrated games to `targeting_enabled = false` before production activation. |

---

## 16. End-to-End Verification Matrix

| Check Category | Target Count | Verified Count | Method Executed | Status |
| :--- | :-: | :-: | :--- | :---: |
| Central Firebase Project Metadata | 1 | 1 | JSON parse + DB query + API `/health/ready` | `VERIFIED` |
| Approved Android App Registrations | 17 | 17 | Per-game JSON + DB `firebase_android_apps` | `VERIFIED` |
| Unique Firebase Android App IDs | 17 | 17 | Direct `mobilesdk_app_id` extraction + DB match | `VERIFIED` |
| Valid Single-Client `google-services.json` Files | 17 | 17 | JSON parse + `client.length === 1` + package/project match | `VERIFIED` |
| Mirrored Backup & SHA-256 Checksum Integrity | 17 | 17 | Live SHA-256 recomputed vs backup mirror & `SHA256_CHECKSUMS.txt` | `VERIFIED` |
| Central Service Account File & RSA-2048 Key | 1 | 1 | JSON parse + Node `crypto.createPrivateKey()` + live NestJS SDK init | `VERIFIED` |
| Carrom Clash Live Preservation | 1 | 1 | Live SHA-256 vs vault pre-migration backup (`6ED643AC...`) | `VERIFIED` |
| Secret-Leak Scan (Repo + 8 Unity Repos + 30 APK/AABs) | 39 targets | 39 | File/string scan + ZIP archive entry inspection (`0` leaks) | `VERIFIED` |
| Live FCM HTTP v1 Network Send & OAuth Mint | 1 | 0 | Intentionally withheld (`FCM_DRY_RUN=true`) | `UNVERIFIED` |
| `firebase-admin` FID (`fid`/`fids`) Delivery Support | 1 | 0 | Installed `13.10.0` lacks `fid`/`fids` (requires `^14.7.0`) | `NOT READY` |

---

## 17. Missing Credentials, Gaps & Required Actions

**No Firebase credentials are missing or mismatched.** All 17 `google-services.json` files, all 17 Firebase Android App IDs, backups, checksums, and the central service account JSON exist and verify cleanly.

The **only** remaining technical actions required before production FID push delivery are code/configuration upgrades in upcoming approved gates:

1. **Gate B (Unity SDK):** Build reusable `Packages/com.ess.multigame-notifications/` with FID manifest flag (`firebase_messaging_installation_id_enabled = true`) and dual `IESSPushProvider` adapters.
2. **Gate C (Backend FID & Attestation Upgrade):**
   - Upgrade `apps/api` `firebase-admin` from `13.10.0` → **`^14.7.0`** (`send({ fid })` + `sendEachForMulticast({ fids })`).
   - Add startup assertion confirming `serviceAccount.project_id === env.FIREBASE_PROJECT_ID`.
   - Apply additive Prisma migration adding `identifier_type` (`FID` | `LEGACY_FCM_TOKEN`), `firebase_installation_id`, and `games.integration_status` / `play_console_status` / `last_verified_at`.
   - Implement Play Integrity / Firebase App Check attestation so zero static HMAC secrets ship in release APKs.
   - Set unintegrated games to `targeting_enabled = false` prior to production cutover until each completes physical QA.
3. **Gate D (Block Grid Zen Physical QA):** Attach a physical Android 13+ test device (`adb devices` currently shows `0`), verify live OAuth token minting & live FID push delivery on the restricted QA installation (with `FCM_DRY_RUN=false` strictly for the approved single-device test).

---

## 18. Final Readiness Assessment

- **Overall Readiness Classification:** **`PARTIALLY VERIFIED`**
- **Rationale:**
  - **Credential & Registry Foundation (`100% VERIFIED`):** Central Firebase project (`ess-multigame-notifications` / `403886749307`), IAM least-privilege roles, all **17/17** Android App IDs, all **17/17** single-client `google-services.json` files + SHA-256 backups, the central **RSA-2048** service account JSON, Carrom Clash preservation, and zero-leak secret hygiene are completely verified.
  - **Why Not Yet `VERIFIED` End-to-End:** Live FCM HTTP v1 network delivery has not yet been tested (`FCM_DRY_RUN=true`), `firebase-admin` is currently `13.10.0` (needs `^14.7.0` for FID `fid`/`fids` targeting), Prisma FID columns + Play Integrity/App Check attestation are pending Gate C, and Unity pilot QA (`Block Grid Zen`) is pending Gate D.

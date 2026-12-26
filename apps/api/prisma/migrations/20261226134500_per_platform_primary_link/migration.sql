-- Zero-data-loss additive migration allowing ONE primary Android app AND ONE primary iOS app per game:
-- 1. Adds platform column (default 'ANDROID') to game_firebase_apps and backfills from firebase_android_apps
-- 2. Replaces single-game partial unique index uq_game_firebase_apps_one_primary with per-platform
--    partial unique index uq_game_firebase_apps_one_primary_per_platform(game_id, platform) WHERE is_primary = true.

ALTER TABLE "game_firebase_apps"
  ADD COLUMN IF NOT EXISTS "platform" "AppPlatform" NOT NULL DEFAULT 'ANDROID';

UPDATE "game_firebase_apps" gfa
SET "platform" = faa."platform"
FROM "firebase_android_apps" faa
WHERE gfa."firebase_android_app_id" = faa."id"
  AND gfa."platform" <> faa."platform";

DROP INDEX IF EXISTS "uq_game_firebase_apps_one_primary";

CREATE UNIQUE INDEX IF NOT EXISTS "uq_game_firebase_apps_one_primary_per_platform"
  ON "game_firebase_apps"("game_id", "platform")
  WHERE ("is_primary" = true);

CREATE INDEX IF NOT EXISTS "game_firebase_apps_game_id_platform_is_primary_idx"
  ON "game_firebase_apps"("game_id", "platform", "is_primary");

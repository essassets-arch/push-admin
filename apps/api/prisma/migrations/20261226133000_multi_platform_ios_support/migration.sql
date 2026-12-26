-- Zero-data-loss additive migration for Multi-Platform (Android + iOS) Firebase Apps:
-- 1. Adds platform (default 'ANDROID') and optional apple_team_id columns to firebase_android_apps
-- 2. Widens uniqueness from (firebase_project_id, package_name) to (firebase_project_id, package_name, platform)
--    so a game with identical Android Package ID and iOS Bundle ID can link BOTH Android and iOS Firebase apps.
-- Zero drops of rows or columns; all existing Android apps and live installations remain 100% untouched.

ALTER TABLE "firebase_android_apps"
  ADD COLUMN IF NOT EXISTS "platform" "AppPlatform" NOT NULL DEFAULT 'ANDROID',
  ADD COLUMN IF NOT EXISTS "apple_team_id" VARCHAR(32);

DROP INDEX IF EXISTS "firebase_android_apps_firebase_project_id_package_name_key";

CREATE UNIQUE INDEX IF NOT EXISTS "firebase_android_apps_firebase_project_id_package_name_plat_key"
  ON "firebase_android_apps"("firebase_project_id", "package_name", "platform");

CREATE INDEX IF NOT EXISTS "firebase_android_apps_platform_active_idx"
  ON "firebase_android_apps"("platform", "active");

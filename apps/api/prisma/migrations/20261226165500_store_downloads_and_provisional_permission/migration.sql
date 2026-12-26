-- Additive zero-data-loss migration:
-- 1) Add PROVISIONAL permission state for iOS provisional push authorization
-- 2) Add StoreDownloadSource enum and normalized game_store_downloads table
--    for Google Play Console & Apple App Store Connect store-reported downloads

ALTER TYPE "PermissionStatus" ADD VALUE IF NOT EXISTS 'PROVISIONAL';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'StoreDownloadSource') THEN
    CREATE TYPE "StoreDownloadSource" AS ENUM (
      'GOOGLE_PLAY_API',
      'APP_STORE_CONNECT_API',
      'MANUAL_IMPORT'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "game_store_downloads" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "game_id" UUID NOT NULL,
  "platform" "AppPlatform" NOT NULL,
  "report_date" DATE NOT NULL,
  "downloads" INTEGER NOT NULL,
  "source" "StoreDownloadSource" NOT NULL DEFAULT 'MANUAL_IMPORT',
  "notes" VARCHAR(255),
  "recorded_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "game_store_downloads_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "game_store_downloads_downloads_nonneg_chk" CHECK ("downloads" >= 0),
  CONSTRAINT "game_store_downloads_game_id_fkey"
    FOREIGN KEY ("game_id") REFERENCES "games"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "game_store_downloads_recorded_by_id_fkey"
    FOREIGN KEY ("recorded_by_id") REFERENCES "admin_users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "game_store_downloads_game_id_platform_report_date_key"
  ON "game_store_downloads"("game_id", "platform", "report_date");

CREATE INDEX IF NOT EXISTS "game_store_downloads_report_date_platform_idx"
  ON "game_store_downloads"("report_date" DESC, "platform");

CREATE INDEX IF NOT EXISTS "game_store_downloads_game_id_report_date_idx"
  ON "game_store_downloads"("game_id", "report_date" DESC);

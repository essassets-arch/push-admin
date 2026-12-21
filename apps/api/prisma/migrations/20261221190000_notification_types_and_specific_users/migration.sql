-- Zero-data-loss additive migration:
-- 1. Adds NotificationType enum (TEXT, IMAGE, IMAGE_URL)
-- 2. Adds SPECIFIC_DEVICES value to CampaignTargetMode enum
-- 3. Adds notification_type, click_url, and target_installation_ids_json columns with safe defaults
-- Zero drops, zero truncates, zero modifications to live device installations or game registrations.

DO $$ BEGIN
  CREATE TYPE "NotificationType" AS ENUM ('TEXT', 'IMAGE', 'IMAGE_URL');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TYPE "CampaignTargetMode" ADD VALUE IF NOT EXISTS 'SPECIFIC_DEVICES';

ALTER TABLE "notification_templates"
  ADD COLUMN IF NOT EXISTS "notification_type" "NotificationType" NOT NULL DEFAULT 'TEXT',
  ADD COLUMN IF NOT EXISTS "click_url" VARCHAR(512);

ALTER TABLE "notification_campaigns"
  ADD COLUMN IF NOT EXISTS "notification_type" "NotificationType" NOT NULL DEFAULT 'TEXT',
  ADD COLUMN IF NOT EXISTS "click_url" VARCHAR(512),
  ADD COLUMN IF NOT EXISTS "target_installation_ids_json" JSONB;

-- Non-destructive backfill for any pre-existing templates/campaigns that already had image_url/deep_link
UPDATE "notification_templates"
SET
  "notification_type" = CASE
    WHEN "image_url" IS NOT NULL AND TRIM("image_url") <> '' AND "deep_link" IS NOT NULL AND TRIM("deep_link") <> '' THEN 'IMAGE_URL'::"NotificationType"
    WHEN "image_url" IS NOT NULL AND TRIM("image_url") <> '' THEN 'IMAGE'::"NotificationType"
    ELSE 'TEXT'::"NotificationType"
  END,
  "click_url" = COALESCE("click_url", "deep_link")
WHERE "image_url" IS NOT NULL OR "deep_link" IS NOT NULL;

UPDATE "notification_campaigns"
SET
  "notification_type" = CASE
    WHEN "image_url" IS NOT NULL AND TRIM("image_url") <> '' AND "deep_link" IS NOT NULL AND TRIM("deep_link") <> '' THEN 'IMAGE_URL'::"NotificationType"
    WHEN "image_url" IS NOT NULL AND TRIM("image_url") <> '' THEN 'IMAGE'::"NotificationType"
    ELSE 'TEXT'::"NotificationType"
  END,
  "click_url" = COALESCE("click_url", "deep_link")
WHERE "image_url" IS NOT NULL OR "deep_link" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "notification_campaigns_notification_type_created_at_idx"
  ON "notification_campaigns"("notification_type", "created_at" DESC);

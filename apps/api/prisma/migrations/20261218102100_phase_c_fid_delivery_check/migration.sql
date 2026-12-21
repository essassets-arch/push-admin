-- Additive CHECK constraint update allowing DeliveryChannel 'FID' alongside 'TOKEN'
-- for direct installation deliveries while preserving strict 'ess_game_%' topic namespace checks.
ALTER TABLE "notification_deliveries"
  DROP CONSTRAINT IF EXISTS "chk_deliveries_channel_target",
  ADD CONSTRAINT "chk_deliveries_channel_target" CHECK (
    ("delivery_channel" IN ('TOKEN', 'FID') AND "topic_name" IS NULL)
    OR ("delivery_channel" = 'TOPIC' AND "topic_name" IS NOT NULL AND "topic_name" LIKE 'ess_game_%')
  );

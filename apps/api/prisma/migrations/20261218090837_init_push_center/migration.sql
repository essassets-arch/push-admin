-- CreateEnum
CREATE TYPE "AdminRoleCode" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'CAMPAIGN_MANAGER', 'VIEWER');

-- CreateEnum
CREATE TYPE "AdminStatus" AS ENUM ('ACTIVE', 'DISABLED', 'LOCKED');

-- CreateEnum
CREATE TYPE "AppPlatform" AS ENUM ('ANDROID', 'IOS');

-- CreateEnum
CREATE TYPE "GameStatus" AS ENUM ('ACTIVE', 'PAUSED', 'DRAFT', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SdkKeyStatus" AS ENUM ('ACTIVE', 'ROTATING', 'REVOKED');

-- CreateEnum
CREATE TYPE "TokenStatus" AS ENUM ('VALID', 'STALE', 'INVALID', 'UNREGISTERED');

-- CreateEnum
CREATE TYPE "PermissionStatus" AS ENUM ('GRANTED', 'DENIED', 'NOT_DETERMINED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "InstallationStatus" AS ENUM ('ACTIVE', 'DISABLED', 'REVOKED');

-- CreateEnum
CREATE TYPE "CampaignPriority" AS ENUM ('NORMAL', 'HIGH');

-- CreateEnum
CREATE TYPE "CampaignTargetMode" AS ENUM ('ALL_GAMES', 'SINGLE_GAME', 'SELECTED_GAMES', 'TOPIC', 'SEGMENT');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'QUEUED', 'PROCESSING', 'COMPLETED', 'PARTIALLY_FAILED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ScheduleStatus" AS ENUM ('SCHEDULED', 'ENQUEUED', 'EXECUTED', 'CANCELLED', 'FAILED');

-- CreateEnum
CREATE TYPE "DeliveryChannel" AS ENUM ('TOKEN', 'TOPIC');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('QUEUED', 'SUBMITTED', 'FCM_ACCEPTED', 'FAILED_TRANSIENT', 'FAILED_PERMANENT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NotificationEventType" AS ENUM ('notification_received', 'notification_displayed', 'notification_opened', 'notification_action_clicked');

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "code" "AdminRoleCode" NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "module" VARCHAR(48) NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(180) NOT NULL,
    "full_name" VARCHAR(100) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role_id" UUID NOT NULL,
    "status" "AdminStatus" NOT NULL DEFAULT 'ACTIVE',
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "last_login_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_refresh_tokens" (
    "id" UUID NOT NULL,
    "admin_user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "ip_hash" VARCHAR(64),
    "user_agent_hash" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "firebase_projects" (
    "id" UUID NOT NULL,
    "project_id" VARCHAR(128) NOT NULL,
    "project_number" VARCHAR(64) NOT NULL,
    "display_name" VARCHAR(128) NOT NULL,
    "fcm_sender_id" VARCHAR(64) NOT NULL,
    "service_account_email" VARCHAR(255) NOT NULL,
    "credential_vault_ref" VARCHAR(255) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "firebase_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "games" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "package_id" VARCHAR(180) NOT NULL,
    "platform" "AppPlatform" NOT NULL DEFAULT 'ANDROID',
    "current_version" VARCHAR(32) NOT NULL DEFAULT '1.0.0',
    "targeting_enabled" BOOLEAN NOT NULL DEFAULT true,
    "status" "GameStatus" NOT NULL DEFAULT 'ACTIVE',
    "default_channel_id" VARCHAR(80) NOT NULL DEFAULT 'ess_general_alerts',
    "deep_link_scheme" VARCHAR(48),
    "last_activity_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "games_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "firebase_android_apps" (
    "id" UUID NOT NULL,
    "firebase_project_id" UUID NOT NULL,
    "firebase_app_id" VARCHAR(128) NOT NULL,
    "package_name" VARCHAR(180) NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "firebase_android_apps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_firebase_apps" (
    "id" UUID NOT NULL,
    "game_id" UUID NOT NULL,
    "firebase_android_app_id" UUID NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT true,
    "verified_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_firebase_apps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_sdk_keys" (
    "id" UUID NOT NULL,
    "game_id" UUID NOT NULL,
    "key_id" VARCHAR(64) NOT NULL,
    "secret_ciphertext" VARCHAR(512) NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "status" "SdkKeyStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(6),
    "last_used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "game_sdk_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_installations" (
    "id" UUID NOT NULL,
    "game_id" UUID NOT NULL,
    "firebase_android_app_id" UUID NOT NULL,
    "installation_uuid" VARCHAR(64) NOT NULL,
    "platform" "AppPlatform" NOT NULL DEFAULT 'ANDROID',
    "app_version" VARCHAR(32) NOT NULL,
    "os_version" VARCHAR(32),
    "device_model" VARCHAR(96),
    "locale" VARCHAR(16) NOT NULL DEFAULT 'en',
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    "country_code" CHAR(2),
    "fcm_token" VARCHAR(512) NOT NULL,
    "fcm_token_hash" VARCHAR(64) NOT NULL,
    "fcm_token_masked" VARCHAR(32) NOT NULL,
    "token_status" "TokenStatus" NOT NULL DEFAULT 'VALID',
    "permission_status" "PermissionStatus" NOT NULL DEFAULT 'UNKNOWN',
    "status" "InstallationStatus" NOT NULL DEFAULT 'ACTIVE',
    "last_token_updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_heartbeat_at" TIMESTAMPTZ(6),
    "last_activity_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "device_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "game_topic_subscriptions" (
    "id" UUID NOT NULL,
    "game_id" UUID NOT NULL,
    "installation_id" UUID NOT NULL,
    "topic_name" VARCHAR(128) NOT NULL,
    "subscribed" BOOLEAN NOT NULL DEFAULT true,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "game_topic_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_templates" (
    "id" UUID NOT NULL,
    "game_id" UUID,
    "name" VARCHAR(120) NOT NULL,
    "language" VARCHAR(12) NOT NULL DEFAULT 'en',
    "title" VARCHAR(120) NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "image_url" VARCHAR(512),
    "deep_link" VARCHAR(512),
    "custom_payload_json" JSONB NOT NULL DEFAULT '{}',
    "variables_schema_json" JSONB NOT NULL DEFAULT '[]',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_campaigns" (
    "id" UUID NOT NULL,
    "name" VARCHAR(140) NOT NULL,
    "template_id" UUID,
    "title" VARCHAR(120) NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "image_url" VARCHAR(512),
    "icon_config_json" JSONB,
    "category" VARCHAR(48) NOT NULL DEFAULT 'general',
    "deep_link" VARCHAR(512),
    "custom_data_json" JSONB NOT NULL DEFAULT '{}',
    "language" VARCHAR(12) NOT NULL DEFAULT 'en',
    "priority" "CampaignPriority" NOT NULL DEFAULT 'HIGH',
    "target_mode" "CampaignTargetMode" NOT NULL,
    "segment_filter_json" JSONB,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "idempotency_key" VARCHAR(128) NOT NULL,
    "estimated_target_count" INTEGER NOT NULL DEFAULT 0,
    "submitted_count" INTEGER NOT NULL DEFAULT 0,
    "fcm_accepted_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "notification_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_targets" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "game_id" UUID NOT NULL,
    "topic_name" VARCHAR(128),
    "segment_filter_json" JSONB,
    "estimated_installations" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_notifications" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "scheduled_for_utc" TIMESTAMPTZ(6) NOT NULL,
    "display_timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    "bullmq_job_id" VARCHAR(128),
    "status" "ScheduleStatus" NOT NULL DEFAULT 'SCHEDULED',
    "executed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "scheduled_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "delivery_key" VARCHAR(180) NOT NULL,
    "campaign_id" UUID NOT NULL,
    "game_id" UUID NOT NULL,
    "installation_id" UUID,
    "delivery_channel" "DeliveryChannel" NOT NULL DEFAULT 'TOKEN',
    "topic_name" VARCHAR(128),
    "fcm_message_id" VARCHAR(255),
    "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "error_code" VARCHAR(128),
    "error_message" VARCHAR(500),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "retry_of_delivery_id" UUID,
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_events" (
    "id" UUID NOT NULL,
    "dedupe_key" VARCHAR(180) NOT NULL,
    "campaign_id" UUID NOT NULL,
    "game_id" UUID NOT NULL,
    "installation_id" UUID NOT NULL,
    "event_type" "NotificationEventType" NOT NULL,
    "payload_version" VARCHAR(16) NOT NULL DEFAULT '1',
    "occurred_at_utc" TIMESTAMPTZ(6) NOT NULL,
    "received_at_utc" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL,
    "actor_admin_id" UUID,
    "actor_email" VARCHAR(180) NOT NULL,
    "actor_role" VARCHAR(32) NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "resource_type" VARCHAR(48) NOT NULL,
    "resource_id" VARCHAR(128) NOT NULL,
    "before_json" JSONB,
    "after_json" JSONB,
    "ip_hash" VARCHAR(64),
    "user_agent" VARCHAR(255),
    "request_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "permissions_module_idx" ON "permissions"("module");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE INDEX "admin_users_role_id_status_idx" ON "admin_users"("role_id", "status");

-- CreateIndex
CREATE INDEX "admin_users_deleted_at_idx" ON "admin_users"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "admin_refresh_tokens_token_hash_key" ON "admin_refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "admin_refresh_tokens_admin_user_id_revoked_at_idx" ON "admin_refresh_tokens"("admin_user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "admin_refresh_tokens_family_id_idx" ON "admin_refresh_tokens"("family_id");

-- CreateIndex
CREATE INDEX "admin_refresh_tokens_expires_at_idx" ON "admin_refresh_tokens"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "firebase_projects_project_id_key" ON "firebase_projects"("project_id");

-- CreateIndex
CREATE INDEX "firebase_projects_active_is_default_idx" ON "firebase_projects"("active", "is_default");

-- CreateIndex
CREATE UNIQUE INDEX "games_slug_key" ON "games"("slug");

-- CreateIndex
CREATE INDEX "games_status_targeting_enabled_deleted_at_idx" ON "games"("status", "targeting_enabled", "deleted_at");

-- CreateIndex
CREATE INDEX "games_created_at_idx" ON "games"("created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "games_package_id_platform_key" ON "games"("package_id", "platform");

-- CreateIndex
CREATE UNIQUE INDEX "firebase_android_apps_firebase_app_id_key" ON "firebase_android_apps"("firebase_app_id");

-- CreateIndex
CREATE INDEX "firebase_android_apps_firebase_project_id_idx" ON "firebase_android_apps"("firebase_project_id");

-- CreateIndex
CREATE UNIQUE INDEX "firebase_android_apps_firebase_project_id_package_name_key" ON "firebase_android_apps"("firebase_project_id", "package_name");

-- CreateIndex
CREATE INDEX "game_firebase_apps_firebase_android_app_id_idx" ON "game_firebase_apps"("firebase_android_app_id");

-- CreateIndex
CREATE UNIQUE INDEX "game_firebase_apps_game_id_firebase_android_app_id_key" ON "game_firebase_apps"("game_id", "firebase_android_app_id");

-- CreateIndex
CREATE UNIQUE INDEX "game_sdk_keys_key_id_key" ON "game_sdk_keys"("key_id");

-- CreateIndex
CREATE INDEX "game_sdk_keys_game_id_status_idx" ON "game_sdk_keys"("game_id", "status");

-- CreateIndex
CREATE INDEX "device_installations_game_id_status_token_status_deleted_at_idx" ON "device_installations"("game_id", "status", "token_status", "deleted_at");

-- CreateIndex
CREATE INDEX "device_installations_game_id_fcm_token_hash_idx" ON "device_installations"("game_id", "fcm_token_hash");

-- CreateIndex
CREATE INDEX "device_installations_game_id_app_version_idx" ON "device_installations"("game_id", "app_version");

-- CreateIndex
CREATE INDEX "device_installations_token_status_last_activity_at_idx" ON "device_installations"("token_status", "last_activity_at" DESC);

-- CreateIndex
CREATE INDEX "device_installations_last_activity_at_idx" ON "device_installations"("last_activity_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "device_installations_game_id_installation_uuid_key" ON "device_installations"("game_id", "installation_uuid");

-- CreateIndex
CREATE INDEX "game_topic_subscriptions_game_id_topic_name_subscribed_idx" ON "game_topic_subscriptions"("game_id", "topic_name", "subscribed");

-- CreateIndex
CREATE UNIQUE INDEX "game_topic_subscriptions_installation_id_topic_name_key" ON "game_topic_subscriptions"("installation_id", "topic_name");

-- CreateIndex
CREATE INDEX "notification_templates_game_id_language_deleted_at_idx" ON "notification_templates"("game_id", "language", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_campaigns_idempotency_key_key" ON "notification_campaigns"("idempotency_key");

-- CreateIndex
CREATE INDEX "notification_campaigns_status_created_at_idx" ON "notification_campaigns"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notification_campaigns_created_by_id_created_at_idx" ON "notification_campaigns"("created_by_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notification_campaigns_submitted_at_idx" ON "notification_campaigns"("submitted_at" DESC);

-- CreateIndex
CREATE INDEX "notification_targets_campaign_id_idx" ON "notification_targets"("campaign_id");

-- CreateIndex
CREATE INDEX "notification_targets_game_id_campaign_id_idx" ON "notification_targets"("game_id", "campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "scheduled_notifications_campaign_id_key" ON "scheduled_notifications"("campaign_id");

-- CreateIndex
CREATE INDEX "scheduled_notifications_status_scheduled_for_utc_idx" ON "scheduled_notifications"("status", "scheduled_for_utc");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_delivery_key_key" ON "notification_deliveries"("delivery_key");

-- CreateIndex
CREATE INDEX "notification_deliveries_campaign_id_status_idx" ON "notification_deliveries"("campaign_id", "status");

-- CreateIndex
CREATE INDEX "notification_deliveries_campaign_id_game_id_status_idx" ON "notification_deliveries"("campaign_id", "game_id", "status");

-- CreateIndex
CREATE INDEX "notification_deliveries_installation_id_sent_at_idx" ON "notification_deliveries"("installation_id", "sent_at" DESC);

-- CreateIndex
CREATE INDEX "notification_deliveries_created_at_idx" ON "notification_deliveries"("created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notification_events_dedupe_key_key" ON "notification_events"("dedupe_key");

-- CreateIndex
CREATE INDEX "notification_events_campaign_id_event_type_idx" ON "notification_events"("campaign_id", "event_type");

-- CreateIndex
CREATE INDEX "notification_events_game_id_event_type_occurred_at_utc_idx" ON "notification_events"("game_id", "event_type", "occurred_at_utc" DESC);

-- CreateIndex
CREATE INDEX "notification_events_installation_id_occurred_at_utc_idx" ON "notification_events"("installation_id", "occurred_at_utc" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_resource_type_resource_id_created_at_idx" ON "admin_audit_logs"("resource_type", "resource_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_actor_admin_id_created_at_idx" ON "admin_audit_logs"("actor_admin_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "admin_audit_logs_created_at_idx" ON "admin_audit_logs"("created_at" DESC);

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_refresh_tokens" ADD CONSTRAINT "admin_refresh_tokens_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "firebase_android_apps" ADD CONSTRAINT "firebase_android_apps_firebase_project_id_fkey" FOREIGN KEY ("firebase_project_id") REFERENCES "firebase_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_firebase_apps" ADD CONSTRAINT "game_firebase_apps_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_firebase_apps" ADD CONSTRAINT "game_firebase_apps_firebase_android_app_id_fkey" FOREIGN KEY ("firebase_android_app_id") REFERENCES "firebase_android_apps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_sdk_keys" ADD CONSTRAINT "game_sdk_keys_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_installations" ADD CONSTRAINT "device_installations_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_installations" ADD CONSTRAINT "device_installations_firebase_android_app_id_fkey" FOREIGN KEY ("firebase_android_app_id") REFERENCES "firebase_android_apps"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_topic_subscriptions" ADD CONSTRAINT "game_topic_subscriptions_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "game_topic_subscriptions" ADD CONSTRAINT "game_topic_subscriptions_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "device_installations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_templates" ADD CONSTRAINT "notification_templates_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_templates" ADD CONSTRAINT "notification_templates_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_campaigns" ADD CONSTRAINT "notification_campaigns_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "notification_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_campaigns" ADD CONSTRAINT "notification_campaigns_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_targets" ADD CONSTRAINT "notification_targets_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "notification_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_targets" ADD CONSTRAINT "notification_targets_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_notifications" ADD CONSTRAINT "scheduled_notifications_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "notification_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "notification_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "device_installations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "notification_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "games"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_installation_id_fkey" FOREIGN KEY ("installation_id") REFERENCES "device_installations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_actor_admin_id_fkey" FOREIGN KEY ("actor_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ============================================================================
-- ESS Database Integrity Hardening: CHECK Constraints & Partial Indexes
-- ============================================================================

ALTER TABLE "admin_users"
  ADD CONSTRAINT "chk_admin_users_failed_login_nonneg" CHECK ("failed_login_count" >= 0);

ALTER TABLE "game_sdk_keys"
  ADD CONSTRAINT "chk_game_sdk_keys_key_version_pos" CHECK ("key_version" >= 1);

ALTER TABLE "game_topic_subscriptions"
  ADD CONSTRAINT "chk_game_topic_subscriptions_namespace" CHECK ("topic_name" LIKE 'ess_game_%');

ALTER TABLE "notification_campaigns"
  ADD CONSTRAINT "chk_campaigns_counts_nonneg" CHECK (
    "estimated_target_count" >= 0
    AND "submitted_count" >= 0
    AND "fcm_accepted_count" >= 0
    AND "failed_count" >= 0
  );

ALTER TABLE "notification_targets"
  ADD CONSTRAINT "chk_targets_estimated_nonneg" CHECK ("estimated_installations" >= 0),
  ADD CONSTRAINT "chk_targets_topic_namespace" CHECK ("topic_name" IS NULL OR "topic_name" LIKE 'ess_game_%');

ALTER TABLE "notification_deliveries"
  ADD CONSTRAINT "chk_deliveries_attempt_nonneg" CHECK ("attempt_count" >= 0),
  ADD CONSTRAINT "chk_deliveries_channel_target" CHECK (
    ("delivery_channel" = 'TOKEN' AND "topic_name" IS NULL)
    OR ("delivery_channel" = 'TOPIC' AND "topic_name" IS NOT NULL AND "topic_name" LIKE 'ess_game_%')
  );

-- Enforce strictly ONE primary Firebase Android app registration per game
CREATE UNIQUE INDEX "uq_game_firebase_apps_one_primary"
  ON "game_firebase_apps" ("game_id")
  WHERE "is_primary" = true;

-- Enforce strictly ONE default active Firebase project
CREATE UNIQUE INDEX "uq_firebase_projects_one_default"
  ON "firebase_projects" ("is_default")
  WHERE "is_default" = true AND "active" = true;

-- Partial index for high-speed cursor-paginated targeting of eligible active installations
CREATE INDEX "idx_device_installations_eligible_target"
  ON "device_installations" ("game_id", "firebase_android_app_id", "id")
  WHERE "deleted_at" IS NULL AND "status" = 'ACTIVE' AND "token_status" = 'VALID';

-- Partial index for the 60-second PostgreSQL schedule reconciler
CREATE INDEX "idx_scheduled_notifications_pending_due"
  ON "scheduled_notifications" ("scheduled_for_utc")
  WHERE "status" = 'SCHEDULED';

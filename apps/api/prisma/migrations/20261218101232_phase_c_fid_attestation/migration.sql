-- CreateEnum
CREATE TYPE "RegistrationIdentifierType" AS ENUM ('FID', 'FCM_TOKEN');

-- CreateEnum
CREATE TYPE "AttestationStatus" AS ENUM ('UNVERIFIED', 'DEV_BYPASS', 'APP_CHECK_VERIFIED', 'PLAY_INTEGRITY_VERIFIED', 'HMAC_VERIFIED', 'FAILED');

-- AlterEnum
ALTER TYPE "DeliveryChannel" ADD VALUE 'FID';

-- AlterTable
ALTER TABLE "device_installations" ADD COLUMN     "attestation_status" "AttestationStatus" NOT NULL DEFAULT 'UNVERIFIED',
ADD COLUMN     "attestation_verified_at" TIMESTAMPTZ(6),
ADD COLUMN     "disabled_at" TIMESTAMPTZ(6),
ADD COLUMN     "fcm_token_ciphertext" VARCHAR(1024),
ADD COLUMN     "firebase_installation_id_ciphertext" VARCHAR(512),
ADD COLUMN     "firebase_installation_id_hash" VARCHAR(64),
ADD COLUMN     "identifier_type" "RegistrationIdentifierType" NOT NULL DEFAULT 'FCM_TOKEN',
ADD COLUMN     "installation_credential_expires_at" TIMESTAMPTZ(6),
ADD COLUMN     "installation_credential_hash" VARCHAR(64),
ADD COLUMN     "revoked_at" TIMESTAMPTZ(6),
ADD COLUMN     "sdk_version" VARCHAR(32) NOT NULL DEFAULT '1.0.0';

-- CreateIndex
CREATE INDEX "device_installations_game_id_identifier_type_status_token_s_idx" ON "device_installations"("game_id", "identifier_type", "status", "token_status", "deleted_at");

-- CreateIndex
CREATE INDEX "device_installations_game_id_firebase_installation_id_hash_idx" ON "device_installations"("game_id", "firebase_installation_id_hash");

-- CreateIndex
CREATE INDEX "device_installations_attestation_status_idx" ON "device_installations"("attestation_status");

-- CreateIndex
CREATE INDEX "device_installations_installation_credential_hash_idx" ON "device_installations"("installation_credential_hash");

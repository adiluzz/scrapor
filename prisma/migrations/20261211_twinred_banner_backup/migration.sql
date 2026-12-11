-- TwinRed display backups (zone IDs from twinrdengine.com tags).
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "twinRedZoneBanner" TEXT;
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "twinRedZoneMid" TEXT;
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "twinRedZoneInvideo" TEXT;
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "adsTwinRedEnabled" BOOLEAN NOT NULL DEFAULT false;

-- Kadam site ownership verification meta content.
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "kadamSiteVerification" TEXT;

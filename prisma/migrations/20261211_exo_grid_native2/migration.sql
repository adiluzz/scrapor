-- Second Exo in-grid zone for Juicy tile fallback (distinct claim from exoZoneGridNative).
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "exoZoneGridNative2" TEXT;

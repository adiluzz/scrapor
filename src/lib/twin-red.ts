/** TwinRed publisher tag host (same engine as VAST `adraw` tags). */
export const TWIN_RED_TAG_ORIGIN = "https://ad.twinrdengine.com";

/**
 * Extract a TwinRed zone id from a bare id or a full tag/VAST URL.
 * Accepts values like `01M6KD…` or `https://ad.twinrdengine.com/tag?zone=01M6KD…`.
 */
export function twinRedZoneId(raw?: string | null): string | null {
  const s = (raw || "").trim();
  if (!s) return null;
  try {
    if (/^https?:\/\//i.test(s)) {
      const u = new URL(s);
      const zone = u.searchParams.get("zone") || u.searchParams.get("idz");
      if (zone?.trim()) return zone.trim();
    }
  } catch {
    /* fall through */
  }
  // TwinRed zone ids are opaque alphanumerics (often ULID-like).
  if (/^[A-Za-z0-9_-]{8,64}$/.test(s)) return s;
  return null;
}

/** Full-document tag URL suitable for an iframe `src`. */
export function twinRedTagSrc(zoneId: string): string {
  const u = new URL("/tag", TWIN_RED_TAG_ORIGIN);
  u.searchParams.set("zone", zoneId);
  return u.toString();
}

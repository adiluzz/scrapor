/** TwinRed publisher script CDN (banner / display tags). */
export const TWIN_RED_ADLIB_SRC = "https://s.ad.twinrdengine.com/adlib.js";

/**
 * Extract a TwinRed zone id from:
 * - bare id (`01N9HZ…`)
 * - VAST/tag URL (`?zone=…`)
 * - pasted `<ins data-tr-zone="…">` HTML
 */
export function twinRedZoneId(raw?: string | null): string | null {
  const s = (raw || "").trim();
  if (!s) return null;

  const fromAttr = s.match(/data-tr-zone\s*=\s*["']([^"']+)["']/i);
  if (fromAttr?.[1]?.trim()) return fromAttr[1].trim();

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

/** Isolated document that loads TwinRed's official banner script tag. */
export function twinRedSlotSrcDoc(zoneId: string, width: number, height: number): string {
  const id = twinRedZoneId(zoneId);
  const w = Math.max(1, Math.round(Number(width) || 0));
  const h = Math.max(1, Math.round(Number(height) || 0));
  if (!id) return "<!DOCTYPE html><html><body></body></html>";
  const safe = id.replace(/[^A-Za-z0-9_-]/g, "");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent}ins{display:block;width:${w}px;height:${h}px;max-width:100%}</style></head><body><ins data-tr-zone="${safe}"></ins><script src="${TWIN_RED_ADLIB_SRC}" async><\/script></body></html>`;
}

type Gtag = (
  command: "event",
  name: string,
  params?: Record<string, string | number>
) => void;

const MAX_PARAM = 100;

/**
 * GA4 event. `gtag` exists from the consent snippet; the hit is stored only
 * after analytics consent. Never throws into the UI.
 */
export function trackGaEvent(
  name: string,
  params: Record<string, string | number | null | undefined> = {}
) {
  try {
    if (typeof window === "undefined") return;
    const gtag = (window as Window & { gtag?: Gtag }).gtag;
    if (typeof gtag !== "function") return;
    const clean: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === "") continue;
      if (typeof value === "number") {
        if (!Number.isFinite(value)) continue;
        clean[key] = value;
        continue;
      }
      const text = String(value).slice(0, MAX_PARAM);
      if (text) clean[key] = text;
    }
    gtag("event", name, clean);
  } catch {
    /* analytics must not break playback or navigation */
  }
}

/** @deprecated Prefer `trackGaEvent`. Kept so existing ad call sites stay unchanged. */
export function trackAdEvent(
  name: string,
  params: Record<string, string | number | null | undefined> = {}
) {
  trackGaEvent(name, params);
}

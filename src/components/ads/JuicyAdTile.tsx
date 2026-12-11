"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import InGridAdShell from "@/components/ads/InGridAdShell";
import JuicyFrame from "@/components/ads/JuicyFrame";
import { EXO_ZONE_TYPE, exoInsClassFor, serveExoAds } from "@/lib/exo-click";
import { watchAdFill } from "@/lib/ad-fill";
import { trackAdEvent } from "@/lib/ad-events";
import { adZoneKey, claimZone, releaseZone } from "@/lib/ad-zone-claim";
import { juicyFillRoot } from "@/lib/juicy-ads";

/**
 * In-grid Juicy ad with optional Exo native tile fallback on no-fill.
 * Shell stays collapsed until a creative fills; reveal does not remount the creative.
 */
export default function JuicyAdTile({
  zoneId,
  enabled = true,
  width = 300,
  height = 250,
  exoFallbackZoneId,
  exoInsClass,
  exoZoneType = EXO_ZONE_TYPE.MULTI_FORMAT,
  placement = "grid_tile",
}: {
  zoneId?: string | null;
  enabled?: boolean;
  width?: number;
  height?: number;
  exoFallbackZoneId?: string | null;
  exoInsClass?: string | null;
  exoZoneType?: number;
  placement?: string;
}) {
  const mediaRef = useRef<HTMLDivElement>(null);
  const juicyRef = useRef<HTMLIFrameElement>(null);
  const exoRef = useRef<HTMLModElement>(null);
  const [mode, setMode] = useState<"juicy" | "exo" | "hidden">("juicy");
  const [revealed, setRevealed] = useState(false);
  const [scale, setScale] = useState(1);

  const hasExoFallback = Boolean(exoFallbackZoneId);
  const resolvedClass = exoInsClassFor(exoZoneType, exoInsClass);

  useEffect(() => {
    if (!enabled || !zoneId || mode !== "juicy") return;
    const key = adZoneKey("juicy", zoneId);
    if (!claimZone(key)) {
      setRevealed(false);
      setMode(hasExoFallback ? "exo" : "hidden");
      if (!hasExoFallback) trackAdEvent("slot_empty", { placement });
      return;
    }
    let cancelled = false;
    void watchAdFill(() => juicyFillRoot(juicyRef.current), { timeoutMs: 8000, minHeight: 40 }).then((empty) => {
      if (cancelled) return;
      if (empty) {
        setRevealed(false);
        setMode(hasExoFallback ? "exo" : "hidden");
        if (!hasExoFallback) trackAdEvent("slot_empty", { placement });
      } else {
        setRevealed(true);
        trackAdEvent("slot_filled", { placement, network: "juicy", zone_id: zoneId });
      }
    });
    return () => {
      cancelled = true;
      releaseZone(key);
    };
  }, [enabled, zoneId, hasExoFallback, mode, placement]);

  useEffect(() => {
    if (mode !== "exo" || !exoFallbackZoneId) return;
    const key = adZoneKey("exo", exoFallbackZoneId);
    if (!claimZone(key)) {
      setRevealed(false);
      setMode("hidden");
      trackAdEvent("slot_empty", { placement });
      return;
    }
    serveExoAds();
    let cancelled = false;
    void watchAdFill(exoRef.current, { timeoutMs: 8000, minHeight: 40 }).then((empty) => {
      if (cancelled) return;
      if (empty) {
        setRevealed(false);
        setMode("hidden");
        trackAdEvent("slot_empty", { placement });
      } else {
        setRevealed(true);
        trackAdEvent("slot_filled", { placement, network: "exo", zone_id: exoFallbackZoneId });
      }
    });
    return () => {
      cancelled = true;
      releaseZone(key);
    };
  }, [mode, exoFallbackZoneId, placement]);

  useLayoutEffect(() => {
    const el = mediaRef.current;
    if (!el || mode === "hidden" || !revealed) return;

    const update = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      if (w <= 0 || h <= 0) return;
      const next = Math.max(w / width, h / height);
      setScale((prev) => (Math.abs(prev - next) < 0.01 ? prev : next));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const t1 = window.setTimeout(update, 400);
    const t2 = window.setTimeout(update, 1500);
    return () => {
      ro.disconnect();
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [mode, revealed, width, height]);

  if (!enabled || (!zoneId && !hasExoFallback)) return null;
  if (mode === "hidden") return null;

  return (
    <div
      className={
        revealed
          ? "relative h-full w-full min-w-[250px]"
          : "pointer-events-none relative h-0 w-full overflow-visible"
      }
      aria-hidden={!revealed}
    >
      <div
        className={
          revealed ? "h-full w-full" : "absolute left-0 top-0 w-full min-w-[250px] opacity-0"
        }
      >
        <InGridAdShell>
          <div ref={mediaRef} className="absolute inset-0 overflow-hidden">
            <div
              className="ad-slot-tile-scale"
              style={{
                width,
                height,
                transform: `translate(-50%, -50%) scale(${scale})`,
              }}
            >
              {mode === "juicy" && zoneId && (
                <JuicyFrame frameRef={juicyRef} zoneId={zoneId} width={width} height={height} />
              )}
              {mode === "exo" && exoFallbackZoneId && (
                <ins
                  ref={exoRef}
                  className={resolvedClass}
                  data-zoneid={exoFallbackZoneId}
                  style={{ display: "block", width, height }}
                />
              )}
            </div>
          </div>
        </InGridAdShell>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import HouseAdPlaceholder, { type AdBrand } from "@/components/ads/HouseAdPlaceholder";
import InGridAdShell from "@/components/ads/InGridAdShell";
import JuicyFrame from "@/components/ads/JuicyFrame";
import { EXO_ZONE_TYPE, exoInsClassFor, serveExoAds } from "@/lib/exo-click";
import { watchAdFill } from "@/lib/ad-fill";
import { trackAdEvent } from "@/lib/ad-events";
import { adZoneKey, claimZone, releaseZone } from "@/lib/ad-zone-claim";
import { juicyFillRoot } from "@/lib/juicy-ads";

/**
 * In-grid Exo ad with optional Juicy tile fallback on no-fill.
 * Card stays sized while probing (Exo viewability). House placeholder shows
 * until a network fills; empty waterfall keeps the house unit.
 */
export default function AdTile({
  zoneId,
  insClass,
  /** Exo zone type digit embedded in the `<ins>` class. Grid multi-format must be 38. */
  exoZoneType = EXO_ZONE_TYPE.MULTI_FORMAT,
  width = 300,
  height = 250,
  juicyFallbackZoneId,
  juicyEnabled = true,
  placement = "grid_tile",
  brand,
}: {
  zoneId?: string | null;
  insClass?: string | null;
  exoZoneType?: number;
  width?: number;
  height?: number;
  juicyFallbackZoneId?: string | null;
  juicyEnabled?: boolean;
  placement?: string;
  brand?: AdBrand | null;
}) {
  const resolvedClass = exoInsClassFor(exoZoneType, insClass);
  const mediaRef = useRef<HTMLDivElement>(null);
  const exoRef = useRef<HTMLModElement>(null);
  const juicyRef = useRef<HTMLIFrameElement>(null);
  const [mode, setMode] = useState<"exo" | "juicy" | "house">("exo");
  const [filled, setFilled] = useState(false);
  const [scale, setScale] = useState(1);

  const hasJuicyFallback = Boolean(juicyEnabled && juicyFallbackZoneId);
  const hasNetwork = Boolean(zoneId) || hasJuicyFallback;

  useEffect(() => {
    if (!zoneId || mode !== "exo") return;
    const key = adZoneKey("exo", zoneId);
    if (!claimZone(key)) {
      setFilled(false);
      setMode(hasJuicyFallback ? "juicy" : "house");
      if (!hasJuicyFallback) trackAdEvent("slot_empty", { placement });
      return;
    }
    serveExoAds();
    let cancelled = false;
    void watchAdFill(exoRef.current, { timeoutMs: 8000, minHeight: 40 }).then((empty) => {
      if (cancelled) return;
      if (empty) {
        setFilled(false);
        setMode(hasJuicyFallback ? "juicy" : "house");
        if (!hasJuicyFallback) trackAdEvent("slot_empty", { placement });
      } else {
        setFilled(true);
        trackAdEvent("slot_filled", { placement, network: "exo", zone_id: zoneId });
      }
    });
    return () => {
      cancelled = true;
      releaseZone(key);
    };
  }, [zoneId, hasJuicyFallback, mode, placement]);

  useEffect(() => {
    if (mode !== "juicy" || !juicyFallbackZoneId) return;
    const key = adZoneKey("juicy", juicyFallbackZoneId);
    if (!claimZone(key)) {
      setFilled(false);
      setMode("house");
      trackAdEvent("slot_empty", { placement });
      return;
    }
    let cancelled = false;
    void watchAdFill(() => juicyFillRoot(juicyRef.current), { timeoutMs: 8000, minHeight: 40 }).then((empty) => {
      if (cancelled) return;
      if (empty) {
        setFilled(false);
        setMode("house");
        trackAdEvent("slot_empty", { placement });
      } else {
        setFilled(true);
        trackAdEvent("slot_filled", { placement, network: "juicy", zone_id: juicyFallbackZoneId });
      }
    });
    return () => {
      cancelled = true;
      releaseZone(key);
    };
  }, [mode, juicyFallbackZoneId, placement]);

  useLayoutEffect(() => {
    const el = mediaRef.current;
    if (!el || mode === "house") return;

    const update = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      if (w <= 0 || h <= 0) return;
      // Cover the card so 300×250 (or smaller) creatives fill the tile.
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
  }, [mode, filled, width, height]);

  if (!hasNetwork && !brand) return null;

  const probing = mode === "exo" || mode === "juicy";
  const showNetwork = probing; // keep network DOM mounted while probing / filled
  const showCreative = filled && probing;

  return (
    <InGridAdShell>
      <div ref={mediaRef} className="absolute inset-0 overflow-hidden">
        {!showCreative && (
          <div className="absolute inset-0 z-0">
            <HouseAdPlaceholder brand={brand} variant="tile" />
          </div>
        )}
        {showNetwork && (
          <div
            className={
              showCreative
                ? "absolute inset-0 z-10"
                : "pointer-events-none absolute inset-0 z-10 opacity-0"
            }
            aria-hidden={!showCreative}
          >
            <div
              className="ad-slot-tile-scale"
              style={{
                width,
                height,
                transform: `translate(-50%, -50%) scale(${scale})`,
              }}
            >
              {mode === "exo" && zoneId && (
                <ins
                  ref={exoRef}
                  className={resolvedClass}
                  data-zoneid={zoneId}
                  style={{ display: "block", width, height }}
                />
              )}
              {mode === "juicy" && juicyFallbackZoneId && (
                <JuicyFrame
                  frameRef={juicyRef}
                  zoneId={juicyFallbackZoneId}
                  width={width}
                  height={height}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </InGridAdShell>
  );
}

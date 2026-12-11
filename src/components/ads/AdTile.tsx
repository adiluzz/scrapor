"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import HouseAdPlaceholder, { type AdBrand } from "@/components/ads/HouseAdPlaceholder";
import InGridAdShell from "@/components/ads/InGridAdShell";
import JuicyFrame from "@/components/ads/JuicyFrame";
import KadamFrame from "@/components/ads/KadamFrame";
import { EXO_ZONE_TYPE, exoInsClassFor, serveExoAds } from "@/lib/exo-click";
import { watchAdFill } from "@/lib/ad-fill";
import { trackAdEvent } from "@/lib/ad-events";
import { adZoneKey, claimZone, releaseZone } from "@/lib/ad-zone-claim";
import { kadamBlockId, kadamDomainHost } from "@/lib/kadam";
import { juicyFillRoot } from "@/lib/juicy-ads";

type Mode = "exo" | "juicy" | "kadam" | "house";

/**
 * In-grid Exo ad with Juicy → Kadam fallbacks on no-fill.
 * Card stays sized while probing. House placeholder until a network fills.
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
  kadamBlockId: kadamBlockRaw,
  kadamDomain,
  kadamEnabled = false,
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
  kadamBlockId?: string | null;
  kadamDomain?: string | null;
  kadamEnabled?: boolean;
  placement?: string;
  brand?: AdBrand | null;
}) {
  const resolvedClass = exoInsClassFor(exoZoneType, insClass);
  const mediaRef = useRef<HTMLDivElement>(null);
  const exoRef = useRef<HTMLModElement>(null);
  const juicyRef = useRef<HTMLIFrameElement>(null);
  const kadamRef = useRef<HTMLIFrameElement>(null);
  const hasJuicyFallback = Boolean(juicyEnabled && juicyFallbackZoneId);
  const kadamId = kadamEnabled ? kadamBlockId(kadamBlockRaw) : null;
  const kadamHost = kadamEnabled ? kadamDomainHost(kadamDomain) : null;
  const hasKadamFallback = Boolean(kadamId && kadamHost);
  const hasNetwork = Boolean(zoneId) || hasJuicyFallback || hasKadamFallback;
  const initialMode: Mode = zoneId ? "exo" : hasJuicyFallback ? "juicy" : hasKadamFallback ? "kadam" : "house";
  const [mode, setMode] = useState<Mode>(initialMode);
  const [filled, setFilled] = useState(false);
  const [scale, setScale] = useState(1);

  function afterExo(): Mode {
    if (hasJuicyFallback) return "juicy";
    if (hasKadamFallback) return "kadam";
    return "house";
  }

  function afterJuicy(): Mode {
    if (hasKadamFallback) return "kadam";
    return "house";
  }

  useEffect(() => {
    if (!zoneId || mode !== "exo") return;
    const key = adZoneKey("exo", zoneId);
    if (!claimZone(key)) {
      setFilled(false);
      const next = afterExo();
      setMode(next);
      if (next === "house") trackAdEvent("slot_empty", { placement });
      return;
    }
    serveExoAds();
    let cancelled = false;
    // Exo native/MF widgets often mount as siblings of <ins>.
    void watchAdFill(() => exoRef.current?.parentElement ?? exoRef.current, {
      timeoutMs: 8000,
      minHeight: 40,
    }).then((empty) => {
      if (cancelled) return;
      if (empty) {
        setFilled(false);
        const next = afterExo();
        setMode(next);
        if (next === "house") trackAdEvent("slot_empty", { placement });
      } else {
        setFilled(true);
        trackAdEvent("slot_filled", { placement, network: "exo", zone_id: zoneId });
      }
    });
    return () => {
      cancelled = true;
      releaseZone(key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneId, hasJuicyFallback, hasKadamFallback, mode, placement]);

  useEffect(() => {
    if (mode !== "juicy" || !juicyFallbackZoneId) return;
    const key = adZoneKey("juicy", juicyFallbackZoneId);
    if (!claimZone(key)) {
      setFilled(false);
      const next = afterJuicy();
      setMode(next);
      if (next === "house") trackAdEvent("slot_empty", { placement });
      return;
    }
    let cancelled = false;
    void watchAdFill(() => juicyFillRoot(juicyRef.current), { timeoutMs: 8000, minHeight: 40 }).then(
      (empty) => {
        if (cancelled) return;
        if (empty) {
          setFilled(false);
          const next = afterJuicy();
          setMode(next);
          if (next === "house") trackAdEvent("slot_empty", { placement });
        } else {
          setFilled(true);
          trackAdEvent("slot_filled", {
            placement,
            network: "juicy",
            zone_id: juicyFallbackZoneId,
          });
        }
      }
    );
    return () => {
      cancelled = true;
      releaseZone(key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, juicyFallbackZoneId, hasKadamFallback, placement]);

  useEffect(() => {
    if (mode !== "kadam" || !kadamId || !kadamHost) return;
    let cancelled = false;
    let kadamEmpty = false;
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data as { source?: string; empty?: boolean; id?: string } | null;
      if (!data || data.source !== "kadam-slot" || !data.empty) return;
      if (data.id === kadamId) kadamEmpty = true;
    };
    window.addEventListener("message", onMessage);
    void watchAdFill(() => kadamRef.current, { timeoutMs: 8000, minHeight: 40 }).then((empty) => {
      if (cancelled) return;
      window.removeEventListener("message", onMessage);
      if (empty || kadamEmpty) {
        setFilled(false);
        setMode("house");
        trackAdEvent("slot_empty", { placement });
      } else {
        setFilled(true);
        trackAdEvent("slot_filled", { placement, network: "kadam", zone_id: kadamId });
      }
    });
    return () => {
      cancelled = true;
      window.removeEventListener("message", onMessage);
    };
  }, [mode, kadamId, kadamHost, placement]);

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

  const probing = mode === "exo" || mode === "juicy" || mode === "kadam";
  const showCreative = filled && probing;

  return (
    <InGridAdShell>
      <div ref={mediaRef} className="absolute inset-0 overflow-hidden">
        {!showCreative && (
          <div className="absolute inset-0 z-0">
            <HouseAdPlaceholder brand={brand} variant="tile" />
          </div>
        )}
        {probing && (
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
              {mode === "kadam" && kadamId && kadamHost && (
                <KadamFrame
                  frameRef={kadamRef}
                  blockId={kadamId}
                  domain={kadamHost}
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

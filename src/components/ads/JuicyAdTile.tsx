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

type Mode = "juicy" | "exo" | "kadam" | "house";

/**
 * In-grid Juicy ad with Exo → Kadam fallbacks on no-fill.
 * Keeps the card sized while probing; house placeholder until fill / on empty.
 */
export default function JuicyAdTile({
  zoneId,
  enabled = true,
  width = 300,
  height = 250,
  exoFallbackZoneId,
  exoInsClass,
  exoZoneType = EXO_ZONE_TYPE.MULTI_FORMAT,
  kadamBlockId: kadamBlockRaw,
  kadamDomain,
  kadamEnabled = false,
  placement = "grid_tile",
  brand,
}: {
  zoneId?: string | null;
  enabled?: boolean;
  width?: number;
  height?: number;
  exoFallbackZoneId?: string | null;
  exoInsClass?: string | null;
  exoZoneType?: number;
  kadamBlockId?: string | null;
  kadamDomain?: string | null;
  kadamEnabled?: boolean;
  placement?: string;
  brand?: AdBrand | null;
}) {
  const mediaRef = useRef<HTMLDivElement>(null);
  const juicyRef = useRef<HTMLIFrameElement>(null);
  const exoRef = useRef<HTMLModElement>(null);
  const kadamRef = useRef<HTMLIFrameElement>(null);
  const [mode, setMode] = useState<Mode>(enabled && zoneId ? "juicy" : "house");
  const [filled, setFilled] = useState(false);
  const [scale, setScale] = useState(1);

  const hasExoFallback = Boolean(exoFallbackZoneId);
  const kadamId = kadamEnabled ? kadamBlockId(kadamBlockRaw) : null;
  const kadamHost = kadamEnabled ? kadamDomainHost(kadamDomain) : null;
  const hasKadamFallback = Boolean(kadamId && kadamHost);
  const resolvedClass = exoInsClassFor(exoZoneType, exoInsClass);
  const hasNetwork = Boolean(enabled && zoneId) || hasExoFallback || hasKadamFallback;

  function afterJuicy(): Mode {
    if (hasExoFallback) return "exo";
    if (hasKadamFallback) return "kadam";
    return "house";
  }

  function afterExo(): Mode {
    if (hasKadamFallback) return "kadam";
    return "house";
  }

  useEffect(() => {
    if (!enabled || !zoneId || mode !== "juicy") return;
    const key = adZoneKey("juicy", zoneId);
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
          trackAdEvent("slot_filled", { placement, network: "juicy", zone_id: zoneId });
        }
      }
    );
    return () => {
      cancelled = true;
      releaseZone(key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, zoneId, hasExoFallback, hasKadamFallback, mode, placement]);

  useEffect(() => {
    if (mode !== "exo" || !exoFallbackZoneId) return;
    const key = adZoneKey("exo", exoFallbackZoneId);
    if (!claimZone(key)) {
      setFilled(false);
      const next = afterExo();
      setMode(next);
      if (next === "house") trackAdEvent("slot_empty", { placement });
      return;
    }
    serveExoAds();
    let cancelled = false;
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
        trackAdEvent("slot_filled", { placement, network: "exo", zone_id: exoFallbackZoneId });
      }
    });
    return () => {
      cancelled = true;
      releaseZone(key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, exoFallbackZoneId, hasKadamFallback, placement]);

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

  if (!enabled && !hasExoFallback && !hasKadamFallback && !brand) return null;
  if (!hasNetwork && !brand) return null;

  const probing = mode === "juicy" || mode === "exo" || mode === "kadam";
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

"use client";

import HouseAdPlaceholder, { type AdBrand } from "@/components/ads/HouseAdPlaceholder";
import { EXO_INS_CLASS } from "@/lib/exo-click";
import { buildBannerAdSteps } from "@/lib/ad-waterfall-steps";
import { renderWaterfallIns } from "@/lib/render-waterfall-ins";
import { useAdWaterfall } from "@/lib/use-ad-waterfall";

/**
 * Banner slot with Exo ↔ Juicy → Kadam → TwinRed waterfall.
 *
 * Loading and filled share one DOM tree so the live <ins>/iframe is never
 * remounted when fill is detected. A house placeholder stays visible while
 * probing (helps Exo viewability) and when no network fills.
 */
export default function BannerAdSlot({
  exoZoneId,
  juicyZoneId,
  exoSecondaryZoneId,
  twinRedZoneId,
  kadamBlockId,
  kadamDomain,
  juicyEnabled = true,
  twinRedEnabled = false,
  kadamEnabled = false,
  insClass = EXO_INS_CLASS,
  preferJuicy = false,
  minHeight = 90,
  width = 300,
  height = 250,
  label = false,
  className = "",
  fillTimeoutMs = 6000,
  placement,
  brand,
  showHouseOnEmpty = true,
}: {
  exoZoneId?: string | null;
  juicyZoneId?: string | null;
  exoSecondaryZoneId?: string | null;
  twinRedZoneId?: string | null;
  kadamBlockId?: string | null;
  kadamDomain?: string | null;
  juicyEnabled?: boolean;
  twinRedEnabled?: boolean;
  kadamEnabled?: boolean;
  insClass?: string | null;
  preferJuicy?: boolean;
  minHeight?: number;
  width?: number;
  height?: number;
  label?: boolean;
  className?: string;
  fillTimeoutMs?: number;
  placement?: string;
  brand?: AdBrand | null;
  /** Keep a branded house unit when the waterfall empties. */
  showHouseOnEmpty?: boolean;
}) {
  const steps = buildBannerAdSteps({
    exoZoneId,
    juicyZoneId,
    exoSecondaryZoneId,
    twinRedZoneId,
    kadamBlockId,
    kadamDomain,
    juicyEnabled,
    twinRedEnabled,
    kadamEnabled,
    preferJuicy,
    insClass,
    width,
    height: Math.max(height, minHeight),
  });

  const { insRef, step, filled, hidden, stepIndex } = useAdWaterfall(steps, {
    timeoutMs: fillTimeoutMs,
    placement,
  });

  const houseVariant = width >= 600 || height <= 100 ? "leaderboard" : "banner";

  if (steps.length === 0) {
    if (!showHouseOnEmpty) return null;
    return (
      <div className={`ad-slot ${className}`} style={{ maxWidth: width, width: "100%" }}>
        {label && (
          <span className="mb-1 text-[10px] uppercase tracking-wide text-zinc-600">Advertisement</span>
        )}
        <div
          className="overflow-hidden rounded-lg"
          style={{ width: "100%", height: Math.max(height, minHeight) }}
        >
          <HouseAdPlaceholder brand={brand} variant={houseVariant} />
        </div>
      </div>
    );
  }

  if (hidden && !showHouseOnEmpty) return null;

  const reserveH = Math.max(height, minHeight);
  const stepKey = `${stepIndex}-${step?.kind}-${step?.zoneId}`;
  const showHouse = !filled;
  // Keep network creatives at full opacity while probing (Exo viewability).
  // House sits on top until fill is detected; native Exo units may be taller
  // than the reserved shell, so grow once filled instead of clipping.
  const shellStyle = filled
    ? { minHeight: reserveH }
    : { height: reserveH, minHeight: reserveH };

  return (
    <div className={`ad-slot ${className}`} style={{ maxWidth: width, width: "100%" }}>
      {label && (
        <span className="mb-1 text-[10px] uppercase tracking-wide text-zinc-600">Advertisement</span>
      )}
      <div
        className={`relative w-full rounded-lg ${filled ? "overflow-visible" : "overflow-hidden"}`}
        style={shellStyle}
      >
        {showHouse && (
          <div className="absolute inset-0 z-20 overflow-hidden">
            <HouseAdPlaceholder brand={brand} variant={houseVariant} />
          </div>
        )}
        {!hidden && (
          <div
            className={
              filled
                ? "relative z-10 h-full w-full"
                : "pointer-events-none absolute inset-0 z-10"
            }
            aria-hidden={!filled}
          >
            <div key={stepKey} className="flex h-full w-full items-center justify-center">
              {renderWaterfallIns(step, insRef)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

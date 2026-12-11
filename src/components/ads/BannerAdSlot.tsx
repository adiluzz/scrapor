"use client";

import { EXO_INS_CLASS } from "@/lib/exo-click";
import { buildBannerAdSteps } from "@/lib/ad-waterfall-steps";
import { renderWaterfallIns } from "@/lib/render-waterfall-ins";
import { useAdWaterfall } from "@/lib/use-ad-waterfall";

/**
 * Banner slot with Exo ↔ Juicy waterfall (+ optional tertiary Exo zone).
 * Hides completely when no network fills — no empty placeholders.
 *
 * Loading and filled share one DOM tree so the live <ins>/iframe is never
 * remounted when fill is detected (that was destroying real Exo creatives).
 */
export default function BannerAdSlot({
  exoZoneId,
  juicyZoneId,
  exoSecondaryZoneId,
  twinRedZoneId,
  juicyEnabled = true,
  twinRedEnabled = false,
  insClass = EXO_INS_CLASS,
  preferJuicy = false,
  minHeight = 90,
  width = 300,
  height = 250,
  label = false,
  className = "",
  fillTimeoutMs = 6000,
  placement,
}: {
  exoZoneId?: string | null;
  juicyZoneId?: string | null;
  exoSecondaryZoneId?: string | null;
  twinRedZoneId?: string | null;
  juicyEnabled?: boolean;
  twinRedEnabled?: boolean;
  insClass?: string | null;
  preferJuicy?: boolean;
  minHeight?: number;
  width?: number;
  height?: number;
  label?: boolean;
  className?: string;
  fillTimeoutMs?: number;
  placement?: string;
}) {
  const steps = buildBannerAdSteps({
    exoZoneId,
    juicyZoneId,
    exoSecondaryZoneId,
    twinRedZoneId,
    juicyEnabled,
    twinRedEnabled,
    preferJuicy,
    insClass,
    width,
    height: Math.max(height, minHeight),
  });

  const { insRef, step, filled, hidden, stepIndex } = useAdWaterfall(steps, {
    timeoutMs: fillTimeoutMs,
    placement,
  });

  if (steps.length === 0 || hidden) return null;

  const reserveH = Math.max(height, minHeight);
  const stepKey = `${stepIndex}-${step?.kind}-${step?.zoneId}`;

  // One tree for loading + filled. Only class/style change — never remount the creative.
  // While probing: h-0 layout (no jump) but keep the ins in-viewport for Exo viewability.
  return (
    <div
      className={
        filled
          ? `ad-slot ${className}`
          : `pointer-events-none relative h-0 w-full overflow-visible ${className}`
      }
      style={filled ? { maxWidth: width } : { width }}
      aria-hidden={!filled}
    >
      {label && (
        <span
          className={
            filled
              ? "mb-1 text-[10px] uppercase tracking-wide text-zinc-600"
              : "pointer-events-none absolute h-0 w-0 overflow-hidden opacity-0"
          }
        >
          Advertisement
        </span>
      )}
      <div
        className={filled ? undefined : "absolute left-0 top-0 opacity-0"}
        style={filled ? undefined : { width, height: reserveH }}
      >
        <div key={stepKey}>{renderWaterfallIns(step, insRef)}</div>
      </div>
    </div>
  );
}

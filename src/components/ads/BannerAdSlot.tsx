"use client";

import { EXO_INS_CLASS } from "@/lib/exo-click";
import { buildBannerAdSteps } from "@/lib/ad-waterfall-steps";
import { renderWaterfallIns } from "@/lib/render-waterfall-ins";
import { useAdWaterfall } from "@/lib/use-ad-waterfall";

/**
 * Banner slot with Exo ↔ Juicy waterfall (+ optional tertiary Exo zone).
 * Hides completely when no network fills — no empty placeholders.
 */
export default function BannerAdSlot({
  exoZoneId,
  juicyZoneId,
  exoSecondaryZoneId,
  juicyEnabled = true,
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
  juicyEnabled?: boolean;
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
    juicyEnabled,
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

  // Stay in normal document flow while probing. Off-screen / h-0 hosts make
  // Exo treat the unit as non-viewable (no-fill), then the waterfall hides the
  // whole desktop sidebar. Opacity-0 keeps layout + viewability intact.
  return (
    <div
      className={filled ? `ad-slot ${className}` : `pointer-events-none opacity-0 ${className}`}
      style={filled ? undefined : { width, minHeight: reserveH }}
      aria-hidden={!filled}
    >
      {filled && label && (
        <span className="mb-1 text-[10px] uppercase tracking-wide text-zinc-600">Advertisement</span>
      )}
      <div key={`${stepIndex}-${step?.kind}-${step?.zoneId}`}>
        {renderWaterfallIns(step, insRef)}
      </div>
    </div>
  );
}

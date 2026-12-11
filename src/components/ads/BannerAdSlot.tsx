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

  // While probing: keep the <ins> in-viewport (Exo viewability) but take no
  // layout height, so empty slots don't shove cams / content around for ~6s
  // and then collapse. Once filled, switch to normal in-flow sizing.
  if (!filled) {
    return (
      <div
        className={`pointer-events-none relative h-0 w-full overflow-visible ${className}`}
        style={{ width }}
        aria-hidden
      >
        <div
          className="absolute left-0 top-0 opacity-0"
          style={{ width, height: reserveH }}
        >
          <div key={`${stepIndex}-${step?.kind}-${step?.zoneId}`}>
            {renderWaterfallIns(step, insRef)}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`ad-slot ${className}`}>
      {label && (
        <span className="mb-1 text-[10px] uppercase tracking-wide text-zinc-600">Advertisement</span>
      )}
      <div key={`${stepIndex}-${step?.kind}-${step?.zoneId}`}>
        {renderWaterfallIns(step, insRef)}
      </div>
    </div>
  );
}

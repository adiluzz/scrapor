"use client";

import { useEffect, useRef, useState } from "react";
import { EXO_INS_CLASS } from "@/lib/exo-click";
import { useFitAdSlot } from "@/lib/fit-ad-slot";
import { buildCornerAdSteps } from "@/lib/ad-waterfall-steps";
import { renderWaterfallIns } from "@/lib/render-waterfall-ins";
import { useAdWaterfall } from "@/lib/use-ad-waterfall";

/**
 * Dismissible floating corner ad.
 * Juicy → Exo → Juicy banner → Kadam → TwinRed. Probes on-page for viewability.
 */
export default function FloatingCornerAd({
  zoneId,
  enabled = true,
  exoFallbackZoneId,
  juicyBannerZoneId,
  twinRedZoneId,
  twinRedEnabled = false,
  kadamBlockId,
  kadamDomain,
  kadamEnabled = false,
  exoInsClass = EXO_INS_CLASS,
}: {
  zoneId?: string | null;
  enabled?: boolean;
  exoFallbackZoneId?: string | null;
  juicyBannerZoneId?: string | null;
  twinRedZoneId?: string | null;
  twinRedEnabled?: boolean;
  kadamBlockId?: string | null;
  kadamDomain?: string | null;
  kadamEnabled?: boolean;
  exoInsClass?: string | null;
}) {
  const [dismissed, setDismissed] = useState(false);
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const apply = () => setDesktop(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  const steps = buildCornerAdSteps({
    juicyZoneId: zoneId,
    exoFallbackZoneId,
    juicyBannerZoneId,
    twinRedZoneId,
    twinRedEnabled,
    kadamBlockId,
    kadamDomain,
    kadamEnabled,
    exoInsClass,
  });

  const { insRef, step, filled, hidden, stepIndex } = useAdWaterfall(
    enabled && !dismissed && desktop ? steps : [],
    { timeoutMs: 6000, placement: "corner" }
  );

  const slotRef = useRef<HTMLDivElement>(null);
  const stepKey = `${stepIndex}-${step?.kind}-${step?.zoneId}`;
  useFitAdSlot(slotRef, filled && enabled && !dismissed && desktop, stepKey);

  if (!enabled || dismissed || hidden || steps.length === 0) return null;

  return (
    <div
      className={
        filled
          ? "fixed bottom-4 right-4 z-40 hidden w-fit lg:block"
          : "pointer-events-none fixed bottom-4 right-4 z-40 hidden w-fit opacity-0 lg:block"
      }
      aria-hidden={!filled}
    >
      <div className="relative w-fit rounded-lg border border-zinc-800 bg-zinc-950/95 p-1 shadow-xl">
        {filled && (
          <button
            type="button"
            aria-label="Dismiss ad"
            onClick={() => setDismissed(true)}
            className="absolute -right-2 -top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 text-xs text-zinc-400 hover:text-white"
          >
            ✕
          </button>
        )}
        <div ref={slotRef} className={`ad-slot${filled ? " is-filled" : ""}`} key={stepKey}>
          {renderWaterfallIns(step, insRef)}
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import HouseAdPlaceholder, { type AdBrand } from "@/components/ads/HouseAdPlaceholder";
import { EXO_INS_CLASS } from "@/lib/exo-click";
import { useFitAdSlot } from "@/lib/fit-ad-slot";
import { buildBannerAdSteps } from "@/lib/ad-waterfall-steps";
import { renderWaterfallIns } from "@/lib/render-waterfall-ins";
import { useAdWaterfall } from "@/lib/use-ad-waterfall";

/**
 * Dismissible mobile sticky banner (bottom). Exo → Juicy → Kadam.
 * Probes on-page (viewability) with a reserved shell + house until fill.
 */
export default function MobileStickyAd({
  zoneId,
  insClass = EXO_INS_CLASS,
  juicyZoneId,
  juicyEnabled = true,
  kadamBlockId,
  kadamDomain,
  kadamEnabled = false,
  brand,
}: {
  zoneId?: string | null;
  insClass?: string | null;
  juicyZoneId?: string | null;
  juicyEnabled?: boolean;
  kadamBlockId?: string | null;
  kadamDomain?: string | null;
  kadamEnabled?: boolean;
  brand?: AdBrand | null;
}) {
  const [dismissed, setDismissed] = useState(false);
  const [phone, setPhone] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const apply = () => setPhone(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  const steps = buildBannerAdSteps({
    exoZoneId: zoneId,
    juicyZoneId,
    juicyEnabled,
    kadamBlockId,
    kadamDomain,
    kadamEnabled,
    preferJuicy: false,
    insClass,
    width: 320,
    height: 50,
  });

  const { insRef, step, filled, hidden, stepIndex } = useAdWaterfall(
    dismissed || !phone ? [] : steps,
    { timeoutMs: 6000, placement: "mobile_sticky" }
  );

  const slotRef = useRef<HTMLDivElement>(null);
  const stepKey = `${stepIndex}-${step?.kind}-${step?.zoneId}`;
  useFitAdSlot(slotRef, filled && phone && !dismissed, stepKey);

  if (dismissed || !phone) return null;
  if (steps.length === 0 && !brand) return null;
  if (hidden && !brand) return null;

  const showHouse = !filled;

  return (
    <div
      className={`ad-slot-sticky pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center sm:hidden${
        filled ? " is-filled" : ""
      }`}
      aria-hidden={!filled && !showHouse}
    >
      <div className="ad-slot-sticky-bar pointer-events-auto relative border-t border-zinc-800 bg-zinc-950/95 backdrop-blur">
        {(filled || showHouse) && (
          <button
            type="button"
            aria-label="Dismiss ad"
            onClick={() => setDismissed(true)}
            className="absolute right-0.5 top-0.5 z-20 px-1.5 text-xs leading-none text-zinc-400 hover:text-zinc-200"
          >
            ✕
          </button>
        )}
        {/*
          Exo mounts the creative as a sibling of <ins> and leaves the tag at
          the zone size. Probe in a 320×50 shell; once filled, hug the creative
          and collapse the spent tag.
        */}
        <div
          ref={slotRef}
          className={`ad-slot relative rounded ${
            filled ? "is-filled overflow-visible" : "h-[50px] overflow-hidden"
          }`}
        >
          {showHouse && (
            <div className="absolute inset-0 z-0">
              <HouseAdPlaceholder brand={brand} variant="sticky" />
            </div>
          )}
          {!hidden && steps.length > 0 && (
            <div
              className={
                filled
                  ? "relative z-10 flex w-fit items-center justify-center"
                  : "pointer-events-none absolute inset-0 z-10 flex items-center justify-center opacity-0"
              }
              aria-hidden={!filled}
            >
              <div key={stepKey} className={filled ? "flex w-fit justify-center" : "flex w-full justify-center"}>
                {renderWaterfallIns(step, insRef)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

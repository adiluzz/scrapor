"use client";

import { useEffect, useState } from "react";
import HouseAdPlaceholder, { type AdBrand } from "@/components/ads/HouseAdPlaceholder";
import { EXO_INS_CLASS } from "@/lib/exo-click";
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

  if (dismissed || !phone) return null;
  if (steps.length === 0 && !brand) return null;
  if (hidden && !brand) return null;

  const showHouse = !filled;

  return (
    <div
      className={`ad-slot-sticky fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800 bg-zinc-950/95 px-2 pt-4 backdrop-blur sm:hidden${
        filled ? " is-filled" : ""
      }`}
      aria-hidden={!filled && !showHouse}
    >
      {(filled || showHouse) && (
        <button
          type="button"
          aria-label="Dismiss ad"
          onClick={() => setDismissed(true)}
          className="absolute right-1 top-0 z-10 px-2 text-xs text-zinc-500 hover:text-zinc-300"
        >
          ✕
        </button>
      )}
      {/*
        Exo mounts native/image creatives as siblings of <ins>, which still
        reserves 50px after fill. Keep a 50px shell while probing; once filled,
        let the slot size to the creative and collapse the spent <ins> via CSS.
      */}
      <div
        className={`ad-slot relative mx-auto w-full max-w-[320px] rounded ${
          filled ? "min-h-[50px] overflow-visible" : "h-[50px] overflow-hidden"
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
                ? "relative z-10 flex w-full items-center justify-center"
                : "pointer-events-none absolute inset-0 z-10 flex items-center justify-center opacity-0"
            }
            aria-hidden={!filled}
          >
            <div key={`${stepIndex}-${step?.kind}-${step?.zoneId}`} className="flex w-full justify-center">
              {renderWaterfallIns(step, insRef)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { useLayoutEffect, useRef, useState } from "react";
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
  /** Scale the fixed creative up to the slot’s width (mid-feed full row). */
  fillContainer = false,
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
  fillContainer?: boolean;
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

  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    if (!filled || !fillContainer) {
      setScale(1);
      return;
    }
    const el = hostRef.current;
    if (!el) return;

    const update = () => {
      const w = el.clientWidth;
      if (w <= 0) return;
      const next = Math.max(0.01, w / width);
      setScale((prev) => (Math.abs(prev - next) < 0.01 ? prev : next));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [filled, fillContainer, width]);

  if (steps.length === 0 || hidden) return null;

  const reserveH = Math.max(height, minHeight);
  const scaledH = fillContainer && filled ? reserveH * scale : reserveH;
  const stepKey = `${stepIndex}-${step?.kind}-${step?.zoneId}`;

  // One tree for loading + filled. Only class/style change — never remount the creative.
  // While probing: h-0 layout (no jump) but keep the ins in-viewport for Exo viewability.
  return (
    <div
      ref={hostRef}
      className={
        filled
          ? `ad-slot w-full ${className}`
          : `pointer-events-none relative h-0 w-full overflow-visible ${className}`
      }
      style={filled || fillContainer ? undefined : { width }}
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
        className={
          filled
            ? fillContainer
              ? "relative w-full overflow-hidden"
              : undefined
            : "absolute left-0 top-0 opacity-0"
        }
        style={
          filled
            ? fillContainer
              ? { height: scaledH }
              : undefined
            : { width: fillContainer ? "100%" : width, height: reserveH }
        }
      >
        <div
          key={stepKey}
          className={fillContainer && filled ? "absolute left-1/2 top-0" : undefined}
          style={
            fillContainer && filled
              ? {
                  width,
                  height: reserveH,
                  transform: `translateX(-50%) scale(${scale})`,
                  transformOrigin: "top center",
                }
              : undefined
          }
        >
          {renderWaterfallIns(step, insRef)}
        </div>
      </div>
    </div>
  );
}

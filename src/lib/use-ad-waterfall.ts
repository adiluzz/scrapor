"use client";

import { useEffect, useId, useRef, useState } from "react";
import { watchAdFill } from "@/lib/ad-fill";
import { trackAdEvent } from "@/lib/ad-events";
import { adZoneKey, claimZone, releaseZone } from "@/lib/ad-zone-claim";
import { serveExoAds } from "@/lib/exo-click";
import { juicyFillRoot } from "@/lib/juicy-ads";

export type AdWaterfallStep =
  | { kind: "juicy"; zoneId: string; width: number; height: number }
  | { kind: "exo"; zoneId: string; width?: number; height?: number; insClass?: string | null }
  | { kind: "twinred"; zoneId: string; width: number; height: number }
  | { kind: "kadam"; zoneId: string; domain: string; width: number; height: number };

type State = "loading" | "filled" | "hidden";

/**
 * Try ad network steps in order; hide the slot when none fill.
 * Returns filled=true only after a visible creative is detected.
 */
export function useAdWaterfall(
  steps: AdWaterfallStep[],
  { timeoutMs = 6000, placement }: { timeoutMs?: number; placement?: string } = {}
) {
  const instanceId = useId().replace(/:/g, "");
  const insRef = useRef<HTMLElement>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [state, setState] = useState<State>(steps.length ? "loading" : "hidden");
  const reportedRef = useRef(false);
  const ownedKeyRef = useRef<string | null>(null);

  const step = steps[stepIndex] ?? null;
  const hidden = state === "hidden";
  const stepsKey = steps.map((s) => `${s.kind}:${s.zoneId}`).join("|");

  function report(name: "slot_filled" | "slot_empty", extra?: Record<string, string>) {
    if (!placement || reportedRef.current) return;
    reportedRef.current = true;
    trackAdEvent(name, { placement, ...extra });
  }

  // Steps start empty on desktop for the sticky bar, then appear after the
  // viewport check. Restart the waterfall when that list changes.
  useEffect(() => {
    reportedRef.current = false;
    setStepIndex(0);
    setState(steps.length ? "loading" : "hidden");
  }, [stepsKey, steps.length]);

  // Hold the zone id until this slot unmounts or moves to another step.
  // Releasing on "filled" would let a second slot steal the same Juicy id.
  useEffect(() => {
    if (!step || hidden) return;
    const key = adZoneKey(step.kind, step.zoneId);
    if (!claimZone(key)) {
      if (state === "loading") {
        if (stepIndex + 1 < steps.length) setStepIndex((i) => i + 1);
        else {
          setState("hidden");
          report("slot_empty");
        }
      }
      return;
    }
    ownedKeyRef.current = key;
    return () => {
      if (ownedKeyRef.current === key) {
        releaseZone(key);
        ownedKeyRef.current = null;
      }
    };
    // `state === "loading"` is read only for the already-claimed skip path.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step?.kind, step?.zoneId, hidden, stepIndex, steps.length]);

  useEffect(() => {
    if (state !== "loading" || !step) return;
    const key = adZoneKey(step.kind, step.zoneId);
    if (ownedKeyRef.current !== key) return;

    let cancelled = false;

    const run = async () => {
      // Juicy suspended/invalid zones return a cross-origin "AdServer 404" page that
      // still looks filled to DOM heuristics. Probe via our server before spending
      // the slot on that error creative.
      if (step.kind === "juicy") {
        try {
          const q = new URLSearchParams({
            zone: step.zoneId,
            referer: typeof location !== "undefined" ? location.origin + "/" : "",
          });
          const res = await fetch(`/api/ads/juicy-health?${q}`, { cache: "no-store" });
          const data = (await res.json()) as { ok?: boolean };
          if (cancelled) return;
          if (!data.ok) {
            if (stepIndex + 1 < steps.length) setStepIndex((i) => i + 1);
            else {
              setState("hidden");
              report("slot_empty");
            }
            return;
          }
        } catch {
          /* probe failed — still try the zone */
        }
      }

      // Juicy / TwinRed / Kadam load inside isolated frames. Never inject their
      // scripts into the page React tree.
      if (step.kind === "exo") serveExoAds();

      let kadamEmpty = false;
      const onMessage = (ev: MessageEvent) => {
        const data = ev.data as { source?: string; empty?: boolean; id?: string } | null;
        if (!data || data.source !== "kadam-slot" || !data.empty) return;
        if (step.kind === "kadam" && data.id === step.zoneId) kadamEmpty = true;
      };
      if (step.kind === "kadam") window.addEventListener("message", onMessage);

      // Exo native widgets often mount as siblings of `<ins>`, not inside it.
      const empty = await watchAdFill(() => {
        const root = juicyFillRoot(insRef.current);
        if (!root) return null;
        if (step.kind === "exo") return root.parentElement ?? root;
        return root;
      }, { timeoutMs });
      if (step.kind === "kadam") window.removeEventListener("message", onMessage);
      if (cancelled) return;

      if (!empty && !kadamEmpty) {
        setState("filled");
        report("slot_filled", { network: step.kind, zone_id: step.zoneId });
        return;
      }

      if (stepIndex + 1 < steps.length) {
        setStepIndex((i) => i + 1);
      } else {
        setState("hidden");
        report("slot_empty");
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
    // `step` identity changes every render; key the run off the zone actually claimed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, step?.kind, step?.zoneId, stepIndex, steps.length, timeoutMs, placement]);

  return {
    instanceId,
    insRef,
    step,
    stepIndex,
    filled: state === "filled",
    hidden: state === "hidden",
    loading: state === "loading",
  };
}

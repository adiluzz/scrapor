"use client";

import { useEffect, type RefObject } from "react";

const CREATIVE = "img, video, iframe, .exo-native-widget, .msg-native-widget";

function visible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width >= 20 && rect.height >= 20;
}

/** Outermost creative nodes, so a native card is not shrunk to its inner image. */
function creativeRoots(slot: HTMLElement): HTMLElement[] {
  const all = [...slot.querySelectorAll<HTMLElement>(CREATIVE)].filter(visible);
  return all.filter((el) => !all.some((other) => other !== el && other.contains(el)));
}

/**
 * Exo leaves the sized `<ins>` in place and mounts the real creative as a
 * sibling. In a column slot that reserved box stacks under the ad and the
 * banner paints larger than the creative. Pull the spent tag out of flow.
 */
function collapseSpentIns(slot: HTMLElement) {
  for (const ins of slot.querySelectorAll<HTMLElement>('ins[data-processed="true"]')) {
    if (ins.querySelector(CREATIVE)) continue;
    if (ins.style.position === "absolute" && ins.style.height === "0px") continue;
    ins.style.position = "absolute";
    ins.style.width = "0px";
    ins.style.height = "0px";
    ins.style.minHeight = "0px";
    ins.style.margin = "0px";
    ins.style.padding = "0px";
    ins.style.overflow = "hidden";
    ins.style.pointerEvents = "none";
  }
}

function setBox(node: HTMLElement, width: number, height: number) {
  const sizable = [...node.children].filter((el) => {
    const rect = el.getBoundingClientRect();
    return rect.width >= 20 && rect.height >= 20;
  });
  // Grow a shell the creative overflows. Shrink only when that creative is the
  // shell's only content, so a card with a title beside the image is kept.
  const sole = sizable.length <= 1;
  if (node.style.height) {
    const h = node.offsetHeight;
    if (height > h + 4 || (sole && h > height + 4)) node.style.height = `${height}px`;
  }
  if (node.style.width) {
    const w = node.offsetWidth;
    if (width > w + 4 || (sole && w > width + 4)) node.style.width = `${width}px`;
  }
}

/**
 * Match Exo shells that have an explicit width/height to the creative they
 * actually painted, so the banner chrome is not taller or wider than the ad.
 */
export function fitAdSlotToCreative(slot: HTMLElement) {
  collapseSpentIns(slot);
  for (const media of creativeRoots(slot)) {
    const width = Math.round(media.offsetWidth);
    const height = Math.round(media.offsetHeight);
    if (width < 20 || height < 20) continue;
    let node = media.parentElement;
    while (node && node !== slot) {
      setBox(node, width, height);
      node = node.parentElement;
    }
  }
}

/** Re-fit while Exo injects and resizes the creative after fill. */
export function useFitAdSlot(
  slotRef: RefObject<HTMLElement | null>,
  filled: boolean,
  key: string
) {
  useEffect(() => {
    if (!filled) return;
    const slot = slotRef.current;
    if (!slot) return;

    let frame = 0;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (slot.isConnected) fitAdSlotToCreative(slot);
      });
    };
    run();
    const obs = new MutationObserver(run);
    obs.observe(slot, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["style", "class"],
    });
    const stop = window.setTimeout(() => obs.disconnect(), 5000);
    return () => {
      cancelAnimationFrame(frame);
      obs.disconnect();
      window.clearTimeout(stop);
    };
  }, [filled, key, slotRef]);
}

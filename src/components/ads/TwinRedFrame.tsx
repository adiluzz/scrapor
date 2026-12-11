"use client";

import type { CSSProperties, Ref } from "react";
import { twinRedSlotSrcDoc } from "@/lib/twin-red";

/**
 * TwinRed banner / overlay via their official script tag
 * (`<ins data-tr-zone>` + s.ad.twinrdengine.com/adlib.js), isolated like Juicy.
 */
export default function TwinRedFrame({
  zoneId,
  width,
  height,
  className,
  style,
  frameRef,
}: {
  zoneId: string;
  width: number;
  height: number;
  className?: string;
  style?: CSSProperties;
  frameRef?: Ref<HTMLIFrameElement>;
}) {
  return (
    <iframe
      ref={frameRef}
      title=""
      data-twinred-slot="1"
      srcDoc={twinRedSlotSrcDoc(zoneId, width, height)}
      width={width}
      height={height}
      scrolling="no"
      className={className}
      style={{
        border: 0,
        display: "block",
        width,
        height,
        maxWidth: "100%",
        overflow: "hidden",
        background: "transparent",
        ...style,
      }}
    />
  );
}

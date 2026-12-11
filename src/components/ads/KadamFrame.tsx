"use client";

import type { CSSProperties, Ref } from "react";
import { kadamSlotSrcDoc } from "@/lib/kadam";

/** Kadam Display Ads banner, isolated like Juicy / TwinRed. */
export default function KadamFrame({
  blockId,
  domain,
  width,
  height,
  className,
  style,
  frameRef,
}: {
  blockId: string;
  domain: string;
  width: number;
  height: number;
  className?: string;
  style?: CSSProperties;
  frameRef?: Ref<HTMLIFrameElement>;
}) {
  const srcDoc = kadamSlotSrcDoc(blockId, domain, width, height);
  if (!srcDoc) return null;

  return (
    <iframe
      ref={frameRef}
      title=""
      data-kadam-slot="1"
      srcDoc={srcDoc}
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

"use client";

import type { CSSProperties, Ref } from "react";
import { twinRedTagSrc } from "@/lib/twin-red";

/** TwinRed banner / overlay slot via their `/tag?zone=` document. */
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
      src={twinRedTagSrc(zoneId)}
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

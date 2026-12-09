"use client";

import { useEffect } from "react";
import { trackGaEvent } from "@/lib/ad-events";

const seen = new Set<string>();

function report(source: "window" | "promise", message: string) {
  const text = message.replace(/\s+/g, " ").trim().slice(0, 100);
  if (!text) return;
  const key = `${source}:${text}`;
  if (seen.has(key)) return;
  seen.add(key);
  trackGaEvent("app_error", {
    source,
    message: text,
    path: window.location.pathname,
  });
}

/** Sends uncaught browser errors to GA4 after analytics consent. No extra script. */
export default function ClientErrorReporter() {
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      report("window", event.message || "Script error");
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const message = reason instanceof Error ? reason.message : String(reason || "Unhandled rejection");
      report("promise", message);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}

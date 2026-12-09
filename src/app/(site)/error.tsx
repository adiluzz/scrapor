"use client";

import { useEffect } from "react";
import { trackGaEvent } from "@/lib/ad-events";

export default function SiteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    trackGaEvent("app_error", {
      source: "render",
      message: (error.message || "Page failed").slice(0, 100),
      path: window.location.pathname,
    });
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[50vh] max-w-lg flex-col items-center justify-center px-4 py-24 text-center">
      <h1 className="text-2xl font-bold text-white">Something went wrong</h1>
      <p className="mt-3 text-sm text-zinc-400">This page could not be shown.</p>
      <button
        type="button"
        onClick={() => reset()}
        className="mt-6 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-500"
      >
        Try again
      </button>
    </div>
  );
}

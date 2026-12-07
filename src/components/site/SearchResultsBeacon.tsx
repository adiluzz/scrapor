"use client";

import { useEffect, useRef } from "react";
import { trackGaEvent } from "@/lib/ad-events";

/** One `view_search_results` hit per query + page while this results view is mounted. */
export default function SearchResultsBeacon({
  query,
  resultCount,
  page,
}: {
  query: string;
  resultCount: number;
  page: number;
}) {
  const sent = useRef("");

  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const key = `${q}|${page}|${resultCount}`;
    if (sent.current === key) return;
    sent.current = key;
    trackGaEvent("view_search_results", {
      search_term: q,
      result_count: resultCount,
      page,
    });
  }, [query, resultCount, page]);

  return null;
}

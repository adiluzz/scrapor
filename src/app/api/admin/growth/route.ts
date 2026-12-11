import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/session";
import { loadGrowthInsights, parseGrowthQuery } from "@/lib/growth-insights";
import {
  redis,
  PORNSTAR_TPDB_QUEUE_KEY,
  PORNSTAR_TPDB_ENRICH_STATUS_KEY,
} from "@/lib/redis";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await requireAdmin();
  const url = new URL(req.url);
  const { site, days } = parseGrowthQuery(
    url.searchParams.get("site") || undefined,
    url.searchParams.get("days") || undefined
  );

  let report = null;
  let error = "";
  try {
    report = await loadGrowthInsights(site, days);
  } catch (err) {
    error = err instanceof Error ? err.message : "Growth insights failed";
  }

  let enrichStatus: Record<string, unknown> | null = null;
  let queueLen = 0;
  try {
    const raw = await redis.get(PORNSTAR_TPDB_ENRICH_STATUS_KEY);
    if (raw) enrichStatus = JSON.parse(raw) as Record<string, unknown>;
    queueLen = await redis.llen(PORNSTAR_TPDB_QUEUE_KEY);
  } catch {
    /* redis optional for read */
  }

  return NextResponse.json({ report, error, enrichStatus, queueLen });
}

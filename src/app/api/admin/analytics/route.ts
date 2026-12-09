import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { loadAnalytics, parseAnalyticsQuery } from "@/lib/ga-admin-report";

export async function GET(request: Request) {
  const auth = await guardAdmin(request);
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  const { site, days } = parseAnalyticsQuery(url.searchParams.get("site") || undefined, url.searchParams.get("days") || undefined);
  try {
    const report = await loadAnalytics(site, days);
    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analytics request failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

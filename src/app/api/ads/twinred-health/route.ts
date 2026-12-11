import { NextResponse } from "next/server";
import { twinRedTagSrc, twinRedZoneId } from "@/lib/twin-red";

export const dynamic = "force-dynamic";

/**
 * TwinRed unknown/inactive zones return HTTP 500 "Zone not found".
 * Probe before spending a display slot on a dead tag.
 */
export async function GET(request: Request) {
  const zone = twinRedZoneId(new URL(request.url).searchParams.get("zone"));
  if (!zone) {
    return NextResponse.json({ ok: false, reason: "missing_zone" }, { status: 400 });
  }

  try {
    const res = await fetch(twinRedTagSrc(zone), {
      method: "GET",
      headers: { "user-agent": "pisster-twinred-health/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    const body = (await res.text()).slice(0, 500);
    const missing = /zone not found/i.test(body);
    const ok = res.ok && !missing;
    return NextResponse.json({
      ok,
      status: res.status,
      reason: missing ? "zone_not_found" : ok ? "ok" : "bad_status",
    });
  } catch {
    return NextResponse.json({ ok: false, reason: "fetch_failed" });
  }
}

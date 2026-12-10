import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Juicy returns an HTML "AdServer 404" body for suspended/invalid zones.
 * Client fill detection cannot read that cross-origin iframe, so we probe
 * adshow.php from the server before preferring Juicy in the waterfall.
 */
export async function GET(req: NextRequest) {
  const zoneId = String(req.nextUrl.searchParams.get("zone") || "").replace(/\D/g, "");
  if (!zoneId) {
    return NextResponse.json({ ok: false, reason: "missing_zone" }, { status: 400 });
  }

  const referer = req.nextUrl.searchParams.get("referer") || req.headers.get("referer") || "";
  try {
    const res = await fetch(`https://poweredby.jads.co/adshow.php?adzone=${zoneId}`, {
      headers: {
        "User-Agent":
          req.headers.get("user-agent") ||
          "Mozilla/5.0 (compatible; PissterAdHealth/1.0)",
        ...(referer ? { Referer: referer } : {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });
    const body = (await res.text()).slice(0, 4000);
    const unavailable =
      /AdServer 404/i.test(body) ||
      /temporarily unavailable or invalid/i.test(body) ||
      /new AdZone/i.test(body);
    return NextResponse.json(
      { ok: !unavailable && res.ok, status: res.status, unavailable },
      {
        headers: {
          "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300",
        },
      }
    );
  } catch {
    return NextResponse.json({ ok: false, reason: "probe_failed" }, { status: 502 });
  }
}

import { prisma } from "@/lib/db";
import { GA_SITES, type GaSiteKey, runGaReport } from "@/lib/ga-data";
import {
  GROWTH_BASELINES,
  GROWTH_TARGETS,
  SOFT_POP_GATE,
} from "@/lib/growth-baselines";
import { publicOnSite } from "@/lib/publication";

function num(v: string | undefined): number {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
}

export type GrowthInsightsReport = {
  site: GaSiteKey;
  label: string;
  days: number;
  preferenceSummary: string[];
  searches: { term: string; events: number; sessions: number; coverage: "have" | "thin" | "missing" }[];
  organicLandings: {
    path: string;
    kind: "home" | "pornstar" | "tag" | "video" | "search" | "other";
    sessions: number;
    users: number;
    bouncePct: number;
    thin: boolean;
  }[];
  sources: { source: string; sessions: number; users: number; pct: number; isX: boolean }[];
  returning: {
    usersPct: number;
    sessionsPct: number;
    newUsers: number;
    returningUsers: number;
    newSessions: number;
    returningSessions: number;
  };
  geos: { country: string; sessions: number; users: number }[];
  engagement: {
    users: number;
    sessions: number;
    usersPerDay: number;
    sessionsPerDay: number;
    bouncePct: number;
    pageviews: number;
    pagesPerSession: number;
  };
  softPopGate: {
    pass: boolean;
    checks: { id: string; label: string; pass: boolean; detail: string }[];
  };
  scrapeSuggestions: { kind: "search" | "pornstar" | "tag"; label: string; reason: string }[];
  baselines: typeof GROWTH_BASELINES;
  targets: typeof GROWTH_TARGETS;
};

function landingKind(path: string): GrowthInsightsReport["organicLandings"][0]["kind"] {
  if (path === "/" || path === "") return "home";
  if (path.startsWith("/pornstars/") && path !== "/pornstars") return "pornstar";
  if (path === "/pornstars") return "other";
  if (path.startsWith("/tags/")) return "tag";
  if (path.startsWith("/videos/")) return "video";
  if (path.startsWith("/search")) return "search";
  return "other";
}

function isXSource(source: string): boolean {
  const s = source.toLowerCase();
  return s === "t.co" || s === "twitter" || s === "x.com" || s.endsWith(".x.com");
}

async function tagVideoCount(siteId: string, slug: string): Promise<number> {
  return prisma.video.count({
    where: {
      isDeleted: false,
      status: "READY",
      sites: publicOnSite(siteId),
      tags: { some: { tag: { slug } } },
    },
  });
}

async function pornstarVideoCount(siteId: string, slug: string): Promise<number> {
  return prisma.video.count({
    where: {
      isDeleted: false,
      status: "READY",
      sites: publicOnSite(siteId),
      pornstars: { some: { pornstar: { slug } } },
    },
  });
}

async function coverageForSearchTerm(
  siteId: string,
  term: string
): Promise<"have" | "thin" | "missing"> {
  const q = term.trim();
  if (!q) return "missing";
  const count = await prisma.video.count({
    where: {
      isDeleted: false,
      status: "READY",
      sites: publicOnSite(siteId),
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { tags: { some: { tag: { name: { contains: q, mode: "insensitive" } } } } },
        { pornstars: { some: { pornstar: { name: { contains: q, mode: "insensitive" } } } } },
      ],
    },
  });
  if (count === 0) return "missing";
  if (count < 8) return "thin";
  return "have";
}

function buildPreferenceSummary(
  site: GaSiteKey,
  searches: { term: string; events: number }[],
  sources: { source: string; pct: number; isX: boolean }[],
  landings: { kind: string; sessions: number }[]
): string[] {
  const topTerms = searches
    .slice(0, 8)
    .map((s) => s.term)
    .filter(Boolean);
  const hubSessions = landings
    .filter((l) => l.kind === "pornstar" || l.kind === "tag")
    .reduce((a, l) => a + l.sessions, 0);
  const homeSessions = landings.filter((l) => l.kind === "home").reduce((a, l) => a + l.sessions, 0);
  const xPct = sources.filter((s) => s.isX).reduce((a, s) => a + s.pct, 0);
  const lines: string[] = [];
  if (topTerms.length) {
    lines.push(
      site === "fbbtube"
        ? `Demand clusters around: ${topTerms.join(", ")}.`
        : `Demand clusters around: ${topTerms.join(", ")}.`
    );
  }
  if (homeSessions > hubSessions) {
    lines.push("Organic discovery is hub-led after home — strengthen pornstar/tag pages.");
  } else {
    lines.push("Organic hubs (pornstars/tags) already share meaningful landing share.");
  }
  if (site === "fbbtube") {
    lines.push(
      xPct >= 5
        ? `Secondary channel: t.co / X ≈ ${xPct.toFixed(0)}% of sessions.`
        : "X (t.co) share is low this period — keep posting with UTMs."
    );
  } else {
    lines.push("Almost no t.co / X traffic (expected while banned on X).");
  }
  return lines;
}

export async function loadGrowthInsights(
  site: GaSiteKey,
  days: number
): Promise<GrowthInsightsReport> {
  const propertyId = GA_SITES[site].id;
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: "yesterday" }];
  const siteRow = await prisma.site.findUnique({
    where: { slug: site },
    select: { id: true },
  });
  const siteId = siteRow?.id || "";

  const [
    totalsRows,
    searchRows,
    landingRows,
    sourceRows,
    newVsRetRows,
    geoRows,
  ] = await Promise.all([
    runGaReport(propertyId, {
      dateRanges,
      metrics: [
        { name: "totalUsers" },
        { name: "sessions" },
        { name: "screenPageViews" },
        { name: "bounceRate" },
      ],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "searchTerm" }],
      metrics: [{ name: "eventCount" }, { name: "sessions" }],
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
      limit: 40,
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "landingPage" }],
      metrics: [{ name: "sessions" }, { name: "totalUsers" }, { name: "bounceRate" }],
      dimensionFilter: {
        filter: {
          fieldName: "sessionDefaultChannelGroup",
          stringFilter: { value: "Organic Search", matchType: "EXACT" },
        },
      },
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 30,
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "sessionSource" }],
      metrics: [{ name: "sessions" }, { name: "totalUsers" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 20,
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "newVsReturning" }],
      metrics: [{ name: "totalUsers" }, { name: "sessions" }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "country" }],
      metrics: [{ name: "sessions" }, { name: "totalUsers" }],
      orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      limit: 15,
    }),
  ]);

  const totals = totalsRows[0] || {};
  const users = num(totals.totalUsers);
  const sessions = num(totals.sessions);
  const pageviews = num(totals.screenPageViews);
  const bouncePct = +(num(totals.bounceRate) * 100).toFixed(1);

  const rawSearches = searchRows
    .map((r) => ({
      term: (r.searchTerm || "").trim(),
      events: num(r.eventCount),
      sessions: num(r.sessions),
    }))
    .filter((r) => r.term.length > 0)
    .slice(0, 30);

  const searches = await Promise.all(
    rawSearches.map(async (s) => ({
      ...s,
      coverage: siteId ? await coverageForSearchTerm(siteId, s.term) : ("missing" as const),
    }))
  );

  const organicLandings = await Promise.all(
    landingRows.map(async (r) => {
      const path = r.landingPage || "/";
      const kind = landingKind(path);
      let thin = false;
      if (siteId && kind === "pornstar") {
        const slug = path.replace(/^\/pornstars\//, "").split(/[/?#]/)[0] || "";
        if (slug) thin = (await pornstarVideoCount(siteId, slug)) < 8;
      } else if (siteId && kind === "tag") {
        const slug = path.replace(/^\/tags\//, "").split(/[/?#]/)[0] || "";
        if (slug) thin = (await tagVideoCount(siteId, slug)) < 8;
      }
      return {
        path,
        kind,
        sessions: num(r.sessions),
        users: num(r.totalUsers),
        bouncePct: +(num(r.bounceRate) * 100).toFixed(1),
        thin,
      };
    })
  );

  const sourceTotal = sourceRows.reduce((a, r) => a + num(r.sessions), 0) || 1;
  const sources = sourceRows.map((r) => {
    const source = r.sessionSource || "(not set)";
    const sess = num(r.sessions);
    return {
      source,
      sessions: sess,
      users: num(r.totalUsers),
      pct: +((100 * sess) / sourceTotal).toFixed(1),
      isX: isXSource(source),
    };
  });

  let newUsers = 0;
  let returningUsers = 0;
  let newSessions = 0;
  let returningSessions = 0;
  for (const r of newVsRetRows) {
    const label = (r.newVsReturning || "").toLowerCase();
    const u = num(r.totalUsers);
    const s = num(r.sessions);
    if (label === "new") {
      newUsers += u;
      newSessions += s;
    } else if (label === "returning") {
      returningUsers += u;
      returningSessions += s;
    }
  }
  const usersSum = newUsers + returningUsers || 1;
  const sessionsSum = newSessions + returningSessions || 1;
  const returning = {
    usersPct: +((100 * returningUsers) / usersSum).toFixed(1),
    sessionsPct: +((100 * returningSessions) / sessionsSum).toFixed(1),
    newUsers,
    returningUsers,
    newSessions,
    returningSessions,
  };

  const geos = geoRows.map((r) => ({
    country: r.country || "(not set)",
    sessions: num(r.sessions),
    users: num(r.totalUsers),
  }));

  const baselineBounce =
    site === "fbbtube"
      ? GROWTH_BASELINES.sites.fbbtube.bouncePct
      : GROWTH_BASELINES.sites.pisster.bouncePct;

  const checks: GrowthInsightsReport["softPopGate"]["checks"] = [];
  if (site === "fbbtube") {
    checks.push({
      id: "returning_users",
      label: `Returning users ≥ ${SOFT_POP_GATE.fbbtubeReturningUsersPctMin}%`,
      pass: returning.usersPct >= SOFT_POP_GATE.fbbtubeReturningUsersPctMin,
      detail: `${returning.usersPct}% (baseline ${GROWTH_BASELINES.sites.fbbtube.returningUsersPct}%)`,
    });
    checks.push({
      id: "returning_sessions",
      label: `Returning sessions ≥ ${SOFT_POP_GATE.fbbtubeReturningSessionsPctMin}%`,
      pass: returning.sessionsPct >= SOFT_POP_GATE.fbbtubeReturningSessionsPctMin,
      detail: `${returning.sessionsPct}% (baseline ${GROWTH_BASELINES.sites.fbbtube.returningSessionsPct}%)`,
    });
  } else {
    checks.push({
      id: "returning_users",
      label: "Returning users holding (pisster — informational)",
      pass: returning.usersPct >= GROWTH_BASELINES.sites.pisster.returningUsersPct - 2,
      detail: `${returning.usersPct}% (baseline ${GROWTH_BASELINES.sites.pisster.returningUsersPct}%)`,
    });
  }
  checks.push({
    id: "bounce",
    label: `Bounce not worse than +${SOFT_POP_GATE.bounceIncreasePpMax} pp vs plan baseline`,
    pass: bouncePct <= baselineBounce + SOFT_POP_GATE.bounceIncreasePpMax,
    detail: `${bouncePct}% vs baseline ${baselineBounce}%`,
  });
  const usersPerDay = +(users / Math.max(1, days)).toFixed(1);
  checks.push({
    id: "traffic",
    label: "Users/day at or above plan baseline (~620 both sites — per-site check)",
    pass: usersPerDay >= (site === "fbbtube" ? 250 : 300),
    detail: `${usersPerDay} users/day over ${days}d`,
  });

  const softPopGate = {
    pass: checks.every((c) => c.pass),
    checks,
  };

  const scrapeSuggestions: GrowthInsightsReport["scrapeSuggestions"] = [];
  for (const s of searches.filter((x) => x.coverage !== "have").slice(0, 12)) {
    scrapeSuggestions.push({
      kind: "search",
      label: s.term,
      reason: s.coverage === "missing" ? "No matching videos" : "Thin coverage (<8 videos)",
    });
  }
  for (const l of organicLandings.filter((x) => x.thin).slice(0, 8)) {
    scrapeSuggestions.push({
      kind: l.kind === "tag" ? "tag" : "pornstar",
      label: l.path,
      reason: "Organic landing with thin catalog",
    });
  }

  return {
    site,
    label: GA_SITES[site].label,
    days,
    preferenceSummary: buildPreferenceSummary(site, searches, sources, organicLandings),
    searches,
    organicLandings,
    sources,
    returning,
    geos,
    engagement: {
      users,
      sessions,
      usersPerDay,
      sessionsPerDay: +(sessions / Math.max(1, days)).toFixed(1),
      bouncePct,
      pageviews,
      pagesPerSession: sessions ? +(pageviews / sessions).toFixed(2) : 0,
    },
    softPopGate,
    scrapeSuggestions,
    baselines: GROWTH_BASELINES,
    targets: GROWTH_TARGETS,
  };
}

export function parseGrowthQuery(siteRaw?: string, daysRaw?: string) {
  const site: GaSiteKey = siteRaw === "fbbtube" ? "fbbtube" : "pisster";
  const days = daysRaw === "28" || daysRaw === "90" ? Number(daysRaw) : 7;
  return { site, days };
}

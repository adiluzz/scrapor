import { GA_SITES, type GaSiteKey, runGaReport, type GaRow } from "@/lib/ga-data";

const PAGE_EVENTS = [
  "video_play",
  "video_engaged",
  "video_complete",
  "video_seek",
  "video_skip",
  "preroll_shown",
  "preroll_skip",
  "preroll_complete",
  "playback_error",
  "app_error",
] as const;

export type AnalyticsReport = {
  site: GaSiteKey;
  label: string;
  days: number;
  totals: { users: number; newUsers: number; sessions: number };
  countries: { country: string; users: number; sessions: number }[];
  flow: { key: string; label: string; users: number }[];
  searches: { term: string; events: number; users: number }[];
  preroll: { event: string; label: string; events: number; users: number }[];
  devices: { device: string; users: number }[];
  slots: { filled: number; empty: number };
  previewUsers: number;
  playUsers: number;
  watchers: {
    atLeastOne: number;
    moreThanOne: number;
    good: number;
    progressUsers: number;
  };
  watcherCountries: { country: string; watchers: number; good: number }[];
  watcherSources: { source: string; medium: string; watchers: number; good: number }[];
  pages: {
    path: string;
    users: number;
    events: Record<string, number>;
  }[];
  pageTotals: { users: number; events: Record<string, number> };
  pornstars: { slug: string; users: number; events: number }[];
  videoClicks: { slug: string; list: string; users: number; events: number }[];
  errorStages: { stage: string; events: number; users: number }[];
  playbackErrors: { events: number; users: number };
  appErrors: { events: number; users: number };
};

function num(value: string | undefined): number {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

function eventMap(rows: GaRow[]) {
  const map = new Map<string, { events: number; users: number }>();
  for (const row of rows) {
    map.set(row.eventName, { events: num(row.eventCount), users: num(row.totalUsers) });
  }
  return map;
}

function usersOf(map: Map<string, { events: number; users: number }>, name: string) {
  return map.get(name)?.users || 0;
}

function eventsOf(map: Map<string, { events: number; users: number }>, name: string) {
  return map.get(name)?.events || 0;
}

export function parseAnalyticsQuery(siteRaw: string | undefined, daysRaw: string | undefined) {
  const site: GaSiteKey = siteRaw === "fbbtube" ? "fbbtube" : "pisster";
  const days = daysRaw === "7" || daysRaw === "90" ? Number(daysRaw) : 28;
  return { site, days };
}

export async function loadAnalytics(site: GaSiteKey, days: number): Promise<AnalyticsReport> {
  const propertyId = GA_SITES[site].id;
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: "today" }];
  const userMetrics = [{ name: "eventCount" }, { name: "totalUsers" }];

  const [
    totalsRows,
    eventRows,
    countryRows,
    deviceRows,
    searchRows,
    pageRows,
    watchCountries,
    goodCountries,
    watchSources,
    goodSources,
    pornstarRows,
    clickRows,
    stageRows,
    searchUsersRows,
  ] = await Promise.all([
    runGaReport(propertyId, {
      dateRanges,
      metrics: [{ name: "totalUsers" }, { name: "newUsers" }, { name: "sessions" }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "eventName" }],
      metrics: userMetrics,
      limit: 50,
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "country" }],
      metrics: [{ name: "totalUsers" }, { name: "sessions" }],
      limit: 20,
      orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "deviceCategory" }],
      metrics: [{ name: "totalUsers" }],
      orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "searchTerm" }],
      metrics: userMetrics,
      dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: "view_search_results" } } },
      limit: 15,
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "pagePath" }, { name: "eventName" }],
      metrics: userMetrics,
      dimensionFilter: {
        filter: { fieldName: "eventName", inListFilter: { values: [...PAGE_EVENTS] } },
      },
      limit: 2500,
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "country" }],
      metrics: [{ name: "totalUsers" }],
      dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: "video_play" } } },
      limit: 12,
      orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "country" }],
      metrics: [{ name: "totalUsers" }],
      dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: "video_engaged" } } },
      limit: 12,
      orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "sessionSource" }, { name: "sessionMedium" }],
      metrics: [{ name: "totalUsers" }],
      dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: "video_play" } } },
      limit: 12,
      orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "sessionSource" }, { name: "sessionMedium" }],
      metrics: [{ name: "totalUsers" }],
      dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: "video_engaged" } } },
      limit: 12,
      orderBys: [{ metric: { metricName: "totalUsers" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "customEvent:pornstar_slug" }],
      metrics: userMetrics,
      dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: "pornstar_search" } } },
      limit: 15,
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "customEvent:video_slug" }, { name: "customEvent:list_name" }],
      metrics: userMetrics,
      dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: "video_select" } } },
      limit: 15,
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      dimensions: [{ name: "customEvent:stage" }],
      metrics: userMetrics,
      dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: "playback_error" } } },
      limit: 10,
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
    }),
    runGaReport(propertyId, {
      dateRanges,
      metrics: [{ name: "totalUsers" }],
      dimensionFilter: {
        filter: { fieldName: "eventName", inListFilter: { values: ["search", "view_search_results"] } },
      },
    }),
  ]);

  const events = eventMap(eventRows);
  const totals = totalsRows[0] || {};
  const pages = pivotPages(pageRows);
  const pageTotals = {
    users: usersOf(events, "video_play"),
    events: Object.fromEntries(PAGE_EVENTS.map((name) => [name, eventsOf(events, name)])),
  };

  const goodByCountry = new Map(goodCountries.map((row) => [row.country, num(row.totalUsers)]));
  const goodBySource = new Map(
    goodSources.map((row) => [`${row.sessionSource}|${row.sessionMedium}`, num(row.totalUsers)])
  );

  return {
    site,
    label: GA_SITES[site].label,
    days,
    totals: {
      users: num(totals.totalUsers),
      newUsers: num(totals.newUsers),
      sessions: num(totals.sessions),
    },
    countries: countryRows.map((row) => ({
      country: row.country || "(not set)",
      users: num(row.totalUsers),
      sessions: num(row.sessions),
    })),
    flow: [
      { key: "land", label: "Landed", users: usersOf(events, "page_view") },
      {
        key: "search",
        label: "Searched",
        users: num(searchUsersRows[0]?.totalUsers),
      },
      { key: "pornstar", label: "Pornstar", users: usersOf(events, "pornstar_search") },
      { key: "click", label: "Clicked a video", users: usersOf(events, "video_select") },
      { key: "play", label: "Pressed play", users: usersOf(events, "video_play") },
      { key: "engaged", label: "Reached halfway", users: usersOf(events, "video_engaged") },
      { key: "complete", label: "Finished", users: usersOf(events, "video_complete") },
    ],
    searches: searchRows
      .filter((row) => row.searchTerm && row.searchTerm !== "(not set)")
      .map((row) => ({ term: row.searchTerm, events: num(row.eventCount), users: num(row.totalUsers) })),
    preroll: [
      ["preroll_shown", "Shown"],
      ["preroll_skip", "Skipped"],
      ["preroll_complete", "Finished"],
      ["preroll_empty", "No ad"],
      ["preroll_error", "Error"],
    ].map(([event, label]) => ({
      event,
      label,
      events: eventsOf(events, event),
      users: usersOf(events, event),
    })),
    devices: deviceRows.map((row) => ({ device: row.deviceCategory || "(not set)", users: num(row.totalUsers) })),
    slots: { filled: eventsOf(events, "slot_filled"), empty: eventsOf(events, "slot_empty") },
    previewUsers: usersOf(events, "video_preview_start"),
    playUsers: usersOf(events, "video_play"),
    watchers: {
      atLeastOne: usersOf(events, "video_play"),
      moreThanOne: usersOf(events, "video_play_again"),
      good: usersOf(events, "video_engaged"),
      progressUsers: usersOf(events, "video_progress"),
    },
    watcherCountries: watchCountries.map((row) => ({
      country: row.country || "(not set)",
      watchers: num(row.totalUsers),
      good: goodByCountry.get(row.country) || 0,
    })),
    watcherSources: watchSources.map((row) => ({
      source: row.sessionSource || "(not set)",
      medium: row.sessionMedium || "(not set)",
      watchers: num(row.totalUsers),
      good: goodBySource.get(`${row.sessionSource}|${row.sessionMedium}`) || 0,
    })),
    pages,
    pageTotals,
    pornstars: pornstarRows.map((row) => ({
      slug: row["customEvent:pornstar_slug"] || "(not set)",
      users: num(row.totalUsers),
      events: num(row.eventCount),
    })),
    videoClicks: clickRows.map((row) => ({
      slug: row["customEvent:video_slug"] || "(not set)",
      list: row["customEvent:list_name"] || "",
      users: num(row.totalUsers),
      events: num(row.eventCount),
    })),
    errorStages: stageRows.map((row) => ({
      stage: row["customEvent:stage"] || "(not set)",
      events: num(row.eventCount),
      users: num(row.totalUsers),
    })),
    playbackErrors: { events: eventsOf(events, "playback_error"), users: usersOf(events, "playback_error") },
    appErrors: { events: eventsOf(events, "app_error"), users: usersOf(events, "app_error") },
  };
}

function pivotPages(rows: GaRow[]) {
  const byPath = new Map<string, { path: string; users: number; events: Record<string, number> }>();
  for (const row of rows) {
    const path = row.pagePath || "(not set)";
    const name = row.eventName;
    if (!PAGE_EVENTS.includes(name as (typeof PAGE_EVENTS)[number])) continue;
    const entry = byPath.get(path) || { path, users: 0, events: {} };
    entry.events[name] = (entry.events[name] || 0) + num(row.eventCount);
    if (name === "video_play") entry.users = Math.max(entry.users, num(row.totalUsers));
    byPath.set(path, entry);
  }
  return [...byPath.values()].sort((a, b) => b.users - a.users || b.events.video_play - a.events.video_play).slice(0, 25);
}

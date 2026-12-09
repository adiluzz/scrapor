import Link from "next/link";
import { CompareBars, Donut, Funnel, HBars, Meter } from "@/components/admin/AnalyticsCharts";
import { loadAnalytics, parseAnalyticsQuery, type AnalyticsReport } from "@/lib/ga-admin-report";

export const dynamic = "force-dynamic";

const PAGE_COLUMNS = [
  ["video_play", "Play"],
  ["video_engaged", "Halfway"],
  ["video_complete", "Finished"],
  ["video_seek", "Seek"],
  ["video_skip", "Skip"],
  ["preroll_shown", "Preroll"],
  ["preroll_skip", "Preroll skip"],
  ["preroll_complete", "Preroll done"],
  ["playback_error", "Playback error"],
  ["app_error", "Page error"],
] as const;

function n(value: number) {
  return value.toLocaleString();
}

function href(site: string, days: number) {
  return `/admin/analytics?site=${site}&days=${days}`;
}

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string; days?: string }>;
}) {
  const sp = await searchParams;
  const { site, days } = parseAnalyticsQuery(sp.site, sp.days);
  let report: AnalyticsReport | null = null;
  let error = "";
  try {
    report = await loadAnalytics(site, days);
  } catch (err) {
    error = err instanceof Error ? err.message : "Analytics request failed";
  }

  const eventTotals = Object.fromEntries(PAGE_COLUMNS.map(([key]) => [key, 0]));
  for (const page of report?.pages || []) {
    for (const [key] of PAGE_COLUMNS) eventTotals[key] += page.events[key] || 0;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">Analytics</h1>
          <p className="mt-1 text-sm text-zinc-400">Visitors who accepted analytics. Last {days} days.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {(["pisster", "fbbtube"] as const).map((key) => (
            <Link
              key={key}
              href={href(key, days)}
              className={`rounded-lg px-3 py-1.5 ${site === key ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800 text-zinc-300"}`}
            >
              {key === "pisster" ? "Pisster" : "Fbbtube"}
            </Link>
          ))}
          {[7, 28, 90].map((value) => (
            <Link
              key={value}
              href={href(site, value)}
              className={`rounded-lg px-3 py-1.5 ${days === value ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800 text-zinc-300"}`}
            >
              {value}d
            </Link>
          ))}
        </div>
      </div>

      {error ? (
        <p className="rounded-xl border border-red-900 bg-red-950/40 p-4 text-sm text-red-200">{error}</p>
      ) : null}

      {report ? (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Visitors" value={n(report.totals.users)} />
            <Stat label="New visitors" value={n(report.totals.newUsers)} />
            <Stat label="Sessions" value={n(report.totals.sessions)} />
            <Stat label="Pressed play" value={n(report.watchers.atLeastOne)} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <HBars
              title="Visitors"
              caption="People who accepted analytics."
              rows={[
                { label: "Visitors", value: report.totals.users },
                { label: "New visitors", value: report.totals.newUsers },
                { label: "Sessions", value: report.totals.sessions },
              ]}
            />
            <HBars
              title="Who watched"
              caption="More than one video counts people who started a later video in the same tab. Good viewers reached halfway."
              rows={[
                { label: "At least one video", value: report.watchers.atLeastOne },
                { label: "More than one video", value: report.watchers.moreThanOne },
                { label: "Good viewers", value: report.watchers.good },
                { label: "Reached any progress mark", value: report.watchers.progressUsers },
              ]}
              barClass="bg-sky-400"
            />
            <Meter
              title="Good share of plays"
              caption="People who reached halfway, out of people who pressed play."
              value={report.watchers.good}
              total={report.watchers.atLeastOne}
              label="people who pressed play"
            />
            <HBars
              title="Preview and play"
              caption="Hover preview is desktop only. Pressed play is the full player."
              rows={[
                { label: "Hovered a preview", value: report.previewUsers },
                { label: "Pressed play", value: report.playUsers },
              ]}
              barClass="bg-amber-400"
            />
          </div>

          <Funnel steps={report.flow.map((step) => ({ label: step.label, users: step.users }))} />

          <HBars
            title="Top pages by people who pressed play"
            caption="A watch URL. The table under this lists every event on those pages."
            rows={report.pages.slice(0, 12).map((page) => ({ label: page.path, value: page.users }))}
            barClass="bg-emerald-400"
          />

          <section>
            <h2 className="mb-1 text-lg font-semibold text-white">Top pages</h2>
            <p className="mb-3 text-xs text-zinc-500">
              Event columns add up the rows. The users total is distinct people who pressed play, not a sum of pages.
            </p>
            <div className="overflow-x-auto rounded-xl border border-zinc-800">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-zinc-900 text-xs text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Page</th>
                    <th className="px-3 py-2 font-medium">Users</th>
                    {PAGE_COLUMNS.map(([, label]) => (
                      <th key={label} className="px-3 py-2 font-medium">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.pages.length === 0 ? (
                    <tr>
                      <td className="px-3 py-4 text-zinc-500" colSpan={PAGE_COLUMNS.length + 2}>No watch pages in this range.</td>
                    </tr>
                  ) : (
                    report.pages.map((page) => (
                      <tr key={page.path} className="border-t border-zinc-800">
                        <td className="max-w-xs truncate px-3 py-2 text-zinc-200">{page.path}</td>
                        <td className="px-3 py-2">{n(page.users)}</td>
                        {PAGE_COLUMNS.map(([key]) => (
                          <td key={key} className="px-3 py-2 text-zinc-300">{n(page.events[key] || 0)}</td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="border-t border-zinc-700 bg-zinc-900 font-medium text-white">
                  <tr>
                    <td className="px-3 py-2">Totals</td>
                    <td className="px-3 py-2">{n(report.pageTotals.users)}</td>
                    {PAGE_COLUMNS.map(([key]) => (
                      <td key={key} className="px-3 py-2">{n(eventTotals[key] || 0)}</td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <CompareBars
              title="Where watchers come from"
              caption="People who pressed play, and how many of them reached halfway."
              aLabel="Watched"
              bLabel="Good"
              rows={report.watcherCountries.map((row) => ({ label: row.country, a: row.watchers, b: row.good }))}
            />
            <CompareBars
              title="Traffic source"
              caption="Session source and medium for people who pressed play."
              aLabel="Watched"
              bLabel="Good"
              rows={report.watcherSources.map((row) => ({
                label: `${row.source} / ${row.medium}`,
                a: row.watchers,
                b: row.good,
              }))}
            />
            <HBars
              title="Countries"
              caption="All visitors, not only people who pressed play."
              rows={report.countries.map((row) => ({ label: row.country, value: row.users }))}
            />
            <HBars
              title="Searches"
              caption="Terms from the search results event."
              rows={report.searches.map((row) => ({ label: row.term, value: row.users }))}
              barClass="bg-amber-400"
            />
            <HBars
              title="Preroll"
              caption="Shown, skipped, finished, empty, and error. Skip and finish are separate outcomes."
              rows={report.preroll.map((row) => ({ label: row.label, value: row.users }))}
              barClass="bg-emerald-400"
            />
            <Donut
              title="Devices"
              caption="Visitors by device."
              parts={report.devices.map((row, index) => ({
                label: row.device,
                value: row.users,
                color: ["#e4e4e7", "#38bdf8", "#fbbf24", "#34d399"][index % 4],
              }))}
            />
            <HBars
              title="Ad slots"
              caption="Filled against empty."
              rows={[
                { label: "Filled", value: report.slots.filled },
                { label: "Empty", value: report.slots.empty },
              ]}
              barClass="bg-rose-400"
            />
            <HBars
              title="Errors"
              caption="Playback errors come from the player. Page errors are uncaught browser and render errors."
              rows={[
                { label: "Playback errors", value: report.playbackErrors.users },
                { label: "Page errors", value: report.appErrors.users },
              ]}
              barClass="bg-rose-400"
            />
          </div>

          <div className="grid gap-8 lg:grid-cols-2">
            <SimpleTable
              title="Where watchers come from"
              headers={["Country", "Watched", "Good"]}
              rows={report.watcherCountries.map((row) => [row.country, n(row.watchers), n(row.good)])}
            />
            <SimpleTable
              title="Traffic source"
              headers={["Source", "Medium", "Watched", "Good"]}
              rows={report.watcherSources.map((row) => [row.source, row.medium, n(row.watchers), n(row.good)])}
            />
            <SimpleTable
              title="Countries"
              headers={["Country", "Visitors", "Sessions"]}
              rows={report.countries.map((row) => [row.country, n(row.users), n(row.sessions)])}
            />
            <SimpleTable
              title="Searches"
              headers={["Term", "Events", "People"]}
              rows={report.searches.map((row) => [row.term, n(row.events), n(row.users)])}
            />
            <SimpleTable
              title="Preroll"
              headers={["Outcome", "Events", "People"]}
              rows={report.preroll.map((row) => [row.label, n(row.events), n(row.users)])}
            />
            <SimpleTable
              title="Devices"
              headers={["Device", "Visitors"]}
              rows={report.devices.map((row) => [row.device, n(row.users)])}
            />
          </div>

          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Ad slots filled" value={n(report.slots.filled)} />
            <Stat label="Ad slots empty" value={n(report.slots.empty)} />
            <Stat label="Playback errors" value={n(report.playbackErrors.events)} hint={`${n(report.playbackErrors.users)} people`} />
            <Stat label="Page errors" value={n(report.appErrors.events)} hint={`${n(report.appErrors.users)} people`} />
          </section>

          {report.pornstars.length > 0 ? (
            <SimpleTable
              title="Pornstars searched"
              headers={["Slug", "Events", "People"]}
              rows={report.pornstars.map((row) => [row.slug, n(row.events), n(row.users)])}
            />
          ) : null}
          {report.videoClicks.length > 0 ? (
            <SimpleTable
              title="Videos clicked"
              headers={["Video", "List", "Events", "People"]}
              rows={report.videoClicks.map((row) => [row.slug, row.list, n(row.events), n(row.users)])}
            />
          ) : null}
          {report.errorStages.length > 0 ? (
            <SimpleTable
              title="Playback error stage"
              headers={["Stage", "Events", "People"]}
              rows={report.errorStages.map((row) => [row.stage, n(row.events), n(row.users)])}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
      <div className="text-2xl font-bold text-white">{value}</div>
      <div className="mt-1 text-sm text-zinc-400">{label}</div>
      {hint ? <div className="text-xs text-zinc-500">{hint}</div> : null}
    </div>
  );
}

function SimpleTable({ title, headers, rows }: { title: string; headers: string[]; rows: string[][] }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold text-white">{title}</h2>
      <div className="overflow-x-auto rounded-xl border border-zinc-800">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-900 text-xs text-zinc-400">
            <tr>
              {headers.map((header) => (
                <th key={header} className="px-3 py-2 font-medium">{header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td className="px-3 py-4 text-zinc-500" colSpan={headers.length}>No data in this range.</td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr key={`${row[0]}-${index}`} className="border-t border-zinc-800">
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex} className="px-3 py-2 text-zinc-200">{cell}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

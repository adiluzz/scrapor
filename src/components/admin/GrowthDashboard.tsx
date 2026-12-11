"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { GrowthInsightsReport } from "@/lib/growth-insights";

function n(v: number) {
  return v.toLocaleString();
}

export default function GrowthDashboard({
  initialSite,
  initialDays,
}: {
  initialSite: "pisster" | "fbbtube";
  initialDays: number;
}) {
  const [site, setSite] = useState(initialSite);
  const [days, setDays] = useState(initialDays);
  const [report, setReport] = useState<GrowthInsightsReport | null>(null);
  const [error, setError] = useState("");
  const [queueLen, setQueueLen] = useState(0);
  const [enrichStatus, setEnrichStatus] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [enriching, setEnriching] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/growth?site=${site}&days=${days}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load");
      setReport(data.report);
      setError(data.error || "");
      setQueueLen(data.queueLen || 0);
      setEnrichStatus(data.enrichStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [site, days]);

  useEffect(() => {
    void load();
  }, [load]);

  async function startEnrichAll(force = false) {
    setEnriching(true);
    try {
      const res = await fetch("/api/admin/pornstars/enrich-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Enrich failed");
        return;
      }
      setEnrichStatus(data.status);
      setQueueLen(data.enqueued || 0);
      alert(data.status?.message || `Queued ${data.enqueued}`);
      void load();
    } finally {
      setEnriching(false);
    }
  }

  const b = report?.baselines;
  const t = report?.targets;
  const e = report?.engagement;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-white sm:text-2xl">Growth & Audience Insights</h1>
          <p className="mt-1 max-w-2xl text-sm text-zinc-400">
            Preference insights, scrape suggestions (manual only), soft-pop gate, and TPDB enrich
            progress. Open this weekly instead of relying on chat reminders.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {(["pisster", "fbbtube"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setSite(key)}
              className={`rounded-lg px-3 py-1.5 ${
                site === key ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800 text-zinc-300"
              }`}
            >
              {key}
            </button>
          ))}
          {[7, 28].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`rounded-lg px-3 py-1.5 ${
                days === d ? "bg-zinc-100 text-zinc-950" : "bg-zinc-800 text-zinc-300"
              }`}
            >
              {d}d
            </button>
          ))}
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg bg-zinc-800 px-3 py-1.5 text-zinc-300"
          >
            Refresh
          </button>
        </div>
      </div>

      {loading && <p className="text-sm text-zinc-500">Loading GA…</p>}
      {error && !report && (
        <p className="rounded-lg border border-amber-800/50 bg-amber-950/30 px-3 py-2 text-sm text-amber-200">
          {error}
        </p>
      )}

      {report && (
        <>
          {/* Preference summary */}
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
              Preference summary
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-zinc-200">
              {report.preferenceSummary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>

          {/* Growth scorecard + soft-pop gate */}
          <section className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                Live vs plan baselines
              </h2>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <dt className="text-zinc-500">Users/day</dt>
                <dd className="text-zinc-100">
                  {e?.usersPerDay}{" "}
                  <span className="text-zinc-500">
                    (target M1 {t?.m1.usersPerDay}, baseline both ~{b?.usersPerDayBoth})
                  </span>
                </dd>
                <dt className="text-zinc-500">Bounce</dt>
                <dd className="text-zinc-100">{e?.bouncePct}%</dd>
                <dt className="text-zinc-500">Returning users</dt>
                <dd className="text-zinc-100">{report.returning.usersPct}%</dd>
                <dt className="text-zinc-500">Returning sessions</dt>
                <dd className="text-zinc-100">{report.returning.sessionsPct}%</dd>
                <dt className="text-zinc-500">Pages/session</dt>
                <dd className="text-zinc-100">{e?.pagesPerSession}</dd>
                <dt className="text-zinc-500">Burn estimate</dt>
                <dd className="text-zinc-100">
                  ~${b?.burnUsdMo}/mo (CDN ${b?.cdnUsdMo} + S3 ~${b?.s3UsdMoEst})
                </dd>
              </dl>
              <p className="mt-3 text-xs text-zinc-500">
                Month targets: M1 {t?.m1.usersPerDay} users/day · M3 {t?.m3.usersPerDay} · M6{" "}
                {t?.m6.usersPerDay}. Soft pops stay off until gate PASSes.
              </p>
            </div>

            <div
              className={`rounded-xl border p-4 ${
                report.softPopGate.pass
                  ? "border-emerald-800/60 bg-emerald-950/20"
                  : "border-zinc-800 bg-zinc-900/40"
              }`}
            >
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                Soft-pop gate ·{" "}
                <span className={report.softPopGate.pass ? "text-emerald-400" : "text-amber-400"}>
                  {report.softPopGate.pass ? "PASS" : "FAIL"}
                </span>
              </h2>
              <ul className="mt-3 space-y-2 text-sm">
                {report.softPopGate.checks.map((c) => (
                  <li key={c.id} className="flex gap-2">
                    <span className={c.pass ? "text-emerald-400" : "text-amber-400"}>
                      {c.pass ? "PASS" : "FAIL"}
                    </span>
                    <span>
                      <span className="text-zinc-200">{c.label}</span>
                      <span className="block text-xs text-zinc-500">{c.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-zinc-500">
                Enable soft pops only when this shows PASS (and ideally for 2 stable weeks). Do not
                turn on aggressive multi-pop.
              </p>
            </div>
          </section>

          {/* Enrich all */}
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                  Pornstar TPDB enrich-all
                </h2>
                <p className="mt-1 text-xs text-zinc-500">
                  Queues all stars needing profile/image sync. Worker runs one at a time with delay.
                  Queue depth: {queueLen}
                  {enrichStatus?.message ? ` · ${String(enrichStatus.message)}` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={enriching}
                  onClick={() => void startEnrichAll(false)}
                  className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
                >
                  {enriching ? "Queueing…" : "Enrich missing / stale"}
                </button>
                <button
                  type="button"
                  disabled={enriching}
                  onClick={() => {
                    if (confirm("Re-enqueue ALL pornstars (force)?")) void startEnrichAll(true);
                  }}
                  className="rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300 disabled:opacity-40"
                >
                  Force all
                </button>
                <Link
                  href="/admin/pornstars"
                  className="rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300"
                >
                  Pornstars
                </Link>
                <Link
                  href="/admin/tags"
                  className="rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300"
                >
                  Tags
                </Link>
              </div>
            </div>
          </section>

          {/* Scrape suggestions */}
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
              Scrape suggestions (manual only)
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              No automatic scrape runs. Use{" "}
              <Link href="/admin/scrape-runs" className="text-brand-400 hover:underline">
                Scrape runs
              </Link>{" "}
              yourself.
            </p>
            <ul className="mt-3 divide-y divide-zinc-800 text-sm">
              {report.scrapeSuggestions.length === 0 && (
                <li className="py-2 text-zinc-500">No thin gaps in this sample.</li>
              )}
              {report.scrapeSuggestions.map((s) => (
                <li key={`${s.kind}-${s.label}`} className="flex justify-between gap-3 py-2">
                  <span className="text-zinc-200">
                    <span className="text-xs uppercase text-zinc-500">{s.kind}</span> {s.label}
                  </span>
                  <span className="text-xs text-zinc-500">{s.reason}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Searches */}
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
              On-site searches
            </h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-zinc-500">
                  <tr>
                    <th className="py-1 pr-3">Term</th>
                    <th className="py-1 pr-3">Events</th>
                    <th className="py-1 pr-3">Sessions</th>
                    <th className="py-1">Coverage</th>
                  </tr>
                </thead>
                <tbody>
                  {report.searches.map((s) => (
                    <tr key={s.term} className="border-t border-zinc-800">
                      <td className="py-1.5 pr-3 text-zinc-200">{s.term}</td>
                      <td className="py-1.5 pr-3 text-zinc-400">{n(s.events)}</td>
                      <td className="py-1.5 pr-3 text-zinc-400">{n(s.sessions)}</td>
                      <td
                        className={`py-1.5 text-xs ${
                          s.coverage === "have"
                            ? "text-emerald-400"
                            : s.coverage === "thin"
                              ? "text-amber-400"
                              : "text-rose-400"
                        }`}
                      >
                        {s.coverage}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Organic landings + sources + geo */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                Organic landings
              </h2>
              <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto text-sm">
                {report.organicLandings.map((l) => (
                  <li key={l.path} className="flex justify-between gap-2">
                    <span className="truncate text-zinc-200">
                      {l.thin ? (
                        <span className="mr-1 text-xs text-amber-400">thin</span>
                      ) : null}
                      <span className="text-xs text-zinc-500">{l.kind}</span> {l.path}
                    </span>
                    <span className="shrink-0 text-zinc-500">
                      {n(l.sessions)} · {l.bouncePct}%
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
                Sources
              </h2>
              <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto text-sm">
                {report.sources.map((s) => (
                  <li key={s.source} className="flex justify-between gap-2">
                    <span className="text-zinc-200">
                      {s.isX ? <span className="text-brand-400">X </span> : null}
                      {s.source}
                    </span>
                    <span className="text-zinc-500">
                      {n(s.sessions)} ({s.pct}%)
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400">
              Top countries
            </h2>
            <ul className="mt-3 grid gap-1 sm:grid-cols-2 lg:grid-cols-3 text-sm">
              {report.geos.map((g) => (
                <li key={g.country} className="flex justify-between gap-2 text-zinc-300">
                  <span>{g.country}</span>
                  <span className="text-zinc-500">{n(g.sessions)}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

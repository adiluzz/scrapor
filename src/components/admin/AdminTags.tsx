"use client";

import { useCallback, useEffect, useState } from "react";

type TagRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  videoCount: number;
  site: { id: string; name: string; slug: string };
};

export default function AdminTags({
  initialTags,
  initialTotal,
  sites,
  pageSize = 50,
}: {
  initialTags: TagRow[];
  initialTotal: number;
  sites: { id: string; name: string; slug: string }[];
  pageSize?: number;
}) {
  const [q, setQ] = useState("");
  const [siteId, setSiteId] = useState("");
  const [missingDesc, setMissingDesc] = useState(false);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(initialTags);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const load = useCallback(
    async (query: string, pageNum: number, site: string, missing: boolean) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          limit: String(pageSize),
          page: String(pageNum),
        });
        if (query.trim()) params.set("q", query.trim());
        if (site) params.set("siteId", site);
        if (missing) params.set("missingDesc", "1");
        const res = await fetch(`/api/admin/tags?${params}`);
        const data = await res.json();
        if (res.ok) {
          setRows(data.tags ?? []);
          setTotal(typeof data.total === "number" ? data.total : 0);
          setDrafts({});
        }
      } finally {
        setLoading(false);
      }
    },
    [pageSize]
  );

  useEffect(() => {
    if (!ready) {
      setReady(true);
      return;
    }
    const t = setTimeout(() => void load(q, page, siteId, missingDesc), 300);
    return () => clearTimeout(t);
  }, [q, page, siteId, missingDesc, load, ready]);

  async function save(id: string) {
    const description = drafts[id];
    if (description === undefined) return;
    setSavingId(id);
    try {
      const res = await fetch("/api/admin/tags", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, description }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Save failed");
        return;
      }
      setRows((prev) =>
        prev.map((r) => (r.id === id ? { ...r, description: data.tag.description } : r))
      );
      setDrafts((d) => {
        const next = { ...d };
        delete next[id];
        return next;
      });
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Filter tags…"
          className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
        />
        <select
          value={siteId}
          onChange={(e) => {
            setSiteId(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white"
        >
          <option value="">All sites</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input
            type="checkbox"
            checked={missingDesc}
            onChange={(e) => {
              setMissingDesc(e.target.checked);
              setPage(1);
            }}
          />
          Missing description
        </label>
        <p className="text-xs text-zinc-500">{loading ? "Loading…" : `${total} tags`}</p>
      </div>

      <div className="space-y-4">
        {rows.map((tag) => {
          const draft = drafts[tag.id];
          const value = draft !== undefined ? draft : tag.description || "";
          const dirty = draft !== undefined && draft !== (tag.description || "");
          return (
            <div
              key={tag.id}
              className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4"
            >
              <div className="mb-2 flex flex-wrap items-baseline gap-2">
                <h2 className="font-medium text-white">{tag.name}</h2>
                <span className="text-xs text-zinc-500">/{tag.slug}</span>
                <span className="text-xs text-zinc-500">{tag.site.name}</span>
                <span className="text-xs text-zinc-500">{tag.videoCount} videos</span>
              </div>
              <textarea
                value={value}
                onChange={(e) =>
                  setDrafts((d) => ({ ...d, [tag.id]: e.target.value }))
                }
                rows={3}
                placeholder="2–4 sentence SEO hub description for this tag page…"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200"
              />
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  disabled={!dirty || savingId === tag.id}
                  onClick={() => void save(tag.id)}
                  className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
                >
                  {savingId === tag.id ? "Saving…" : "Save description"}
                </button>
              </div>
            </div>
          );
        })}
        {rows.length === 0 && (
          <p className="py-12 text-center text-sm text-zinc-500">No tags found.</p>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded bg-zinc-800 px-3 py-1.5 text-zinc-300 disabled:opacity-40"
          >
            Prev
          </button>
          <span className="text-zinc-500">
            Page {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded bg-zinc-800 px-3 py-1.5 text-zinc-300 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

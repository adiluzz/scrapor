"use client";

import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { VideoCardData } from "@/lib/queries";
import { trackGaEvent } from "@/lib/ad-events";
import VideoCardPreview from "@/components/site/VideoCardPreview";
import AdTile from "@/components/ads/AdTile";
import HouseAdPlaceholder from "@/components/ads/HouseAdPlaceholder";
import InGridAdShell from "@/components/ads/InGridAdShell";
import JuicyAdTile from "@/components/ads/JuicyAdTile";

const CARD_MIN = 250;
const GRID_GAP = 12; // gap-3

function timeAgo(date: Date | string) {
  const d = new Date(date);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

function Card({
  v,
  playing,
  onEnter,
  onLeave,
  onSelect,
  register,
  href,
  badge,
}: {
  v: VideoCardData;
  playing: boolean;
  onEnter: () => void;
  onLeave: () => void;
  onSelect?: () => void;
  register: (el: HTMLElement | null) => void;
  href: string;
  badge?: string;
}) {
  const hasPreview = Boolean(v.preview.previewMp4 || v.preview.previewSprite);

  return (
    <Link
      ref={register as never}
      href={href}
      onClick={onSelect}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      className="group flex h-full min-w-[250px] w-full flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 transition-colors hover:border-zinc-600"
    >
      <div className="relative aspect-video shrink-0 overflow-hidden bg-zinc-800">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={v.thumb}
          alt={v.title}
          loading="lazy"
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
            playing && hasPreview ? "opacity-0" : "opacity-100"
          }`}
        />
        <VideoCardPreview data={v.preview} playing={playing && hasPreview} />
        {v.durationLabel && (
          <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[11px] text-white">
            {v.durationLabel}
          </span>
        )}
        {badge && (
          <span className="absolute bottom-1.5 left-1.5 rounded bg-amber-500/90 px-1.5 py-0.5 text-[11px] font-medium text-black">
            {badge}
          </span>
        )}
      </div>
      <div className="video-card-meta">
        <h3 className="line-clamp-2 min-h-[2.5rem] break-words text-sm leading-5 text-zinc-200 group-hover:text-white">
          {v.title}
        </h3>
        <p className="mt-1 h-4 truncate text-xs leading-4 text-brand-400/80">
          {v.pornstars.length > 0
            ? v.pornstars.map((p) => p.name).join(", ")
            : "\u00a0"}
        </p>
        <p className="mt-1 text-[11px] leading-4 text-zinc-500">{timeAgo(v.createdAt)}</p>
      </div>
    </Link>
  );
}

type AdSlot = "pre" | "post";

type Item =
  | { kind: "video"; v: VideoCardData }
  | { kind: "exo"; slot: AdSlot }
  | { kind: "exo2"; slot: AdSlot }
  | { kind: "juicy"; slot: AdSlot }
  | { kind: "house"; slot: number }
  | { kind: "mid" };

/**
 * Pack videos into complete rows. In-grid ads take the last slot of a row so
 * the mid banner never lands under a short row. Mid break is based on video
 * rows only (never on ad tiles that may later no-fill).
 */
function buildItems({
  videos,
  cols,
  midBanner,
  midAfterRows,
  wantExo,
  wantExo2,
  wantJuicy,
}: {
  videos: VideoCardData[];
  cols: number | null;
  midBanner: ReactNode;
  midAfterRows: number;
  wantExo: boolean;
  /** Second distinct Exo zone — used as post-mid tile when Juicy is off. */
  wantExo2: boolean;
  wantJuicy: boolean;
}): Item[] {
  // Until column count is measured, render videos only (no mid/ads).
  if (!cols || cols < 1) {
    return videos.map((v) => ({ kind: "video" as const, v }));
  }

  const items: Item[] = [];
  let vi = 0;
  const pushVideos = (n: number) => {
    for (let k = 0; k < n && vi < videos.length; k++) {
      items.push({ kind: "video", v: videos[vi++]! });
    }
  };

  const rowsBeforeMid = Math.max(1, midAfterRows);
  // Prefer Juicy for the pre-mid in-grid slot (usually fills); Exo after mid.
  // When Juicy is off, use exo + exo2 so Juicy-off sites still get two tiles.
  const preMidAd: "juicy" | "exo" | null = wantJuicy
    ? "juicy"
    : wantExo
      ? "exo"
      : null;
  const postMidAd: "juicy" | "exo" | "exo2" | null =
    preMidAd === "juicy" && wantExo
      ? "exo"
      : preMidAd === "exo" && wantExo2
        ? "exo2"
        : preMidAd === "exo" && wantJuicy
          ? "juicy"
          : preMidAd === null && wantExo
            ? "exo"
            : preMidAd === null && wantJuicy
              ? "juicy"
              : null;

  for (let row = 0; row < rowsBeforeMid && vi < videos.length; row++) {
    const putAd = row === 0 && preMidAd && videos.length >= cols;
    if (putAd) {
      pushVideos(cols - 1);
      items.push({ kind: preMidAd, slot: "pre" });
    } else {
      pushVideos(cols);
    }
  }

  if (midBanner && vi > 0 && vi < videos.length) {
    items.push({ kind: "mid" });
  }

  if (postMidAd && vi + (cols - 1) <= videos.length) {
    pushVideos(cols - 1);
    items.push({ kind: postMidAd, slot: "post" });
  }

  while (vi < videos.length) {
    const left = videos.length - vi;
    if (left >= cols) {
      pushVideos(cols);
      continue;
    }
    // Complete the last row with house tiles so nothing drops alone.
    pushVideos(left);
    for (let pad = 0; pad < cols - left; pad++) {
      items.push({ kind: "house", slot: pad });
    }
    break;
  }

  return items;
}

export type VideoListName = "home" | "search" | "pornstar" | "tag" | "creator" | "related";

type PreviewSession = { id: string; started: number; type: "mp4" | "sprite" };

/**
 * Responsive grid. Desktop: hover swaps in muted looping preview clip.
 * Mobile (no hover): an IntersectionObserver plays the single most in-view
 * card's preview at a time.
 */
export default function VideoGrid({
  videos,
  hrefPrefix = "/videos",
  hrefBy = "slug",
  adTileZoneId,
  adTileZoneId2,
  adTileInsClass,
  juicyTileZoneId,
  juicyTileEnabled = true,
  juicyExoFallbackZoneId,
  kadamBlockId,
  kadamDomain,
  kadamEnabled = false,
  adBrand = null,
  midBanner = null,
  midAfterRows = 2,
  selectedIds,
  onToggleSelect,
  badges,
  listName,
}: {
  videos: VideoCardData[];
  hrefPrefix?: string;
  /** Admin uses id — slugs are only unique per storage site. */
  hrefBy?: "slug" | "id";
  adTileZoneId?: string | null;
  /** Distinct Exo zone for the post-mid tile when Juicy is off. */
  adTileZoneId2?: string | null;
  adTileInsClass?: string | null;
  /** @deprecated ignored — placement is column-aligned */
  adTilePositions?: number[];
  juicyTileZoneId?: string | null;
  juicyTileEnabled?: boolean;
  /** Exo zone used when the Juicy in-grid tile has no fill (prefer distinct from adTileZoneId). */
  juicyExoFallbackZoneId?: string | null;
  kadamBlockId?: string | null;
  kadamDomain?: string | null;
  kadamEnabled?: boolean;
  /** @deprecated ignored — placement is column-aligned */
  juicyTilePositions?: number[];
  adBrand?: { name: string; logoKey?: string | null; primaryColor?: string | null } | null;
  midBanner?: ReactNode;
  midAfterRows?: number;
  selectedIds?: ReadonlySet<string>;
  onToggleSelect?: (id: string) => void;
  badges?: Record<string, string>;
  /** Public listing context. Omit on admin grids so clicks and previews are not sent to GA. */
  listName?: VideoListName;
}) {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isTouch, setIsTouch] = useState(false);
  const [cols, setCols] = useState<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const els = useRef<Map<string, HTMLElement>>(new Map());
  const ratios = useRef<Map<string, number>>(new Map());
  const previewSession = useRef<PreviewSession | null>(null);

  function stopPreview() {
    const prev = previewSession.current;
    if (!prev) return;
    previewSession.current = null;
    trackGaEvent("video_preview_stop", {
      video_id: prev.id,
      preview_type: prev.type,
      dwell_ms: Date.now() - prev.started,
    });
  }

  useEffect(() => {
    setIsTouch(window.matchMedia("(hover: none)").matches);
  }, []);

  useEffect(() => {
    if (!listName || isTouch) {
      stopPreview();
      return;
    }
    if (previewSession.current?.id === playingId) return;
    stopPreview();
    if (!playingId) return;
    const v = videos.find((item) => item.id === playingId);
    if (!v?.preview.previewMp4 && !v?.preview.previewSprite) return;
    const type: PreviewSession["type"] = v.preview.previewMp4 ? "mp4" : "sprite";
    previewSession.current = { id: playingId, started: Date.now(), type };
    trackGaEvent("video_preview_start", { video_id: playingId, preview_type: type });
  }, [playingId, isTouch, listName, videos]);

  useEffect(() => () => stopPreview(), []);

  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const next = Math.max(1, Math.floor((w + GRID_GAP) / (CARD_MIN + GRID_GAP)));
      setCols(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!isTouch) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.vid;
          if (id) ratios.current.set(id, e.isIntersecting ? e.intersectionRatio : 0);
        }
        let best: string | null = null;
        let bestRatio = 0.5;
        Array.from(ratios.current.entries()).forEach(([id, r]) => {
          if (r > bestRatio) {
            bestRatio = r;
            best = id;
          }
        });
        setPlayingId(best);
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] }
    );
    Array.from(els.current.values()).forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [isTouch, videos, cols]);

  if (videos.length === 0) {
    return <p className="py-20 text-center text-zinc-500">No videos found.</p>;
  }

  const wantExo = Boolean(adTileZoneId);
  const wantExo2 = Boolean(adTileZoneId2 && adTileZoneId2 !== adTileZoneId);
  const wantJuicy = Boolean(juicyTileEnabled && juicyTileZoneId);
  const items = buildItems({
    videos,
    cols,
    midBanner,
    midAfterRows,
    wantExo,
    wantExo2,
    wantJuicy,
  });

  return (
    <div
      ref={gridRef}
      className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] items-stretch gap-3"
    >
      {items.map((item) => {
        if (item.kind === "mid") {
          return (
            <div key="mid-feed" className="col-span-full">
              {midBanner}
            </div>
          );
        }
        if (item.kind === "exo" || item.kind === "exo2") {
          const zone = item.kind === "exo2" ? adTileZoneId2 : adTileZoneId;
          return (
            <AdTile
              key={`exo-${item.slot}`}
              zoneId={zone}
              insClass={adTileInsClass}
              juicyFallbackZoneId={juicyTileZoneId}
              juicyEnabled={juicyTileEnabled}
              kadamBlockId={kadamBlockId}
              kadamDomain={kadamDomain}
              kadamEnabled={kadamEnabled}
              brand={adBrand}
            />
          );
        }
        if (item.kind === "juicy") {
          return (
            <JuicyAdTile
              key={`juicy-${item.slot}`}
              zoneId={juicyTileZoneId}
              enabled={juicyTileEnabled}
              exoFallbackZoneId={juicyExoFallbackZoneId || adTileZoneId}
              exoInsClass={adTileInsClass}
              kadamBlockId={kadamBlockId}
              kadamDomain={kadamDomain}
              kadamEnabled={kadamEnabled}
              brand={adBrand}
            />
          );
        }
        if (item.kind === "house") {
          return (
            <InGridAdShell key={`house-pad-${item.slot}`}>
              <div className="absolute inset-0">
                <HouseAdPlaceholder brand={adBrand} variant="tile" />
              </div>
            </InGridAdShell>
          );
        }
        const v = item.v;
        const badge = badges?.[v.id];
        return (
          <div key={v.id} className={`relative h-full w-full ${badge ? "opacity-70" : ""}`}>
            {onToggleSelect && (
              <label className="absolute left-2 top-2 z-20 flex h-7 w-7 cursor-pointer items-center justify-center rounded bg-black/70">
                <input
                  type="checkbox"
                  checked={selectedIds?.has(v.id) ?? false}
                  aria-label={`Select ${v.title}`}
                  onChange={() => onToggleSelect(v.id)}
                  onClick={(e) => e.stopPropagation()}
                  className="h-4 w-4 accent-brand-500"
                />
              </label>
            )}
            <Card
              v={v}
              badge={badge}
              href={`${hrefPrefix}/${hrefBy === "id" ? v.id : v.slug}`}
              onSelect={
                listName
                  ? () =>
                      trackGaEvent("video_select", {
                        video_id: v.id,
                        video_slug: v.slug,
                        list_name: listName,
                        list_position: videos.findIndex((item) => item.id === v.id) + 1,
                      })
                  : undefined
              }
              playing={playingId === v.id}
              onEnter={() => !isTouch && setPlayingId(v.id)}
              onLeave={() =>
                !isTouch && setPlayingId((p) => (p === v.id ? null : p))
              }
              register={(el) => {
                if (el) {
                  el.dataset.vid = v.id;
                  els.current.set(v.id, el);
                } else els.current.delete(v.id);
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

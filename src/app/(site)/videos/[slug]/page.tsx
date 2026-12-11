import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentSite, parseSeoKeywords } from "@/lib/site";
import { thumbUrl, loadStoryboardData } from "@/lib/media";
import { formatDuration } from "@/lib/videos";
import { getCurrentUser } from "@/lib/session";
import { listVideos } from "@/lib/queries";
import VideoPlayer from "@/components/player/VideoPlayer";
import VideoGridWithNativeAd from "@/components/ads/VideoGridWithNativeAd";
import JsonLd from "@/components/site/JsonLd";
import {
  breadcrumbJsonLd,
  buildOpenGraph,
  getSiteBaseUrl,
  keywordsMeta,
  pageTitleMeta,
  videoObjectJsonLd,
  videoPageDescription,
  videoPageTitle,
} from "@/lib/seo";
import {
  publicVideoContentUrl,
  publicVideoPlayerUrl,
  publicVideoThumbnailUrl,
} from "@/lib/video-sitemap";
import AdZone from "@/components/ads/AdZone";
import ExoFullscreenOverlay from "@/components/ads/ExoFullscreenOverlay";
import ExoPopunder from "@/components/ads/ExoPopunder";
import FloatingCornerAd from "@/components/ads/FloatingCornerAd";
import StripchatWidget from "@/components/ads/StripchatWidget";
import TagBadge from "@/components/site/TagBadge";

export const dynamic = "force-dynamic";

async function getVideo(siteId: string, slug: string, includeHidden = false) {
  return prisma.video.findFirst({
    // Public visitors only see live, READY videos. Admins can preview any
    // video (soft-deleted or still processing) via the admin panel link.
    // Suspension is checked separately: the slug stays, and the page 404s.
    where: {
      slug,
      sites: { some: { siteId } },
      ...(includeHidden ? {} : { isDeleted: false, status: "READY" }),
    },
    include: {
      pornstars: { include: { pornstar: true } },
      tags: { include: { tag: true } },
      categories: { include: { category: true } },
      heatmap: true,
      sites: { where: { siteId }, select: { suspended: true } },
    },
  });
}

function isSuspendedOnThisSite(video: { sites: { suspended: boolean }[] }) {
  return video.sites.some((membership) => membership.suspended);
}

function isoDuration(sec: number | null): string | undefined {
  if (!sec) return undefined;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s ? `${s}S` : ""}` || "PT0S";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const site = await getCurrentSite();
  const video = await getVideo(site.id, slug, true);
  if (!video || isSuspendedOnThisSite(video)) notFound();
  if (video.isDeleted || video.status !== "READY") {
    return { title: "Not found", robots: { index: false, follow: false } };
  }
  const description = videoPageDescription(video.title, site, video.description, {
    tags: video.tags.map((t) => t.tag.name).join(", "),
    duration: video.durationSec ? formatDuration(video.durationSec) : "",
  });
  const tagNames = video.tags.map((t) => t.tag.name);
  const categoryNames = video.categories.map((c) => c.category.name);
  const title = videoPageTitle(video.title, site);
  const base = await getSiteBaseUrl();
  const poster = publicVideoThumbnailUrl(base, video.id);
  return {
    title: pageTitleMeta(title, site.name),
    description,
    keywords: keywordsMeta(site, [...categoryNames, ...tagNames, video.title]),
    alternates: { canonical: `/videos/${video.slug}` },
    openGraph: buildOpenGraph({
      title,
      description,
      url: `/videos/${video.slug}`,
      image: poster,
      type: "video.other",
      siteName: site.name,
    }),
    twitter: { card: "summary_large_image", title, description, images: poster ? [poster] : undefined },
  };
}

export default async function VideoPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const site = await getCurrentSite();
  const video = await getVideo(site.id, slug, true);
  if (!video || isSuspendedOnThisSite(video)) notFound();

  let adminPreview = false;
  if (video.isDeleted || video.status !== "READY") {
    const user = await getCurrentUser();
    if (user?.role !== "ADMIN") notFound();
    adminPreview = true;
  }

  const [poster, storyboard, base] = await Promise.all([
    thumbUrl(video),
    loadStoryboardData(video),
    getSiteBaseUrl(),
  ]);

  let heatmap: number[] = [];
  try {
    const parsed = video.heatmap?.buckets ? JSON.parse(video.heatmap.buckets) : [];
    if (Array.isArray(parsed)) heatmap = parsed.filter((n) => typeof n === "number");
  } catch {
    heatmap = [];
  }

  // Related: other videos sharing a pornstar, else newest — always excluding self.
  const pornstarId = video.pornstars[0]?.pornstarId;
  const { videos: related } = await listVideos(
    site.id,
    { q: "", sort: pornstarId ? "newest" : "popular", page: 1 },
    {
      id: { not: video.id },
      ...(pornstarId ? { pornstars: { some: { pornstarId } } } : {}),
    }
  );

  const pageUrl = `${base}/videos/${video.slug}`;
  const tagNames = video.tags.map((t) => t.tag.name);

  return (
    <div className="relative space-y-6">
      {!adminPreview && (
        <>
          <ExoFullscreenOverlay
            zoneId={site.exoZoneVideoFullscreen}
            mobileZoneId={site.exoZoneMobileFullscreen}
            insClass={site.exoInsClass}
          />
          <ExoPopunder
            zoneId={site.exoZonePopunder}
            enabled={site.adsPopunderEnabled}
            insClass={site.exoInsClass}
          />
          <FloatingCornerAd
            zoneId={site.adsJuicyEnabled ? site.juicyAdsZoneVidfloat : null}
            enabled={
              site.adsJuicyEnabled ||
              site.adsTwinRedEnabled ||
              site.adsKadamEnabled ||
              Boolean(site.exoZoneHome || site.exoZoneUnderPlayer)
            }
            exoFallbackZoneId={site.exoZoneHome ?? site.exoZoneUnderPlayer}
            juicyBannerZoneId={site.adsJuicyEnabled ? site.juicyAdsZoneBanner : null}
            twinRedZoneId={site.twinRedZoneBanner}
            twinRedEnabled={site.adsTwinRedEnabled}
            kadamBlockId={site.kadamBlockBanner}
            kadamDomain={site.kadamDomain}
            kadamEnabled={site.adsKadamEnabled}
            exoInsClass={site.exoInsClass}
          />
        </>
      )}
      <JsonLd
        data={videoObjectJsonLd({
          title: video.title,
          description: video.description,
          thumbnailUrl: publicVideoThumbnailUrl(base, video.id),
          embedUrl:
            !adminPreview && !video.isDeleted && video.status === "READY"
              ? publicVideoPlayerUrl(base, video.id)
              : null,
          contentUrl:
            !adminPreview && !video.isDeleted && video.status === "READY" && video.s3PreviewKey
              ? publicVideoContentUrl(base, video.id)
              : null,
          uploadDate: (video.sourceUploadDate || video.createdAt).toISOString(),
          durationIso: isoDuration(video.durationSec),
          pageUrl,
          viewCount: video.viewCount,
          tags: tagNames,
          siteName: site.name,
          siteKeywords: parseSeoKeywords(site.seoKeywords),
        })}
      />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", url: base },
          { name: "Videos", url: `${base}/` },
          { name: video.title, url: pageUrl },
        ])}
      />

      <div className="mx-auto w-full space-y-6">
        {adminPreview && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-300">
            Admin preview — this video is{" "}
            {video.isDeleted ? "deleted" : video.status !== "READY" ? "still processing" : "hidden"} and not
            visible to the public.
          </div>
        )}

        {/* Desktop: larger player left, both banners stacked on the right. Mobile: player then banners. */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
          <div className="min-w-0 w-full flex-1 lg:max-w-[calc(100%-320px)]">
            <VideoPlayer
              videoId={video.id}
              poster={poster}
              storyboard={storyboard}
              heatmap={heatmap}
              invideoZoneId={site.adsJuicyEnabled && !adminPreview ? site.juicyAdsZoneInvideo : null}
              invideoJuicyBannerZoneId={
                site.adsJuicyEnabled && !adminPreview ? site.juicyAdsZoneBanner : null
              }
              invideoExoFallbackZoneId={!adminPreview ? site.exoZoneInvideo : null}
              invideoExoBannerZoneId={
                !adminPreview ? site.exoZoneUnderPlayer ?? site.exoZoneHome : null
              }
              invideoTwinRedZoneId={!adminPreview ? site.twinRedZoneInvideo : null}
              invideoTwinRedEnabled={!adminPreview && site.adsTwinRedEnabled}
              invideoExoInsClass={site.exoInsClass}
            />

            <div className="mt-5">
              <h1 className="text-lg font-bold break-words text-zinc-100 sm:text-xl">{video.title}</h1>
              {video.durationSec ? (
                <div className="mt-1 text-sm text-zinc-500">{formatDuration(video.durationSec)}</div>
              ) : null}

              {video.pornstars.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {video.pornstars.map((p) => (
                    <Link
                      key={p.pornstarId}
                      href={`/pornstars/${p.pornstar.slug}`}
                      className="rounded-full bg-brand-600/15 px-3 py-1 text-sm font-medium text-brand-400 hover:bg-brand-600/25"
                    >
                      {p.pornstar.name}
                    </Link>
                  ))}
                </div>
              )}

              {video.categories.length > 0 && (
                <div className="relative z-10 mt-3 flex flex-wrap gap-2">
                  {video.categories.map((c) => (
                    <Link
                      key={c.categoryId}
                      href={`/?q=${encodeURIComponent(c.category.name)}`}
                      className="inline-flex cursor-pointer rounded-full border border-transparent bg-zinc-800 px-3 py-1 text-sm text-zinc-300 transition hover:border-brand-500/40 hover:bg-zinc-700 hover:text-brand-300"
                    >
                      {c.category.name}
                    </Link>
                  ))}
                </div>
              )}

              {video.tags.length > 0 && (
                <div className="relative z-10 mt-3 flex flex-wrap gap-2">
                  {video.tags.map((t) => (
                    <TagBadge
                      key={t.tagId}
                      name={t.tag.name}
                      slug={t.tag.slug}
                      icon={t.tag.icon}
                      href={`/tags/${t.tag.slug}`}
                    />
                  ))}
                </div>
              )}

              {video.description && (
                <p className="mt-4 whitespace-pre-line break-words text-sm leading-relaxed text-zinc-400">
                  {video.description}
                </p>
              )}

              {/* Mobile: cams under the player. Desktop cams live in the right sidebar. */}
              {site.kind !== "STUDIO" && site.adsCamWidgetEnabled && (
                <div className="mt-6 lg:hidden">
                  <StripchatWidget
                    widgetId={site.stripchatWidgetId}
                    affiliateUrl={site.stripchatAffiliateUrl}
                    enabled
                  />
                </div>
              )}
            </div>
          </div>

          <aside className="mx-auto w-full max-w-[300px] shrink-0 lg:mx-0 lg:w-[300px]">
            <div className="space-y-5 lg:sticky lg:top-20">
              {/* Match fbbtube stack with Exo when Juicy is unavailable: banner → cams → banner. */}
              <AdZone
                zoneId={site.exoZoneUnderPlayer}
                insClass={site.exoInsClass}
                juicyFallbackZoneId={site.juicyAdsZoneBanner}
                twinRedFallbackZoneId={site.twinRedZoneBanner}
                kadamBlockId={site.kadamBlockBanner}
                kadamDomain={site.kadamDomain}
                kadamEnabled={site.adsKadamEnabled}
                juicyEnabled={site.adsJuicyEnabled}
                twinRedEnabled={site.adsTwinRedEnabled}
                preferJuicy={site.adsJuicyEnabled}
                minHeight={250}
                placement="video_sidebar"
                brand={{
                  name: site.name,
                  logoKey: site.logoKey,
                  primaryColor: site.primaryColor,
                }}
              />
              {site.kind !== "STUDIO" && site.adsCamWidgetEnabled ? (
                <div className="hidden lg:block">
                  <StripchatWidget
                    widgetId={site.stripchatWidgetId}
                    affiliateUrl={site.stripchatAffiliateUrl}
                    enabled
                  />
                </div>
              ) : null}
              {(() => {
                const second =
                  site.exoZoneMidList && site.exoZoneMidList !== site.exoZoneUnderPlayer
                    ? site.exoZoneMidList
                    : site.exoZoneHome && site.exoZoneHome !== site.exoZoneUnderPlayer
                      ? site.exoZoneHome
                      : null;
                const hasKadam =
                  site.adsKadamEnabled && Boolean(site.kadamBlockMid || site.kadamBlockBanner);
                if (
                  !second &&
                  !(site.adsTwinRedEnabled && (site.twinRedZoneMid || site.twinRedZoneBanner)) &&
                  !hasKadam
                ) {
                  return null;
                }
                return (
                  <AdZone
                    zoneId={second}
                    insClass={site.exoInsClass}
                    juicyFallbackZoneId={site.adsJuicyEnabled ? site.juicyAdsZoneMid : null}
                    twinRedFallbackZoneId={site.twinRedZoneMid || site.twinRedZoneBanner}
                    kadamBlockId={site.kadamBlockMid || site.kadamBlockBanner}
                    kadamDomain={site.kadamDomain}
                    kadamEnabled={site.adsKadamEnabled}
                    juicyEnabled={site.adsJuicyEnabled}
                    twinRedEnabled={site.adsTwinRedEnabled}
                    preferJuicy={site.adsJuicyEnabled}
                    minHeight={250}
                    placement="video_sidebar_second"
                    brand={{
                      name: site.name,
                      logoKey: site.logoKey,
                      primaryColor: site.primaryColor,
                    }}
                  />
                );
              })()}
            </div>
          </aside>
        </div>
      </div>

      {related.length > 0 && (
        <section className="mx-auto w-full">
          <h2 className="mb-3 text-lg font-semibold text-zinc-200">Related videos</h2>
          <VideoGridWithNativeAd videos={related} site={site} showMid={false} listName="related" />
        </section>
      )}
    </div>
  );
}

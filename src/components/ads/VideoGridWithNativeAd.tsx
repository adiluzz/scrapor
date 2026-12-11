"use client";

import AdZone from "@/components/ads/AdZone";
import type { AdBrand } from "@/components/ads/HouseAdPlaceholder";
import VideoGrid, { type VideoListName } from "@/components/site/VideoGrid";
import type { VideoCardData } from "@/lib/queries";

type SiteAds = {
  name?: string | null;
  logoKey?: string | null;
  primaryColor?: string | null;
  exoInsClass?: string | null;
  exoZoneGridNative?: string | null;
  /** Distinct Exo MF / 300×250 used when the Juicy in-grid tile has no fill. */
  exoZoneGridNative2?: string | null;
  exoZoneMidList?: string | null;
  exoZoneMidLeaderboard?: string | null;
  exoZoneUnderPlayer?: string | null;
  juicyAdsZoneNative?: string | null;
  juicyAdsZoneBanner?: string | null;
  juicyAdsZoneMid?: string | null;
  twinRedZoneMid?: string | null;
  twinRedZoneBanner?: string | null;
  kadamBlockBanner?: string | null;
  kadamBlockMid?: string | null;
  kadamDomain?: string | null;
  adsJuicyEnabled?: boolean;
  adsTwinRedEnabled?: boolean;
  adsKadamEnabled?: boolean;
};

function siteBrand(site: SiteAds): AdBrand | null {
  if (!site.name) return null;
  return {
    name: site.name,
    logoKey: site.logoKey,
    primaryColor: site.primaryColor,
  };
}

/** Mid-feed: 300×250 on mobile, 728×90 leaderboard from md up. */
function MidBannerRow({
  midZone,
  midLeaderboardZone,
  juicyBanner,
  twinRedZone,
  kadamBlockMid,
  kadamBlockBanner,
  kadamDomain,
  juicyOn,
  twinRedOn,
  kadamOn,
  insClass,
  brand,
}: {
  midZone: string;
  midLeaderboardZone?: string | null;
  juicyBanner?: string | null;
  twinRedZone?: string | null;
  kadamBlockMid?: string | null;
  kadamBlockBanner?: string | null;
  kadamDomain?: string | null;
  juicyOn: boolean;
  twinRedOn: boolean;
  kadamOn: boolean;
  insClass?: string | null;
  brand?: AdBrand | null;
}) {
  const leaderboardZone = midLeaderboardZone || midZone;
  const kadamMid = kadamBlockMid || kadamBlockBanner;

  return (
    <div className="col-span-full my-1 w-full">
      <div className="mx-auto w-full max-w-[300px] md:hidden">
        <AdZone
          zoneId={midZone}
          insClass={insClass}
          width={300}
          height={250}
          minHeight={90}
          label
          juicyFallbackZoneId={juicyBanner}
          twinRedFallbackZoneId={twinRedZone}
          kadamBlockId={kadamMid}
          kadamDomain={kadamDomain}
          kadamEnabled={kadamOn && Boolean(kadamMid)}
          juicyEnabled={juicyOn && Boolean(juicyBanner)}
          twinRedEnabled={twinRedOn}
          placement="mid_feed"
          brand={brand}
          className="mx-auto"
        />
      </div>
      <div className="mx-auto hidden w-full max-w-[728px] md:block">
        <AdZone
          zoneId={leaderboardZone}
          insClass={insClass}
          width={728}
          height={90}
          minHeight={90}
          label
          juicyFallbackZoneId={juicyBanner}
          twinRedFallbackZoneId={twinRedZone}
          kadamBlockId={kadamMid}
          kadamDomain={kadamDomain}
          kadamEnabled={kadamOn && Boolean(kadamMid)}
          juicyEnabled={juicyOn && Boolean(juicyBanner)}
          twinRedEnabled={twinRedOn}
          placement="mid_feed_leaderboard"
          brand={brand}
          className="mx-auto"
        />
      </div>
    </div>
  );
}

/**
 * Video grid with one optional mid-feed banner and card-sized Exo/Juicy tiles.
 */
export default function VideoGridWithNativeAd({
  videos,
  site,
  showMid = true,
  listName,
}: {
  videos: VideoCardData[];
  site: SiteAds;
  /** Related grids already sit beside a sidebar, so they keep the tile only. */
  showMid?: boolean;
  listName?: VideoListName;
}) {
  const midZone = showMid ? site.exoZoneMidList : null;
  const showMidRow = Boolean(midZone) && videos.length >= 6;
  const juicyOn = site.adsJuicyEnabled !== false;
  const twinRedOn = Boolean(site.adsTwinRedEnabled);
  const kadamOn = Boolean(site.adsKadamEnabled);
  const juicyTileZone = site.juicyAdsZoneNative;
  const tileZone = site.exoZoneGridNative;
  /** Prefer a dedicated Exo ID so Juicy→Exo fallback does not collide with the post-mid Exo tile claim. */
  const juicyExoFallbackZone = site.exoZoneGridNative2 || site.exoZoneGridNative;
  const brand = siteBrand(site);

  const midBanner =
    showMidRow && midZone ? (
      <MidBannerRow
        midZone={midZone}
        midLeaderboardZone={site.exoZoneMidLeaderboard}
        juicyBanner={site.juicyAdsZoneMid}
        twinRedZone={site.twinRedZoneMid || site.twinRedZoneBanner}
        kadamBlockMid={site.kadamBlockMid}
        kadamBlockBanner={site.kadamBlockBanner}
        kadamDomain={site.kadamDomain}
        juicyOn={juicyOn}
        twinRedOn={twinRedOn}
        kadamOn={kadamOn}
        insClass={site.exoInsClass}
        brand={brand}
      />
    ) : null;

  return (
    <VideoGrid
      videos={videos}
      adTileZoneId={tileZone}
      adTileInsClass={site.exoInsClass}
      juicyTileZoneId={juicyTileZone}
      juicyTileEnabled={juicyOn}
      juicyExoFallbackZoneId={juicyExoFallbackZone}
      adBrand={brand}
      midBanner={midBanner}
      midAfterRows={2}
      listName={listName}
    />
  );
}

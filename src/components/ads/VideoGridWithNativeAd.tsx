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
  exoZoneMidList?: string | null;
  exoZoneUnderPlayer?: string | null;
  juicyAdsZoneNative?: string | null;
  juicyAdsZoneBanner?: string | null;
  juicyAdsZoneMid?: string | null;
  twinRedZoneMid?: string | null;
  twinRedZoneBanner?: string | null;
  adsJuicyEnabled?: boolean;
  adsTwinRedEnabled?: boolean;
};

function siteBrand(site: SiteAds): AdBrand | null {
  if (!site.name) return null;
  return {
    name: site.name,
    logoKey: site.logoKey,
    primaryColor: site.primaryColor,
  };
}

/** One mid-feed banner. A dedicated zone is required so the in-grid tile is not requested again. */
function MidBannerRow({
  midZone,
  juicyBanner,
  twinRedZone,
  juicyOn,
  twinRedOn,
  insClass,
  brand,
}: {
  midZone: string;
  juicyBanner?: string | null;
  twinRedZone?: string | null;
  juicyOn: boolean;
  twinRedOn: boolean;
  insClass?: string | null;
  brand?: AdBrand | null;
}) {
  // Native 300×250, centered. House placeholder while probing / on no-fill.
  return (
    <AdZone
      zoneId={midZone}
      insClass={insClass}
      minHeight={90}
      label
      className="my-1 mx-auto max-w-[300px]"
      juicyFallbackZoneId={juicyBanner}
      twinRedFallbackZoneId={twinRedZone}
      juicyEnabled={juicyOn && Boolean(juicyBanner)}
      twinRedEnabled={twinRedOn}
      placement="mid_feed"
      brand={brand}
    />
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
  const juicyTileZone = site.juicyAdsZoneNative;
  const tileZone = site.exoZoneGridNative;
  const brand = siteBrand(site);

  const midBanner =
    showMidRow && midZone ? (
      <MidBannerRow
        midZone={midZone}
        juicyBanner={site.juicyAdsZoneMid}
        twinRedZone={site.twinRedZoneMid || site.twinRedZoneBanner}
        juicyOn={juicyOn}
        twinRedOn={twinRedOn}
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
      adBrand={brand}
      midBanner={midBanner}
      midAfterRows={2}
      listName={listName}
    />
  );
}

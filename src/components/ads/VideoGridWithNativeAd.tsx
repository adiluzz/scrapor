"use client";

import AdZone from "@/components/ads/AdZone";
import VideoGrid, { type VideoListName } from "@/components/site/VideoGrid";
import type { VideoCardData } from "@/lib/queries";

type SiteAds = {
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

/** One mid-feed banner. A dedicated zone is required so the in-grid tile is not requested again. */
function MidBannerRow({
  midZone,
  juicyBanner,
  twinRedZone,
  juicyOn,
  twinRedOn,
  insClass,
}: {
  midZone: string;
  juicyBanner?: string | null;
  twinRedZone?: string | null;
  juicyOn: boolean;
  twinRedOn: boolean;
  insClass?: string | null;
}) {
  // No outer chrome: when the slot hides on no-fill, the row collapses fully.
  // fillContainer scales the 300×250 creative across the grid width.
  return (
    <AdZone
      zoneId={midZone}
      insClass={insClass}
      minHeight={90}
      label
      fillContainer
      className="my-1"
      juicyFallbackZoneId={juicyBanner}
      twinRedFallbackZoneId={twinRedZone}
      juicyEnabled={juicyOn && Boolean(juicyBanner)}
      twinRedEnabled={twinRedOn}
      placement="mid_feed"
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

  const midBanner =
    showMidRow && midZone ? (
      <MidBannerRow
        midZone={midZone}
        juicyBanner={site.juicyAdsZoneMid}
        twinRedZone={site.twinRedZoneMid || site.twinRedZoneBanner}
        juicyOn={juicyOn}
        twinRedOn={twinRedOn}
        insClass={site.exoInsClass}
      />
    ) : null;

  return (
    <VideoGrid
      videos={videos}
      adTileZoneId={tileZone}
      adTileInsClass={site.exoInsClass}
      juicyTileZoneId={juicyTileZone}
      juicyTileEnabled={juicyOn}
      midBanner={midBanner}
      midAfterRows={2}
      listName={listName}
    />
  );
}

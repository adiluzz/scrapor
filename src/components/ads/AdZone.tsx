"use client";

import BannerAdSlot from "@/components/ads/BannerAdSlot";
import type { AdBrand } from "@/components/ads/HouseAdPlaceholder";
import { EXO_INS_CLASS } from "@/lib/exo-click";
import { twinRedZoneId } from "@/lib/twin-red";

/**
 * ExoClick display ad slot with optional JuicyAds + TwinRed fallbacks.
 */
export default function AdZone({
  zoneId,
  className = "",
  minHeight,
  width = 300,
  height = 250,
  label = false,
  insClass = EXO_INS_CLASS,
  juicyFallbackZoneId,
  exoSecondaryZoneId,
  twinRedFallbackZoneId,
  kadamBlockId,
  kadamDomain,
  kadamEnabled = false,
  juicyEnabled = true,
  twinRedEnabled = false,
  preferJuicy = false,
  placement,
  brand,
  showHouseOnEmpty = true,
}: {
  zoneId?: string | null;
  className?: string;
  minHeight?: number;
  width?: number;
  height?: number;
  label?: boolean;
  insClass?: string | null;
  juicyFallbackZoneId?: string | null;
  /** Extra Exo zone (e.g. home banner) when under-player + Juicy both empty. */
  exoSecondaryZoneId?: string | null;
  twinRedFallbackZoneId?: string | null;
  kadamBlockId?: string | null;
  kadamDomain?: string | null;
  kadamEnabled?: boolean;
  juicyEnabled?: boolean;
  twinRedEnabled?: boolean;
  preferJuicy?: boolean;
  placement?: string;
  brand?: AdBrand | null;
  showHouseOnEmpty?: boolean;
}) {
  const hasTwin =
    Boolean(twinRedEnabled) && Boolean(twinRedZoneId(twinRedFallbackZoneId));
  const hasKadam = Boolean(kadamEnabled && kadamBlockId && kadamDomain);
  if (
    !zoneId &&
    !(juicyEnabled && juicyFallbackZoneId) &&
    !hasTwin &&
    !hasKadam &&
    !showHouseOnEmpty
  ) {
    return null;
  }

  return (
    <BannerAdSlot
      exoZoneId={zoneId}
      juicyZoneId={juicyFallbackZoneId}
      exoSecondaryZoneId={exoSecondaryZoneId}
      twinRedZoneId={twinRedFallbackZoneId}
      kadamBlockId={kadamBlockId}
      kadamDomain={kadamDomain}
      kadamEnabled={kadamEnabled}
      juicyEnabled={juicyEnabled}
      twinRedEnabled={twinRedEnabled}
      insClass={insClass}
      preferJuicy={preferJuicy}
      minHeight={minHeight ?? 90}
      width={width}
      height={height}
      label={label}
      className={className}
      placement={placement}
      brand={brand}
      showHouseOnEmpty={showHouseOnEmpty}
    />
  );
}

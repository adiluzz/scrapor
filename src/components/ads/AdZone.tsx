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
  label = false,
  insClass = EXO_INS_CLASS,
  juicyFallbackZoneId,
  exoSecondaryZoneId,
  twinRedFallbackZoneId,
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
  label?: boolean;
  insClass?: string | null;
  juicyFallbackZoneId?: string | null;
  /** Extra Exo zone (e.g. home banner) when under-player + Juicy both empty. */
  exoSecondaryZoneId?: string | null;
  twinRedFallbackZoneId?: string | null;
  juicyEnabled?: boolean;
  twinRedEnabled?: boolean;
  preferJuicy?: boolean;
  placement?: string;
  brand?: AdBrand | null;
  showHouseOnEmpty?: boolean;
}) {
  const hasTwin =
    Boolean(twinRedEnabled) && Boolean(twinRedZoneId(twinRedFallbackZoneId));
  if (!zoneId && !(juicyEnabled && juicyFallbackZoneId) && !hasTwin && !showHouseOnEmpty) {
    return null;
  }

  return (
    <BannerAdSlot
      exoZoneId={zoneId}
      juicyZoneId={juicyFallbackZoneId}
      exoSecondaryZoneId={exoSecondaryZoneId}
      twinRedZoneId={twinRedFallbackZoneId}
      juicyEnabled={juicyEnabled}
      twinRedEnabled={twinRedEnabled}
      insClass={insClass}
      preferJuicy={preferJuicy}
      minHeight={minHeight ?? 90}
      label={label}
      className={className}
      placement={placement}
      brand={brand}
      showHouseOnEmpty={showHouseOnEmpty}
    />
  );
}

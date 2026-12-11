import type { ReactNode } from "react";
import AdZone from "@/components/ads/AdZone";

type SidebarSite = {
  name?: string | null;
  logoKey?: string | null;
  primaryColor?: string | null;
  exoInsClass?: string | null;
  exoZoneHome?: string | null;
  juicyAdsZoneBanner?: string | null;
  twinRedZoneBanner?: string | null;
  kadamDomain?: string | null;
  kadamBlockBanner?: string | null;
  adsJuicyEnabled?: boolean;
  adsTwinRedEnabled?: boolean;
  adsKadamEnabled?: boolean;
};

/**
 * Home-style sidebar on pages that are a separate view from the homepage,
 * so the home zone can be requested again without colliding on one page.
 */
export default function PageWithSidebarAd({
  site,
  children,
}: {
  site: SidebarSite;
  children: ReactNode;
}) {
  const brand = site.name
    ? { name: site.name, logoKey: site.logoKey, primaryColor: site.primaryColor }
    : null;

  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:gap-6">
      <aside className="lg:order-2 lg:w-[300px] lg:shrink-0">
        <div className="mx-auto w-full max-w-[300px] lg:mx-0 lg:sticky lg:top-20 lg:max-w-none">
          <AdZone
            zoneId={site.exoZoneHome ?? undefined}
            insClass={site.exoInsClass}
            juicyFallbackZoneId={site.juicyAdsZoneBanner}
            twinRedFallbackZoneId={site.twinRedZoneBanner}
            kadamBlockId={site.kadamBlockBanner}
            kadamDomain={site.kadamDomain}
            kadamEnabled={Boolean(site.adsKadamEnabled)}
            juicyEnabled={Boolean(site.adsJuicyEnabled)}
            twinRedEnabled={Boolean(site.adsTwinRedEnabled)}
            preferJuicy={Boolean(site.adsJuicyEnabled)}
            placement="landing_sidebar"
            brand={brand}
            className="mx-auto"
          />
        </div>
      </aside>
      <div className="min-w-0 flex-1 lg:order-1">{children}</div>
    </div>
  );
}

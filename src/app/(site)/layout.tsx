import type { Metadata } from "next";
import Script from "next/script";
import { cookies, headers } from "next/headers";
import { Cormorant_Garamond, Outfit } from "next/font/google";
import { getCurrentSite } from "@/lib/site";
import {
  adultMetadataExtras,
  buildOpenGraph,
  keywordsMeta,
  siteHomeDescription,
  siteHomeTitle,
} from "@/lib/seo";
import Header from "@/components/site/Header";
import Footer from "@/components/site/Footer";
import ConsentModeDefault from "@/components/site/ConsentModeDefault";
import ClientErrorReporter from "@/components/site/ClientErrorReporter";
import CookieConsent from "@/components/site/CookieConsent";
import GoogleAnalytics from "@/components/site/GoogleAnalytics";
import BrandStyle from "@/components/brand/BrandStyle";
import MobileStickyAd from "@/components/ads/MobileStickyAd";
import { listPopularPornstars, listPopularTags } from "@/lib/popular-links";
import { siteContactEmail } from "@/lib/legal-contact";
import { isSearchCrawler } from "@/lib/ad-traffic";

const studioDisplay = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-studio-display",
  display: "swap",
});

const studioSans = Outfit({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-studio-sans",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const site = await getCurrentSite();
  const title = siteHomeTitle(site);
  const description = siteHomeDescription(site);
  const other: Record<string, string> = {
    ...(adultMetadataExtras() as Record<string, string>),
  };
  if (site.exoSiteVerification) {
    other["6a97888e-site-verification"] = site.exoSiteVerification;
  }
  if (site.juicyAdsSiteVerification) {
    other["juicyads-site-verification"] = site.juicyAdsSiteVerification;
  }
  if (site.hilltopAdsSiteVerification) {
    // HilltopAds uses the same string for meta name and content.
    other[site.hilltopAdsSiteVerification] = site.hilltopAdsSiteVerification;
  }
  if (site.kadamSiteVerification) {
    other["kadam-verification"] = site.kadamSiteVerification;
  }
  return {
    title: { default: title, template: `%s · ${site.name}` },
    description,
    keywords: keywordsMeta(site),
    other,
    openGraph: buildOpenGraph({
      title,
      description,
      url: "/",
      siteName: site.name,
      image: site.ogImagePath,
    }),
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [jar, site, h] = await Promise.all([cookies(), getCurrentSite(), headers()]);
  const ageVerified = jar.get("age_verified")?.value === "1";
  const analyticsAccepted = jar.get("cookie_consent")?.value === "analytics";
  const searchCrawler = isSearchCrawler(h.get("user-agent"));
  // Prefer per-site GA4 id; env is a legacy single-property fallback only.
  const gaId =
    site.gaMeasurementId?.trim() ||
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() ||
    "";
  const isStudio = site.kind === "STUDIO";
  const [popularTags, popularPornstars] = isStudio
    ? [[], []]
    : await Promise.all([listPopularTags(site.id, 20), listPopularPornstars(site.id, 16)]);

  return (
    <div
      className={`min-h-screen overflow-x-hidden ${
        isStudio
          ? `studio-root ${studioDisplay.variable} ${studioSans.variable}`
          : "bg-zinc-950 text-zinc-100"
      }`}
    >
      <BrandStyle primaryColor={site.primaryColor} />
      <ConsentModeDefault />
      {gaId ? <GoogleAnalytics measurementId={gaId} /> : null}
      {/* magsrv: banners/native; orbsrv: desktop/mobile FPI; pemsrv: popunder.
          Exo merges CDNs via handleCurrentDomain — one script alone cannot serve all formats. */}
      {!isStudio && site.exoInsClass ? (
        <>
          <Script src="https://a.magsrv.com/ad-provider.js" strategy="afterInteractive" />
          <Script src="https://a.orbsrv.com/ad-provider.js" strategy="afterInteractive" />
          <Script src="https://a.pemsrv.com/ad-provider.js" strategy="afterInteractive" />
        </>
      ) : null}
      <Header site={site} />
      <main
        className={
          isStudio ? "w-full" : "mx-auto w-full px-3 py-4 sm:px-4 sm:py-6 lg:px-6"
        }
      >
        {children}
      </main>
      <Footer
        siteName={site.name}
        siteId={site.id}
        isStudio={isStudio}
        contactEmail={isStudio ? siteContactEmail(site.domain) : undefined}
        popularTags={popularTags}
        popularPornstars={popularPornstars}
      />
      {!isStudio && (
        <MobileStickyAd
          zoneId={site.exoZoneMobileSticky}
          insClass={site.exoInsClass}
          juicyZoneId={site.juicyAdsZoneBanner}
          juicyEnabled={site.adsJuicyEnabled}
          kadamBlockId={site.kadamBlockBanner}
          kadamDomain={site.kadamDomain}
          kadamEnabled={site.adsKadamEnabled}
          brand={{
            name: site.name,
            logoKey: site.logoKey,
            primaryColor: site.primaryColor,
          }}
        />
      )}
      <ClientErrorReporter />
      <CookieConsent
        siteName={site.name}
        initiallyBlocked={!searchCrawler && (!ageVerified || !analyticsAccepted)}
        suppressForCrawler={searchCrawler}
      />
    </div>
  );
}

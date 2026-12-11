# Publisher ad setup (Monetization Plan 2 — Medium)

After deploying, create zones on each network and paste IDs into
**Admin → Websites → {site} → Ads** (and verification metas into **SEO**).

Do this for **pisster.com** and **fbbtube.com**. Skip Sharlila unless you want studio ads.

## Responsive size matrix

| Placement | Mobile (&lt;md) | Tablet / Desktop (md+) |
|-----------|-----------------|------------------------|
| Home / listing top-or-sidebar | **300×250**, centered | **300×250** sticky right |
| Mid-feed | **300×250** (`exoZoneMidList`) | **728×90** (`exoZoneMidLeaderboard`, falls back to midList) |
| In-grid tile | 300×250 / Multi-Format 38, cover-scale | same |
| Mobile sticky | **320×50** | hidden |
| Video under-player / sidebar | 300×250 | 300×250 stack |
| Floating corner | hidden | 300×250 |
| In-video | 300×100 Juicy / 300×250 Exo | same |

Display waterfall: **Exo → Juicy (if on) → Kadam (if on) → TwinRed (if on)**. In-grid tiles use the same Exo → Juicy → Kadam order (TwinRed not on tiles). Empty slots keep a branded house creative (muscle collage + “Your ad here”).

Admin field names must match exactly:

| Admin field | Network | What to create |
|-------------|---------|----------------|
| `exoInsClass` | ExoClick | Account `<ins>` class (e.g. `eas6a97888e2`) |
| `exoSiteVerification` | ExoClick | Site verification meta (SEO form) |
| `juicyAdsSiteVerification` | JuicyAds | Site verification meta content (SEO form) |
| `hilltopAdsSiteVerification` | HilltopAds | Site verification token (SEO form; name=content) |
| `kadamSiteVerification` | Kadam | Site verification meta content (SEO form → `kadam-verification`) |
| `exoZoneHome` | ExoClick | Banner **300×250** — home (desktop sidebar + mobile top) |
| `exoZoneUnderPlayer` | ExoClick | Banner **300×250** — under player |
| `exoZoneVideoFullscreen` | ExoClick | Fullpage Interstitial (1/session in code) |
| `exoZoneGridNative` | ExoClick | **Multi-Format (type 38)** or 300×250 Banner — post-mid in-grid tile |
| `exoZoneGridNative2` | ExoClick | Distinct MF / 300×250 — Juicy pre-mid tile Exo fallback (required for both tiles to fill) |
| `exoZoneMidList` | ExoClick | Banner **300×250** — mid-feed mobile |
| `exoZoneMidLeaderboard` | ExoClick | Banner **728×90** — mid-feed md+ (optional; else midList reused) |
| `exoZoneMobileSticky` | ExoClick | Mobile Banner **320×50** |
| `exoZonePopunder` | ExoClick | Popunder (1/session after creativeDisplayed) |
| `vastTagUrl` | ExoClick | Video VAST tag URL (primary pre-roll) |
| `vastTagUrlBackup` | TwinRed / TrafficStars | Backup VAST tag (waterfall when primary has no fill) |
| `twinRedZoneBanner` | TwinRed | Banner zone id (300×250) — sidebar / home backup |
| `twinRedZoneMid` | TwinRed | Banner zone id (300×250) — mid-feed backup (optional) |
| `twinRedZoneInvideo` | TwinRed | Banner zone id (300×100) — in-video overlay backup |
| `adsTwinRedEnabled` | — | Toggle TwinRed display backups |
| `kadamDomain` | Kadam | Request domain from Display Ads tag |
| `kadamBlockBanner` | Kadam | Display Ads block id (300×250) |
| `kadamBlockMid` | Kadam | Mid-feed block id (optional) |
| `adsKadamEnabled` | — | Toggle Kadam banner backup |
| `adsPopunderEnabled` | — | Toggle popunder |
| `juicyAdsSiteId` | JuicyAds | Publisher site ID |
| `juicyAdsZoneBanner` | JuicyAds | Banner zone (under-player / sticky fallback) |
| `juicyAdsZoneNative` | JuicyAds | **In-grid card** — use a **300×250 Banner** zone (not Native text) |
| `juicyAdsZoneVidfloat` | JuicyAds | 300×250 floating corner (desktop video pages) |
| `juicyAdsZoneInvideo` | JuicyAds | In-video overlay inside the player |
| `adsJuicyEnabled` | — | Toggle Juicy fill |
| `stripchatWidgetId` | Stripchat | Widget ID (optional) |
| `stripchatAffiliateUrl` | Stripchat | Affiliate URL fallback |
| `adsCamWidgetEnabled` | — | Toggle cam widget |

## A) ExoClick — https://www.exoclick.com

1. Publisher → **Sites** → add `https://pisster.com` and `https://fbbtube.com` (Adult).
2. Paste verification into Admin → SEO → **Exo site verification**; set **Exo ins class**.
3. Create zones per site (name them `{site}-home`, etc.) and paste zone IDs into Ads.
4. Create **`{site}-mid-728x90`** as Banner **728×90** → paste into **Mid-feed leaderboard**.
5. Confirm **`exoZoneMidList`** is Banner **300×250** (not Native-text).
6. Confirm **`exoZoneGridNative`** is **Multi-Format (type 38)** or 300×250 Banner.
6b. Create a **second** MF / 300×250 (`{site}-in-feed-2`) → **`exoZoneGridNative2`** for Juicy tile Exo fallback (do not reuse the first grid zone ID).
7. Confirm **`exoZoneMobileSticky`** is **Mobile Banner 320×50**.
8. For VAST: create a Video zone → copy the VAST URL into `vastTagUrl`.
9. Fullpage Interstitial zones must be assigned to the matching Site / domain or Exo marks them `domain-restricted`.
10. Do **not** reuse one zone ID on two simultaneous slots (claim system skips the second).
11. Do **not** enable Instant Message or homepage-entry popunders for Medium.

## B) JuicyAds — https://www.juicyads.com

1. Publisher signup → add both domains (each site gets its own verification token).
2. Paste the meta **content** into Admin → SEO → **JuicyAds site verification** per site
   (emitted as `<meta name="juicyads-site-verification" content="…">`).
3. Per site create banner + **in-grid 300×250 Banner** + **vidfloat** (`300x250:vidfloat`) + **invideo** zones →
   paste into `juicyAdsZoneBanner` / `juicyAdsZoneNative` / `juicyAdsZoneVidfloat` /
   `juicyAdsZoneInvideo`. Do **not** use Juicy “Native text” for the grid — it renders as a
   small centered widget. Create a separate Banner spot sized **300×250** for in-grid.
4. Paste site ID into `juicyAdsSiteId`; enable `adsJuicyEnabled`.
5. Embed uses Juicy v3 (`poweredby.jads.co/js/jads.js` + `<ins id="{zone}">`).

## C) TwinRed (VAST + banner backup) — https://www.twinred.com

1. Publisher account → add/approve `pisster.com` (and `fbbtube.com` if needed).
2. **VAST:** create an In-Stream / Video zone → copy the full `adraw?zone=…` URL into
   Admin → Ads → **VAST backup tag**.
3. **Banners:** create separate Banner zones:
   - **300×250** for sidebar / home (`twinRedZoneBanner`)
   - optional second **300×250** for mid-feed (`twinRedZoneMid`)
   - **300×100** for in-video overlay (`twinRedZoneInvideo`)
4. Paste only the **zone id** (the `zone=` value) into the TwinRed fields; enable
   **Enable TwinRed banner / in-video backups**.
5. Display waterfall: Exo → Juicy → Kadam → TwinRed. Pre-roll: Exo VAST → TwinRed VAST.
6. **Pisster** (Juicy off) should enable TwinRed and/or Kadam so Exo no-fill is not the end of the waterfall.

## C2) TrafficStars (optional VAST backup) — https://trafficstars.com

Same Admin field as TwinRed VAST (`vastTagUrlBackup`). Prefer one backup supplier per site.

## C3) Kadam Display Ads (banners only) — https://www.kadam.net

1. Publisher → add `fbbtube.com` and `pisster.com` → paste each site’s meta **content** into
   Admin → SEO → **Kadam site verification** → confirm ownership.
2. Per site create **Display Ads** blocks:
   - **300×250** for sidebar / sticky / under-player → `kadamBlockBanner`
   - optional mid-feed block (300×250 and/or 728×90 sizes in the block) → `kadamBlockMid`
3. From the generated JS tag, copy:
   - block **id** (e.g. `VDOuge331256`)
   - request **domain** (e.g. `hdbcode.com`)
4. Paste into Admin → Ads; enable **Kadam banner backup**.
5. Confirm adult/banner allowance with your Kadam manager if a niche site is restricted.
6. **Pops / VAST via Kadam are not wired yet** — banners only in this pass.

## D) Stripchat affiliate (StripCash)

1. Affiliate signup at https://stripcash.com.
2. Create a campaign per domain; copy widget ID and/or affiliate URL.
3. Paste into `stripchatWidgetId` and/or `stripchatAffiliateUrl`; enable `adsCamWidgetEnabled`.

## E0) SEO growth ops

Weekly cadence, soft-pop gate, tag descriptions, and TPDB enrich-all live in
**Admin → Growth** and **Admin → Tags**. See [`docs/SEO_GROWTH_PLAYBOOK.md`](SEO_GROWTH_PLAYBOOK.md).

## E) Soft popunder strategy (not shipped yet)

When you later enable aggressive monetization via pops:

- **1 pop / session max**, only after content start / first meaningful click (not homepage land).
- Prefer **Tier-1 only** (US/UK/DE) or Kadam `next` ≥ 24h.
- Never stack Exo + Kadam pops in the same session.
- No Instant Message / entry pops (Medium plan).
- A/B for 7 days: watch bounce, pages/session, return rate.

Rough revenue at current traffic (~12k sessions/mo both sites, Tier-1 only, 100% fill):
US ~$3.25 + UK ~$1.02 + DE ~$0.70 ≈ **~$5/mo** at quoted Kadam pop CPMs.
Soft pops: expect bounce **+5–12 pp**, pages/session **−10–20%**. Aggressive pops can push bounce toward 55–65%. Prefer banners + fill fixes first.

## F) Verify

1. Hard-refresh a tube homepage and a video page (ad blockers hide slots).
2. Confirm Exo/Juicy/Kadam/TwinRed dashboards show impressions within ~24h.
3. Popunder and fullscreen should each fire at most once per browser session
   (only after Exo fires `creativeDisplayed-{zoneId}`).
4. **Exo `<ins>` class** must be identical on every site that shares the same
   ExoClick publisher account (typically `eas6a97888e2`). A typo here leaves
   empty “Advertisement” gaps with no creative.
5. **Desktop Fullpage Interstitial** only fires after a real user click (Exo
   zone Trigger Method). Mobile Fullpage Interstitial is a separate Exo format —
   if mobile fullscreen is needed, create that zone and paste its ID into
   `exoZoneMobileFullscreen`. Our embed uses the Exo zone-type class suffix
   (`…35` for desktop FPI, `…3` for popunder) and loads `magsrv` + `orbsrv` +
   `pemsrv` ad-provider scripts. Using only `magsrv` with the banner class
   (`…2`) makes FPI/popunder return `allowed_domains` errors.
6. **Mobile sticky** zones should be Exo format **Mobile Banner 320x50** (not
   Native). Wrong format still fills but looks broken / misaligned on mobile.
   Sticky probes on-page; house shows until fill; Juicy/Kadam can back it up.
7. Home desktop: full-width video grid (min card width 250px); Exo sticky
   right sidebar; Juicy sits in the grid as a card-sized tile (cover-scaled
   300×250 Banner). Mobile: centered Exo banner above the grid.
8. Mid-feed: 300×250 on mobile; **728×90** from `md` breakpoint up.
9. Video desktop: sidebar banners + floating corner + in-video overlay when zones are set.

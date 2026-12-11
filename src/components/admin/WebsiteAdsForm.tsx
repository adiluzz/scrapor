"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const inputClass =
  "w-full rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-white focus:border-brand-500 focus:outline-none";

type AdsFields = {
  vastTagUrl: string | null;
  vastTagUrlBackup: string | null;
  hilltopAdsSiteVerification: string | null;
  adSkipSeconds: number;
  adMinViewSeconds: number;
  adTimeoutMs: number;
  exoInsClass: string | null;
  exoZoneHome: string | null;
  exoZoneUnderPlayer: string | null;
  exoZoneVideoFullscreen: string | null;
  exoZoneMobileFullscreen: string | null;
  exoZoneGridNative: string | null;
  exoZoneGridNative2: string | null;
  exoZoneMobileSticky: string | null;
  exoZonePopunder: string | null;
  exoZoneMidList: string | null;
  exoZoneMidLeaderboard: string | null;
  exoZoneInvideo: string | null;
  juicyAdsSiteId: string | null;
  juicyAdsZoneBanner: string | null;
  juicyAdsZoneMid: string | null;
  juicyAdsZoneNative: string | null;
  juicyAdsZoneVidfloat: string | null;
  juicyAdsZoneInvideo: string | null;
  twinRedZoneBanner: string | null;
  twinRedZoneMid: string | null;
  twinRedZoneInvideo: string | null;
  kadamDomain: string | null;
  kadamBlockBanner: string | null;
  kadamBlockMid: string | null;
  stripchatWidgetId: string | null;
  stripchatAffiliateUrl: string | null;
  adsPopunderEnabled: boolean;
  adsJuicyEnabled: boolean;
  adsTwinRedEnabled: boolean;
  adsKadamEnabled: boolean;
  adsCamWidgetEnabled: boolean;
};

export default function WebsiteAdsForm({
  siteId,
  initial,
}: {
  siteId: string;
  initial: AdsFields;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    vastTagUrl: initial.vastTagUrl || "",
    vastTagUrlBackup: initial.vastTagUrlBackup || "",
    hilltopAdsSiteVerification: initial.hilltopAdsSiteVerification || "",
    adSkipSeconds: initial.adSkipSeconds,
    adMinViewSeconds: initial.adMinViewSeconds,
    adTimeoutMs: initial.adTimeoutMs,
    exoInsClass: initial.exoInsClass || "",
    exoZoneHome: initial.exoZoneHome || "",
    exoZoneUnderPlayer: initial.exoZoneUnderPlayer || "",
    exoZoneVideoFullscreen: initial.exoZoneVideoFullscreen || "",
    exoZoneMobileFullscreen: initial.exoZoneMobileFullscreen || "",
    exoZoneGridNative: initial.exoZoneGridNative || "",
    exoZoneGridNative2: initial.exoZoneGridNative2 || "",
    exoZoneMobileSticky: initial.exoZoneMobileSticky || "",
    exoZonePopunder: initial.exoZonePopunder || "",
    exoZoneMidList: initial.exoZoneMidList || "",
    exoZoneMidLeaderboard: initial.exoZoneMidLeaderboard || "",
    exoZoneInvideo: initial.exoZoneInvideo || "",
    juicyAdsSiteId: initial.juicyAdsSiteId || "",
    juicyAdsZoneBanner: initial.juicyAdsZoneBanner || "",
    juicyAdsZoneMid: initial.juicyAdsZoneMid || "",
    juicyAdsZoneNative: initial.juicyAdsZoneNative || "",
    juicyAdsZoneVidfloat: initial.juicyAdsZoneVidfloat || "",
    juicyAdsZoneInvideo: initial.juicyAdsZoneInvideo || "",
    twinRedZoneBanner: initial.twinRedZoneBanner || "",
    twinRedZoneMid: initial.twinRedZoneMid || "",
    twinRedZoneInvideo: initial.twinRedZoneInvideo || "",
    kadamDomain: initial.kadamDomain || "",
    kadamBlockBanner: initial.kadamBlockBanner || "",
    kadamBlockMid: initial.kadamBlockMid || "",
    stripchatWidgetId: initial.stripchatWidgetId || "",
    stripchatAffiliateUrl: initial.stripchatAffiliateUrl || "",
    adsPopunderEnabled: initial.adsPopunderEnabled,
    adsJuicyEnabled: initial.adsJuicyEnabled,
    adsTwinRedEnabled: initial.adsTwinRedEnabled,
    adsKadamEnabled: initial.adsKadamEnabled,
    adsCamWidgetEnabled: initial.adsCamWidgetEnabled,
  });
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus("");
    setLoading(true);
    try {
      const empty = (v: string) => v.trim() || null;
      const res = await fetch(`/api/admin/sites/${siteId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          vastTagUrl: empty(form.vastTagUrl),
          vastTagUrlBackup: empty(form.vastTagUrlBackup),
          hilltopAdsSiteVerification: empty(form.hilltopAdsSiteVerification),
          adSkipSeconds: form.adSkipSeconds,
          adMinViewSeconds: form.adMinViewSeconds,
          adTimeoutMs: form.adTimeoutMs,
          exoInsClass: empty(form.exoInsClass),
          exoZoneHome: empty(form.exoZoneHome),
          exoZoneUnderPlayer: empty(form.exoZoneUnderPlayer),
          exoZoneVideoFullscreen: empty(form.exoZoneVideoFullscreen),
          exoZoneMobileFullscreen: empty(form.exoZoneMobileFullscreen),
          exoZoneGridNative: empty(form.exoZoneGridNative),
          exoZoneGridNative2: empty(form.exoZoneGridNative2),
          exoZoneMobileSticky: empty(form.exoZoneMobileSticky),
          exoZonePopunder: empty(form.exoZonePopunder),
          exoZoneMidList: empty(form.exoZoneMidList),
          exoZoneMidLeaderboard: empty(form.exoZoneMidLeaderboard),
          exoZoneInvideo: empty(form.exoZoneInvideo),
          juicyAdsSiteId: empty(form.juicyAdsSiteId),
          juicyAdsZoneBanner: empty(form.juicyAdsZoneBanner),
          juicyAdsZoneMid: empty(form.juicyAdsZoneMid),
          juicyAdsZoneNative: empty(form.juicyAdsZoneNative),
          juicyAdsZoneVidfloat: empty(form.juicyAdsZoneVidfloat),
          juicyAdsZoneInvideo: empty(form.juicyAdsZoneInvideo),
          twinRedZoneBanner: empty(form.twinRedZoneBanner),
          twinRedZoneMid: empty(form.twinRedZoneMid),
          twinRedZoneInvideo: empty(form.twinRedZoneInvideo),
          kadamDomain: empty(form.kadamDomain),
          kadamBlockBanner: empty(form.kadamBlockBanner),
          kadamBlockMid: empty(form.kadamBlockMid),
          stripchatWidgetId: empty(form.stripchatWidgetId),
          stripchatAffiliateUrl: empty(form.stripchatAffiliateUrl),
          adsPopunderEnabled: form.adsPopunderEnabled,
          adsJuicyEnabled: form.adsJuicyEnabled,
          adsTwinRedEnabled: form.adsTwinRedEnabled,
          adsKadamEnabled: form.adsKadamEnabled,
          adsCamWidgetEnabled: form.adsCamWidgetEnabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to save");
        return;
      }
      setStatus("Saved.");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6 rounded-xl border border-zinc-800 bg-zinc-900/50 p-6">
      {(error || status) && (
        <p
          className={`rounded px-3 py-2 text-sm ${
            error ? "bg-red-500/10 text-red-400" : "bg-emerald-500/10 text-emerald-400"
          }`}
        >
          {error || status}
        </p>
      )}

      <fieldset className="space-y-4">
        <legend className="text-sm font-medium text-zinc-200">VAST pre-roll</legend>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">VAST tag URL</span>
          <input value={form.vastTagUrl} onChange={(e) => set("vastTagUrl", e.target.value)} className={inputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">
            VAST backup tag (TwinRed / 2nd supplier when primary has no fill)
          </span>
          <input
            value={form.vastTagUrlBackup}
            onChange={(e) => set("vastTagUrlBackup", e.target.value)}
            className={inputClass}
            placeholder="https://ad.twinrdengine.com/adraw?zone=…"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block space-y-1.5">
            <span className="text-sm text-zinc-400">Skip (sec)</span>
            <input
              type="number"
              min={0}
              value={form.adSkipSeconds}
              onChange={(e) => set("adSkipSeconds", parseInt(e.target.value || "0", 10))}
              className={inputClass}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm text-zinc-400">Min view (sec)</span>
            <input
              type="number"
              min={0}
              value={form.adMinViewSeconds}
              onChange={(e) => set("adMinViewSeconds", parseInt(e.target.value || "0", 10))}
              className={inputClass}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm text-zinc-400">Timeout (ms)</span>
            <input
              type="number"
              min={0}
              value={form.adTimeoutMs}
              onChange={(e) => set("adTimeoutMs", parseInt(e.target.value || "0", 10))}
              className={inputClass}
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="space-y-4 border-t border-zinc-800 pt-4">
        <legend className="text-sm font-medium text-zinc-200">HilltopAds</legend>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">Site verification token</span>
          <input
            value={form.hilltopAdsSiteVerification}
            onChange={(e) => set("hilltopAdsSiteVerification", e.target.value)}
            className={inputClass}
            placeholder="Paste token from HilltopAds Verify Website meta tag"
          />
          <span className="text-xs text-zinc-500">
            From Hilltop → Manage Site & Zones → Verify Website. Paste the meta token
            (name and content are the same). Emitted site-wide after save. Also save
            under SEO. Put VAST tag URLs in the VAST backup field above.
          </span>
        </label>
      </fieldset>

      <fieldset className="space-y-4 border-t border-zinc-800 pt-4">
        <legend className="text-sm font-medium text-zinc-200">ExoClick zones</legend>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">Exo ins class</span>
          <input value={form.exoInsClass} onChange={(e) => set("exoInsClass", e.target.value)} className={inputClass} />
        </label>
        {(
          [
            ["exoZoneHome", "Home banner / native"],
            ["exoZoneUnderPlayer", "Under player"],
            ["exoZoneVideoFullscreen", "Desktop fullpage interstitial"],
            ["exoZoneMobileFullscreen", "Mobile fullpage interstitial (phone only)"],
            ["exoZoneGridNative", "In-grid Multi-Format (type 38; class is set automatically)"],
            [
              "exoZoneGridNative2",
              "In-grid Exo backup (Juicy tile fallback — distinct Multi-Format / 300×250 ID)",
            ],
            ["exoZoneMidList", "Mid-feed 300×250 (mobile / fallback)"],
            ["exoZoneMidLeaderboard", "Mid-feed leaderboard 728×90 (md+ desktop; optional)"],
            ["exoZoneInvideo", "In-video Exo zone (only used when set; does not reuse the sidebar)"],
            ["exoZoneMobileSticky", "Mobile sticky banner 320×50"],
            ["exoZonePopunder", "Popunder (session-capped on first video play)"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="block space-y-1.5">
            <span className="text-sm text-zinc-400">{label}</span>
            <input value={form[key]} onChange={(e) => set(key, e.target.value)} className={inputClass} />
          </label>
        ))}
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={form.adsPopunderEnabled}
            onChange={(e) => set("adsPopunderEnabled", e.target.checked)}
            className="rounded border-zinc-600"
          />
          Enable popunder (once per session on first video play)
        </label>
      </fieldset>

      <fieldset className="space-y-4 border-t border-zinc-800 pt-4">
        <legend className="text-sm font-medium text-zinc-200">Automatic fallbacks</legend>
        <p className="text-xs leading-relaxed text-zinc-500">
          Banner slots try Exo → Juicy (if enabled) → Kadam (if enabled) → TwinRed (if enabled).
          In-video tries Juicy → Exo → TwinRed 300×100. Empty network slots keep a house creative.
          Pre-roll uses the VAST backup tag when the primary is empty.
        </p>
      </fieldset>

      <fieldset className="space-y-4 border-t border-zinc-800 pt-4">
        <legend className="text-sm font-medium text-zinc-200">Kadam (Display Ads banners)</legend>
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={form.adsKadamEnabled}
            onChange={(e) => set("adsKadamEnabled", e.target.checked)}
            className="rounded border-zinc-600"
          />
          Enable Kadam banner backup
        </label>
        <p className="text-xs leading-relaxed text-zinc-500">
          Create Display Ads blocks in Kadam (type <code className="text-zinc-400">bn</code>). Paste
          the block <strong className="font-medium text-zinc-400">id</strong> and request{" "}
          <strong className="font-medium text-zinc-400">domain</strong> from the generated tag.
        </p>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">Kadam domain</span>
          <input
            value={form.kadamDomain}
            onChange={(e) => set("kadamDomain", e.target.value)}
            className={inputClass}
            placeholder="hdbcode.com"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">Kadam banner block (300×250 — sidebar / sticky)</span>
          <input
            value={form.kadamBlockBanner}
            onChange={(e) => set("kadamBlockBanner", e.target.value)}
            className={inputClass}
            placeholder="VDOuge331256"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">Kadam mid-feed block (optional)</span>
          <input
            value={form.kadamBlockMid}
            onChange={(e) => set("kadamBlockMid", e.target.value)}
            className={inputClass}
            placeholder="Leave empty to reuse banner block"
          />
        </label>
      </fieldset>

      <fieldset className="space-y-4 border-t border-zinc-800 pt-4">
        <legend className="text-sm font-medium text-zinc-200">TwinRed (backup fill)</legend>
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={form.adsTwinRedEnabled}
            onChange={(e) => set("adsTwinRedEnabled", e.target.checked)}
            className="rounded border-zinc-600"
          />
          Enable TwinRed banner / in-video backups
        </label>
        <p className="text-xs leading-relaxed text-zinc-500">
          Paste the TwinRed <strong className="font-medium text-zinc-400">zone id</strong> (from the
          tag URL <code className="text-zinc-400">?zone=…</code>), not the whole script. VAST backup
          still uses the full <code className="text-zinc-400">adraw</code> URL above.
        </p>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">TwinRed banner zone (300×250 — sidebar / home)</span>
          <input
            value={form.twinRedZoneBanner}
            onChange={(e) => set("twinRedZoneBanner", e.target.value)}
            className={inputClass}
            placeholder="01M6KD…"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">
            TwinRed mid-feed zone (300×250 — optional; falls back to banner zone)
          </span>
          <input
            value={form.twinRedZoneMid}
            onChange={(e) => set("twinRedZoneMid", e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">
            TwinRed in-video zone (300×100 preferred — overlay inside the player)
          </span>
          <input
            value={form.twinRedZoneInvideo}
            onChange={(e) => set("twinRedZoneInvideo", e.target.value)}
            className={inputClass}
          />
        </label>
      </fieldset>

      <fieldset className="space-y-4 border-t border-zinc-800 pt-4">
        <legend className="text-sm font-medium text-zinc-200">JuicyAds (fill)</legend>
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={form.adsJuicyEnabled}
            onChange={(e) => set("adsJuicyEnabled", e.target.checked)}
            className="rounded border-zinc-600"
          />
          Enable JuicyAds fallback slots
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">JuicyAds site ID</span>
          <input value={form.juicyAdsSiteId} onChange={(e) => set("juicyAdsSiteId", e.target.value)} className={inputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">JuicyAds banner zone ID</span>
          <input
            value={form.juicyAdsZoneBanner}
            onChange={(e) => set("juicyAdsZoneBanner", e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">
            JuicyAds mid-feed zone ID (a second 300×250, not the sidebar banner)
          </span>
          <input
            value={form.juicyAdsZoneMid}
            onChange={(e) => set("juicyAdsZoneMid", e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">
            JuicyAds in-grid zone ID (create a <strong className="font-medium text-zinc-300">300×250 Banner</strong>, not Native text)
          </span>
          <input
            value={form.juicyAdsZoneNative}
            onChange={(e) => set("juicyAdsZoneNative", e.target.value)}
            className={inputClass}
            placeholder="Paste zone ID from a 300×250 Banner spot"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">JuicyAds floating corner zone ID (300x250 vidfloat)</span>
          <input
            value={form.juicyAdsZoneVidfloat}
            onChange={(e) => set("juicyAdsZoneVidfloat", e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">JuicyAds in-video zone ID (overlay inside the player)</span>
          <input
            value={form.juicyAdsZoneInvideo}
            onChange={(e) => set("juicyAdsZoneInvideo", e.target.value)}
            className={inputClass}
          />
        </label>
      </fieldset>

      <fieldset className="space-y-4 border-t border-zinc-800 pt-4">
        <legend className="text-sm font-medium text-zinc-200">Stripchat cam widget</legend>
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={form.adsCamWidgetEnabled}
            onChange={(e) => set("adsCamWidgetEnabled", e.target.checked)}
            className="rounded border-zinc-600"
          />
          Enable Stripchat widget on video pages
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">Stripchat widget ID or full widget URL</span>
          <input
            value={form.stripchatWidgetId}
            onChange={(e) => set("stripchatWidgetId", e.target.value)}
            className={inputClass}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm text-zinc-400">
            Stripchat affiliate URL (plain tracking link fallback; widget URLs here also embed)
          </span>
          <input
            value={form.stripchatAffiliateUrl}
            onChange={(e) => set("stripchatAffiliateUrl", e.target.value)}
            className={inputClass}
          />
        </label>
      </fieldset>

      <button
        type="submit"
        disabled={loading}
        className="rounded-lg bg-brand-600 px-5 py-2.5 font-medium text-white hover:bg-brand-500 disabled:opacity-50"
      >
        {loading ? "Saving…" : "Save ad settings"}
      </button>
    </form>
  );
}

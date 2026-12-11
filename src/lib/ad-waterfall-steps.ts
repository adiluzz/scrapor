import type { AdWaterfallStep } from "@/lib/use-ad-waterfall";
import { kadamBlockId, kadamDomainHost } from "@/lib/kadam";
import { twinRedZoneId } from "@/lib/twin-red";

function twinRedStep(
  raw: string | null | undefined,
  width: number,
  height: number
): AdWaterfallStep | null {
  const zoneId = twinRedZoneId(raw);
  if (!zoneId) return null;
  return { kind: "twinred", zoneId, width, height };
}

function kadamStep(
  blockRaw: string | null | undefined,
  domainRaw: string | null | undefined,
  width: number,
  height: number
): AdWaterfallStep | null {
  const zoneId = kadamBlockId(blockRaw);
  const domain = kadamDomainHost(domainRaw);
  if (!zoneId || !domain) return null;
  return { kind: "kadam", zoneId, domain, width, height };
}

/** Build ordered waterfall steps for in-video overlay slots. */
export function buildInVideoAdSteps(opts: {
  juicyInvideoZoneId?: string | null;
  exoInvideoZoneId?: string | null;
  juicyBannerZoneId?: string | null;
  exoBannerZoneId?: string | null;
  twinRedInvideoZoneId?: string | null;
  twinRedEnabled?: boolean;
  exoInsClass?: string | null;
  invideoWidth?: number;
  invideoHeight?: number;
}): AdWaterfallStep[] {
  const steps: AdWaterfallStep[] = [];
  const insClass = opts.exoInsClass;

  // Juicy invideo creatives are typically 300×100; Exo banner invideo zones are 300×250.
  const juicyW = opts.invideoWidth ?? 300;
  const juicyH = opts.invideoHeight ?? 100;
  const exoW = opts.invideoWidth ?? 300;
  const exoH = opts.invideoHeight ?? 250;

  if (opts.juicyInvideoZoneId) {
    steps.push({
      kind: "juicy",
      zoneId: opts.juicyInvideoZoneId,
      width: juicyW,
      height: juicyH,
    });
  }
  if (opts.exoInvideoZoneId) {
    steps.push({
      kind: "exo",
      zoneId: opts.exoInvideoZoneId,
      width: exoW,
      height: exoH,
      insClass,
    });
  }
  if (opts.twinRedEnabled) {
    const tr = twinRedStep(opts.twinRedInvideoZoneId, juicyW, juicyH);
    if (tr) steps.push(tr);
  }
  if (opts.juicyBannerZoneId) {
    steps.push({ kind: "juicy", zoneId: opts.juicyBannerZoneId, width: 300, height: 250 });
  }
  if (opts.exoBannerZoneId && opts.exoBannerZoneId !== opts.exoInvideoZoneId) {
    steps.push({ kind: "exo", zoneId: opts.exoBannerZoneId, width: 300, height: 250, insClass });
  }

  return steps;
}

/** Build ordered waterfall steps for floating corner / sidebar-style banners. */
export function buildCornerAdSteps(opts: {
  juicyZoneId?: string | null;
  exoFallbackZoneId?: string | null;
  juicyBannerZoneId?: string | null;
  twinRedZoneId?: string | null;
  twinRedEnabled?: boolean;
  kadamBlockId?: string | null;
  kadamDomain?: string | null;
  kadamEnabled?: boolean;
  exoInsClass?: string | null;
  width?: number;
  height?: number;
}): AdWaterfallStep[] {
  const steps: AdWaterfallStep[] = [];
  const w = opts.width ?? 300;
  const h = opts.height ?? 250;
  const insClass = opts.exoInsClass;

  if (opts.juicyZoneId) {
    steps.push({ kind: "juicy", zoneId: opts.juicyZoneId, width: w, height: h });
  }
  if (opts.exoFallbackZoneId) {
    steps.push({ kind: "exo", zoneId: opts.exoFallbackZoneId, width: w, height: h, insClass });
  }
  if (opts.juicyBannerZoneId && opts.juicyBannerZoneId !== opts.juicyZoneId) {
    steps.push({ kind: "juicy", zoneId: opts.juicyBannerZoneId, width: 300, height: 250 });
  }
  if (opts.kadamEnabled) {
    const kd = kadamStep(opts.kadamBlockId, opts.kadamDomain, w, h);
    if (kd) steps.push(kd);
  }
  if (opts.twinRedEnabled) {
    const tr = twinRedStep(opts.twinRedZoneId, w, h);
    if (tr) steps.push(tr);
  }

  return steps;
}

/** Build BannerAdSlot waterfall: Exo ↔ Juicy → Kadam → TwinRed (+ optional 2nd Exo). */
export function buildBannerAdSteps(opts: {
  exoZoneId?: string | null;
  juicyZoneId?: string | null;
  exoSecondaryZoneId?: string | null;
  twinRedZoneId?: string | null;
  kadamBlockId?: string | null;
  kadamDomain?: string | null;
  juicyEnabled?: boolean;
  twinRedEnabled?: boolean;
  kadamEnabled?: boolean;
  preferJuicy?: boolean;
  insClass?: string | null;
  width?: number;
  height?: number;
}): AdWaterfallStep[] {
  const steps: AdWaterfallStep[] = [];
  const hasJuicy = Boolean(opts.juicyEnabled && opts.juicyZoneId);
  const hasExo = Boolean(opts.exoZoneId);
  const hasExo2 = Boolean(opts.exoSecondaryZoneId && opts.exoSecondaryZoneId !== opts.exoZoneId);
  const w = opts.width ?? 300;
  const h = opts.height ?? 250;
  const insClass = opts.insClass;

  if (opts.preferJuicy && hasJuicy) {
    steps.push({ kind: "juicy", zoneId: opts.juicyZoneId!, width: w, height: h });
    if (hasExo) steps.push({ kind: "exo", zoneId: opts.exoZoneId!, width: w, height: h, insClass });
  } else if (hasExo) {
    steps.push({ kind: "exo", zoneId: opts.exoZoneId!, width: w, height: h, insClass });
    if (hasJuicy) steps.push({ kind: "juicy", zoneId: opts.juicyZoneId!, width: w, height: h });
  } else if (hasJuicy) {
    steps.push({ kind: "juicy", zoneId: opts.juicyZoneId!, width: w, height: h });
  }

  if (hasExo2) {
    steps.push({
      kind: "exo",
      zoneId: opts.exoSecondaryZoneId!,
      width: w,
      height: h,
      insClass,
    });
  }

  if (opts.kadamEnabled) {
    const kd = kadamStep(opts.kadamBlockId, opts.kadamDomain, w, h);
    if (kd) steps.push(kd);
  }

  if (opts.twinRedEnabled) {
    const tr = twinRedStep(opts.twinRedZoneId, w, h);
    if (tr) steps.push(tr);
  }

  return steps;
}

"use client";

import { useEffect, useRef, useState, forwardRef, useImperativeHandle, type MutableRefObject } from "react";
import videojs from "video.js";
import "video.js/dist/video-js.css";
import type Player from "video.js/dist/types/player";
import Heatmap from "@/components/player/Heatmap";
import InVideoAd from "@/components/ads/InVideoAd";
import { CONTENT_STARTED_EVENT, watchCoveringAdOverlay } from "@/lib/exo-click";
import { trackAdEvent, trackGaEvent } from "@/lib/ad-events";
import {
  fireImpressions,
  resolveVastAd,
  type VastAd,
  type VastTrackingEvent,
} from "@/lib/vast";
import type { StoryboardCue } from "@/lib/storyboard";

type Storyboard = { sprite: string; cues: StoryboardCue[] } | null;

const BUCKET_SEC = 5;
const SKIP_SEC = 7;
const WATCHED_IDS_KEY = "ga_watched_video_ids";

/** True when this tab already played a different video. */
function playedAnotherVideo(videoId: string) {
  try {
    const raw = sessionStorage.getItem(WATCHED_IDS_KEY);
    const ids = raw ? (JSON.parse(raw) as unknown) : [];
    const list = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
    const again = list.length > 0 && !list.includes(videoId);
    if (!list.includes(videoId)) {
      list.push(videoId);
      sessionStorage.setItem(WATCHED_IDS_KEY, JSON.stringify(list.slice(-50)));
    }
    return again;
  } catch {
    return false;
  }
}
const INVIDEO_AD_DELAY_MS = 10_000;
const VAST_BACKUP_TIMEOUT_MS = 4_000;
const DOUBLE_TAP_MS = 280;
const SKIP_FLASH_MS = 700;

export type VideoPlayerHandle = {
  getCurrentTime: () => number;
  getDuration: () => number;
  seek: (seconds: number) => void;
  play: () => Promise<void>;
  pause: () => void;
  ensurePlaying: () => Promise<void>;
};

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = (s % 60).toString().padStart(2, "0");
  return h > 0 ? `${h}:${m.toString().padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

function findCue(cues: StoryboardCue[], time: number): StoryboardCue | null {
  if (!cues.length) return null;
  return cues.find((c) => time >= c.start && time < c.end) ?? cues[cues.length - 1];
}

function isTouchDevice(): boolean {
  if (typeof window === "undefined") return false;
  return "ontouchstart" in window || navigator.maxTouchPoints > 0;
}

/** Touch phones/tablets — portrait or landscape (min edge ≤ 640px). */
function isMobilePlayerLayout(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(hover: none) and (pointer: coarse)").matches) return true;
  if (!isTouchDevice()) return false;
  return Math.min(window.innerWidth, window.innerHeight) <= 640;
}

function isPortraitOrientation(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(orientation: portrait)").matches;
}

function tryWebkitVideoFullscreen(
  player: Player,
  autoRef: MutableRefObject<boolean>
): void {
  const videoEl = player.el().querySelector("video") as
    | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
    | null;
  if (!videoEl?.webkitEnterFullscreen) return;
  try {
    videoEl.webkitEnterFullscreen();
    autoRef.current = true;
  } catch {
    /* iOS may reject without a fresh user gesture */
  }
}

function enterPlayerFullscreen(
  player: Player,
  playerRoot: HTMLElement | null,
  autoRef: MutableRefObject<boolean>
): void {
  if (playerRoot && "requestFullscreen" in playerRoot) {
    playerRoot.requestFullscreen().then(() => {
      autoRef.current = true;
    }).catch(() => {
      tryWebkitVideoFullscreen(player, autoRef);
    });
    return;
  }
  tryWebkitVideoFullscreen(player, autoRef);
}

function exitPlayerFullscreen(player: Player, playerRoot: HTMLElement | null): void {
  if (playerRoot && document.fullscreenElement === playerRoot) {
    document.exitFullscreen().catch(() => {});
    return;
  }
  const videoEl = player.el().querySelector("video") as
    | (HTMLVideoElement & {
        webkitDisplayingFullscreen?: boolean;
        webkitExitFullscreen?: () => void;
      })
    | null;
  if (videoEl?.webkitDisplayingFullscreen && videoEl.webkitExitFullscreen) {
    try {
      videoEl.webkitExitFullscreen();
    } catch {
      /* ignore */
    }
    return;
  }
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
}

function patchPlayerFullscreen(
  player: Player,
  playerRoot: HTMLElement,
  immersive: {
    isActive: () => boolean;
    enter: () => void;
    exit: () => void;
  }
): void {
  const p = player as Player & {
    requestFullscreen: () => Promise<void>;
    exitFullscreen: () => Promise<void>;
    isFullscreen: () => boolean;
  };
  p.requestFullscreen = () => {
    if (isMobilePlayerLayout()) {
      immersive.enter();
      return Promise.resolve();
    }
    return playerRoot.requestFullscreen() as Promise<void>;
  };
  p.exitFullscreen = () => {
    if (isMobilePlayerLayout()) {
      immersive.exit();
      return Promise.resolve();
    }
    if (document.fullscreenElement === playerRoot) {
      return document.exitFullscreen() as Promise<void>;
    }
    return Promise.resolve();
  };
  p.isFullscreen = () => {
    if (isMobilePlayerLayout()) return immersive.isActive();
    return document.fullscreenElement === playerRoot;
  };
}

function clearImmersiveElementStyles(el: HTMLElement | null | undefined): void {
  if (!el) return;
  el.style.removeProperty("height");
  el.style.removeProperty("width");
  el.style.removeProperty("padding-top");
  el.style.removeProperty("position");
  el.style.removeProperty("display");
  el.style.removeProperty("top");
  el.style.removeProperty("left");
  el.style.removeProperty("object-fit");
}

function immersiveViewportSize(): { w: number; h: number } {
  const vv = window.visualViewport;
  return {
    w: vv?.width ?? window.innerWidth,
    h: vv?.height ?? window.innerHeight,
  };
}

function applyImmersiveVideoLayout(player: Player, root: HTMLElement, on: boolean): void {
  const shell = root.querySelector("[data-vjs-player]") as HTMLElement | null;
  const mount = root.querySelector(".video-player-vjs-mount") as HTMLElement | null;
  const vjsEl = player.el() as HTMLElement | undefined;
  const tech = vjsEl?.querySelector("video.vjs-tech, video") as HTMLVideoElement | null;

  if (on) {
    const { w, h } = immersiveViewportSize();
    root.style.setProperty("--player-viewport-height", `${h}px`);

    // vjs-fluid uses height:0 + padding-top; video collapses while overlays (heatmap) stay visible.
    player.fluid(false);
    player.fill(true);
    player.addClass("vjs-fullscreen");

    try {
      player.dimensions(w, h);
    } catch {
      /* ignore */
    }

    if (shell) {
      shell.style.height = `${h}px`;
      shell.style.width = "100%";
    }
    if (mount) {
      mount.style.height = "100%";
      mount.style.width = "100%";
      mount.style.position = "relative";
    }
    if (vjsEl) {
      vjsEl.style.display = "block";
      vjsEl.style.width = "100%";
      vjsEl.style.height = "100%";
      vjsEl.style.paddingTop = "0";
    }
    if (tech) {
      tech.style.position = "absolute";
      tech.style.top = "0";
      tech.style.left = "0";
      tech.style.width = "100%";
      tech.style.height = "100%";
      tech.style.objectFit = "contain";
      tech.setAttribute("playsinline", "");
      tech.playsInline = true;
    }
  } else {
    root.style.removeProperty("--player-viewport-height");
    player.removeClass("vjs-fullscreen");
    player.fill(false);
    player.fluid(true);
    clearImmersiveElementStyles(shell);
    clearImmersiveElementStyles(mount);
    if (vjsEl) clearImmersiveElementStyles(vjsEl);
    if (tech) clearImmersiveElementStyles(tech);
  }

  const syncAfterPaint = () => {
    if (on) {
      const { w, h } = immersiveViewportSize();
      root.style.setProperty("--player-viewport-height", `${h}px`);
      if (shell) shell.style.height = `${h}px`;
      if (vjsEl) {
        vjsEl.style.paddingTop = "0";
        vjsEl.style.height = "100%";
        vjsEl.style.display = "block";
      }
      if (tech) {
        tech.style.height = "100%";
        tech.style.width = "100%";
        tech.style.paddingTop = "0";
      }
      try {
        player.dimensions(w, h);
      } catch {
        /* ignore */
      }
    }
    player.trigger("resize");
  };

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(syncAfterPaint);
  });
  window.setTimeout(syncAfterPaint, 100);
  window.setTimeout(syncAfterPaint, 350);
}

export default forwardRef(function VideoPlayer(
  {
    videoId,
    poster,
    storyboard,
    heatmap,
    initialPositionSec = 0,
    adminPreview = false,
    clipLoop,
    onTimeUpdate,
    onDuration,
    muted = false,
    autoStart = false,
    invideoZoneId,
    invideoExoFallbackZoneId,
    invideoJuicyBannerZoneId,
    invideoExoBannerZoneId,
    invideoTwinRedZoneId,
    invideoTwinRedEnabled,
    invideoExoInsClass,
  }: {
    videoId: string;
    poster: string;
    storyboard: Storyboard;
    heatmap: number[];
    initialPositionSec?: number;
    /** Admin panel: skip ads and allow playback of soft-deleted videos. */
    adminPreview?: boolean;
    /** Loop playback between start and end (admin clip review). */
    clipLoop?: { startSec: number; endSec: number };
    onTimeUpdate?: (currentTime: number) => void;
    onDuration?: (duration: number) => void;
    muted?: boolean;
    /** Admin: start playback automatically on mount. */
    autoStart?: boolean;
    /** Juicy in-video overlay zone — shows ~10s into playback, once per video. */
    invideoZoneId?: string | null;
    /** Exo banner zone when Juicy invideo has no fill. */
    invideoExoFallbackZoneId?: string | null;
    /** Juicy 300×250 when invideo zones fail. */
    invideoJuicyBannerZoneId?: string | null;
    /** Last-resort Exo banner before hiding in-video ad. */
    invideoExoBannerZoneId?: string | null;
    /** TwinRed 300×100 (or banner) backup for the in-video overlay. */
    invideoTwinRedZoneId?: string | null;
    invideoTwinRedEnabled?: boolean;
    invideoExoInsClass?: string | null;
  },
  ref
) {
  const videoRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<Player | null>(null);
  const cuesRef = useRef<StoryboardCue[]>(storyboard?.cues ?? []);
  const scrubCleanupRef = useRef<(() => void) | null>(null);
  const progressSeekCleanupRef = useRef<(() => void) | null>(null);
  const heatmapRef = useRef<HTMLDivElement>(null);
  const timelineHitRef = useRef<HTMLDivElement>(null);
  const trackingAttachedRef = useRef(false);
  const fallbackHandlerRef = useRef<(() => void) | null>(null);
  const [status, setStatus] = useState<"idle" | "ad" | "loading" | "playing" | "error">("idle");
  const [playerMounted, setPlayerMounted] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [adSkipIn, setAdSkipIn] = useState<number | null>(null);
  const [adCanSkip, setAdCanSkip] = useState(false);
  const [vastAd, setVastAd] = useState<VastAd | null>(null);
  const vastAdRef = useRef<VastAd | null>(null);
  const adVideoRef = useRef<HTMLVideoElement>(null);
  const watchedBuckets = useRef<Set<number>>(new Set());
  const lastFlush = useRef(0);
  const viewCounted = useRef(false);
  const gaPlaySent = useRef(false);
  const gaProgressSent = useRef(new Set<number>());
  const gaErrorStages = useRef(new Set<string>());
  const scrubOriginRef = useRef<number | null>(null);
  const autoLandscapeFullscreen = useRef(false);
  const wasPortraitRef = useRef(true);
  const immersiveActiveRef = useRef(false);
  const [landscapeFill, setLandscapeFill] = useState(false);
  const [preview, setPreview] = useState<{
    left: number;
    thumbBottom: number;
    labelBottom: number;
    cue: StoryboardCue;
    time: number;
    scale: number;
  } | null>(null);
  const [touchUi, setTouchUi] = useState(false);
  const [skipFlash, setSkipFlash] = useState<{
    side: "left" | "right";
    seconds: number;
    key: number;
  } | null>(null);
  const lastSideTapRef = useRef<{ side: "left" | "right"; t: number } | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [invideoVisible, setInvideoVisible] = useState(false);
  const invideoDoneRef = useRef(false);
  const clipLoopRef = useRef(clipLoop);
  const onTimeUpdateRef = useRef(onTimeUpdate);
  const onDurationRef = useRef(onDuration);
  const statusRef = useRef(status);

  useEffect(() => {
    clipLoopRef.current = clipLoop;
  }, [clipLoop]);
  useEffect(() => {
    onTimeUpdateRef.current = onTimeUpdate;
  }, [onTimeUpdate]);
  useEffect(() => {
    onDurationRef.current = onDuration;
  }, [onDuration]);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    setTouchUi(isTouchDevice());
  }, []);

  useEffect(() => {
    cuesRef.current = storyboard?.cues ?? [];
  }, [storyboard]);

  // Warm the sprite sheet so the first hover shows the frame immediately.
  useEffect(() => {
    if (!storyboard?.sprite) return;
    const img = new Image();
    img.src = storyboard.sprite;
  }, [storyboard?.sprite]);

  useEffect(() => {
    if (playerRef.current || !videoRef.current) return;
    // SSR <video> is for crawlers (sized poster before JS). Video.js owns playback.
    videoRef.current.querySelector(".video-player-ssr")?.remove();
    const el = document.createElement("video-js");
    el.classList.add("vjs-big-play-centered", "vjs-scrubber-preview");
    videoRef.current.appendChild(el);
    const player = videojs(el, {
      controls: false,
      preload: "none",
      fluid: true,
      poster,
      playsinline: true,
      bigPlayButton: false,
      textTrackSettings: false,
      inactivityTimeout: isTouchDevice() ? 0 : 2000,
      controlBar: {
        children: [
          "progressControl",
          "playToggle",
          "volumePanel",
          "currentTimeDisplay",
          "timeDivider",
          "durationDisplay",
          "pictureInPictureToggle",
          "fullscreenToggle",
        ],
      },
    });
    playerRef.current = player;
    setPlayerMounted(true);

    const playerRoot = rootRef.current;
    const setImmersiveMode = (on: boolean) => {
      const p = playerRef.current;
      if (!p) return;
      immersiveActiveRef.current = on;
      setLandscapeFill(on);
      setControlsVisible(true);
      p.userActive(true);
      p.trigger("fullscreenchange");
    };

    if (playerRoot) {
      patchPlayerFullscreen(player, playerRoot, {
        isActive: () => immersiveActiveRef.current,
        enter: () => setImmersiveMode(true),
        exit: () => setImmersiveMode(false),
      });
    }

    player.on("useractive", () => setControlsVisible(true));
    player.on("userinactive", () => {
      if (!isTouchDevice()) setControlsVisible(false);
    });
    player.on("pause", () => setControlsVisible(true));
    player.on("fullscreenchange", () => {
      if (!player.isFullscreen()) autoLandscapeFullscreen.current = false;
    });

    const onResize = () => player.trigger("resize");
    window.addEventListener("resize", onResize);
    window.requestAnimationFrame(onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      scrubCleanupRef.current?.();
      progressSeekCleanupRef.current?.();
      trackingAttachedRef.current = false;
      flushWatch(true);
      player.dispose();
      playerRef.current = null;
      setPlayerMounted(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    player.controls(status === "playing");
    if (status === "playing" && isTouchDevice()) {
      player.userActive(true);
      setControlsVisible(true);
    }
  }, [status]);

  useEffect(() => {
    if (status !== "playing") {
      setLandscapeFill(false);
      return;
    }

    const player = playerRef.current;
    if (!player) return;

    if (!isMobilePlayerLayout()) {
      if (autoLandscapeFullscreen.current) {
        exitPlayerFullscreen(player, rootRef.current);
        autoLandscapeFullscreen.current = false;
      }
      setLandscapeFill(false);
      return;
    }

    const enterAutoLandscapeImmersive = () => {
      const p = playerRef.current;
      if (!p) return;
      immersiveActiveRef.current = true;
      setLandscapeFill(true);
      setControlsVisible(true);
      p.userActive(true);
      p.trigger("fullscreenchange");
    };

    const exitAutoLandscapeImmersive = () => {
      const p = playerRef.current;
      if (!p) return;
      immersiveActiveRef.current = false;
      setLandscapeFill(false);
      p.trigger("fullscreenchange");
    };

    wasPortraitRef.current = isPortraitOrientation();
    if (!wasPortraitRef.current) {
      enterAutoLandscapeImmersive();
    }

    const syncLandscapeFullscreen = () => {
      const p = playerRef.current;
      if (!p) return;

      const landscape = window.matchMedia("(orientation: landscape)").matches;
      const wasPortrait = wasPortraitRef.current;

      if (landscape && wasPortrait) {
        enterAutoLandscapeImmersive();
      } else if (!landscape && immersiveActiveRef.current) {
        exitAutoLandscapeImmersive();
      }

      wasPortraitRef.current = !landscape;
    };

    const onOrientationChange = () => {
      window.requestAnimationFrame(syncLandscapeFullscreen);
    };

    const onViewportChange = () => {
      const p = playerRef.current;
      const root = rootRef.current;
      if (!p || !root || !immersiveActiveRef.current) return;
      applyImmersiveVideoLayout(p, root, true);
    };

    const mq = window.matchMedia("(orientation: landscape)");
    mq.addEventListener("change", onOrientationChange);
    window.addEventListener("orientationchange", onOrientationChange);
    window.visualViewport?.addEventListener("resize", onViewportChange);
    window.visualViewport?.addEventListener("scroll", onViewportChange);

    return () => {
      mq.removeEventListener("change", onOrientationChange);
      window.removeEventListener("orientationchange", onOrientationChange);
      window.visualViewport?.removeEventListener("resize", onViewportChange);
      window.visualViewport?.removeEventListener("scroll", onViewportChange);
      rootRef.current?.style.removeProperty("--player-viewport-height");
      immersiveActiveRef.current = false;
      setLandscapeFill(false);
      const p = playerRef.current;
      const root = rootRef.current;
      if (p && root) applyImmersiveVideoLayout(p, root, false);
    };
  }, [status]);

  useEffect(() => {
    if (!landscapeFill) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [landscapeFill]);

  useEffect(() => {
    const player = playerRef.current;
    const root = rootRef.current;
    if (!player || !root) return;
    applyImmersiveVideoLayout(player, root, landscapeFill && status === "playing");
  }, [landscapeFill, status]);

  function attachTimelineInteractions() {
    scrubCleanupRef.current?.();
    scrubCleanupRef.current = null;
    progressSeekCleanupRef.current?.();
    progressSeekCleanupRef.current = null;

    const player = playerRef.current;
    const root = rootRef.current;
    if (!player || !root) return;

    const bind = () => {
      const timelineZone = timelineHitRef.current;
      const seekBar = player.el().querySelector(".vjs-progress-holder") as HTMLElement | null;
      const progressControl = player.el().querySelector(".vjs-progress-control") as HTMLElement | null;
      if (!timelineZone || !seekBar || !progressControl) return;

      /** Align custom hit zone + heatmap with the visible Video.js seek track (border/insets differ). */
      const syncSeekTrackLayout = (): boolean => {
        const rootRect = root.getBoundingClientRect();
        const barRect = seekBar.getBoundingClientRect();
        if (barRect.width <= 0) return false;
        const left = barRect.left - rootRect.left;
        timelineZone.style.left = `${left}px`;
        timelineZone.style.width = `${barRect.width}px`;
        timelineZone.style.right = "auto";
        const heatmap = heatmapRef.current;
        if (heatmap) {
          heatmap.style.left = `${left}px`;
          heatmap.style.width = `${barRect.width}px`;
          heatmap.style.right = "auto";
          heatmap.style.paddingLeft = "0";
          heatmap.style.paddingRight = "0";
        }
        return true;
      };

      let syncFrame = 0;
      const scheduleSeekTrackLayoutSync = () => {
        cancelAnimationFrame(syncFrame);
        let attempts = 0;
        const tick = () => {
          if (syncSeekTrackLayout() || attempts >= 60) return;
          attempts += 1;
          syncFrame = requestAnimationFrame(tick);
        };
        syncFrame = requestAnimationFrame(tick);
      };
      scheduleSeekTrackLayoutSync();

      let scrubbing = false;

      const setScrubbing = (active: boolean) => {
        scrubbing = active;
        progressControl.classList.toggle("vjs-scrubbing", active);
        try {
          player.scrubbing(active);
        } catch {
          /* older video.js */
        }
      };

      const seekFromClientX = (clientX: number) => {
        syncSeekTrackLayout();
        const rect = seekBar.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        const dur = player.duration();
        if (!dur || !Number.isFinite(dur) || dur <= 0) return;
        const target = pct * dur;
        player.userActive(true);
        const wasEnded = player.ended();
        player.currentTime(target);
        // Seeking away from EOF leaves the element "ended" until playback resumes.
        if (wasEnded) {
          const p = player.play();
          if (p && typeof (p as Promise<void>).catch === "function") {
            (p as Promise<void>).catch(() => {});
          }
        }
      };

      const updatePreview = (clientX: number) => {
        if (!storyboard?.cues.length) return;
        const seekRect = seekBar.getBoundingClientRect();
        const rootRect = root.getBoundingClientRect();
        if (seekRect.width <= 0) return;

        const pct = Math.min(1, Math.max(0, (clientX - seekRect.left) / seekRect.width));
        const dur = player.duration();
        if (!dur || !Number.isFinite(dur)) return;

        const time = pct * dur;
        const cue = findCue(cuesRef.current, time);
        if (!cue) return;

        const scale = Math.min(1, (rootRect.width - 16) / cue.w);
        const half = (cue.w * scale) / 2;
        const left = Math.min(rootRect.width - half, Math.max(half, clientX - rootRect.left));
        const seekTopFromRootBottom = rootRect.bottom - seekRect.top;
        const thumbBottom = seekTopFromRootBottom + 8;
        const labelBottom = seekTopFromRootBottom + 2;
        setPreview({ left, thumbBottom, labelBottom, cue, time, scale });
      };

      const isInsideZone = (clientX: number, clientY: number) => {
        const zoneRect = timelineZone.getBoundingClientRect();
        const barRect = seekBar.getBoundingClientRect();
        const left = barRect.width > 0 ? barRect.left : zoneRect.left;
        const right = barRect.width > 0 ? barRect.right : zoneRect.right;
        return (
          clientX >= left &&
          clientX <= right &&
          clientY >= zoneRect.top &&
          clientY <= zoneRect.bottom
        );
      };

      const clearPreviewIfOutside = (clientX: number, clientY: number) => {
        if (!scrubbing && !isInsideZone(clientX, clientY)) setPreview(null);
      };

      const wakeControls = () => {
        player.userActive(true);
        setControlsVisible(true);
      };

      const onMouseEnter = () => {
        wakeControls();
      };

      const onMouseMove = (e: MouseEvent) => {
        if (!isInsideZone(e.clientX, e.clientY)) {
          clearPreviewIfOutside(e.clientX, e.clientY);
          return;
        }
        wakeControls();
        updatePreview(e.clientX);
        if (scrubbing && e.buttons === 1) seekFromClientX(e.clientX);
      };

      const onMouseDown = (e: MouseEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        scrubbing = true;
        setScrubbing(true);
        noteScrubStart();
        seekFromClientX(e.clientX);
        updatePreview(e.clientX);
      };

      const onMouseUp = (e: MouseEvent) => {
        if (!scrubbing) return;
        if (isInsideZone(e.clientX, e.clientY) || e.buttons === 0) {
          seekFromClientX(e.clientX);
        }
        scrubbing = false;
        setScrubbing(false);
        commitScrub();
      };

      const onMouseLeave = () => {
        if (!scrubbing) setPreview(null);
      };

      const onTouchStart = (e: TouchEvent) => {
        const touch = e.touches[0];
        if (!touch) return;
        e.preventDefault();
        wakeControls();
        scrubbing = true;
        setScrubbing(true);
        noteScrubStart();
        seekFromClientX(touch.clientX);
        updatePreview(touch.clientX);
      };

      const onTouchMove = (e: TouchEvent) => {
        const touch = e.touches[0];
        if (!touch || !scrubbing) return;
        e.preventDefault();
        seekFromClientX(touch.clientX);
        updatePreview(touch.clientX);
      };

      const onTouchEnd = (e: TouchEvent) => {
        const touch = e.changedTouches[0];
        if (touch && scrubbing) seekFromClientX(touch.clientX);
        scrubbing = false;
        setScrubbing(false);
        setPreview(null);
        commitScrub();
      };

      timelineZone.addEventListener("mouseenter", onMouseEnter);
      timelineZone.addEventListener("mousemove", onMouseMove);
      timelineZone.addEventListener("mousedown", onMouseDown);
      timelineZone.addEventListener("mouseleave", onMouseLeave);
      timelineZone.addEventListener("touchstart", onTouchStart, { passive: false });
      timelineZone.addEventListener("touchmove", onTouchMove, { passive: false });
      timelineZone.addEventListener("touchend", onTouchEnd);
      timelineZone.addEventListener("touchcancel", onTouchEnd);
      window.addEventListener("mouseup", onMouseUp);
      document.addEventListener("mousemove", onMouseMove);
      const onLayoutChange = () => scheduleSeekTrackLayoutSync();
      window.addEventListener("resize", onLayoutChange);
      player.on("resize", onLayoutChange);
      player.on("loadedmetadata", onLayoutChange);
      player.on("loadeddata", onLayoutChange);
      player.on("durationchange", onLayoutChange);
      const ro =
        typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(onLayoutChange)
          : null;
      ro?.observe(root);
      ro?.observe(seekBar);
      ro?.observe(progressControl);

      const cleanup = () => {
        cancelAnimationFrame(syncFrame);
        timelineZone.removeEventListener("mouseenter", onMouseEnter);
        timelineZone.removeEventListener("mousemove", onMouseMove);
        timelineZone.removeEventListener("mousedown", onMouseDown);
        timelineZone.removeEventListener("mouseleave", onMouseLeave);
        timelineZone.removeEventListener("touchstart", onTouchStart);
        timelineZone.removeEventListener("touchmove", onTouchMove);
        timelineZone.removeEventListener("touchend", onTouchEnd);
        timelineZone.removeEventListener("touchcancel", onTouchEnd);
        window.removeEventListener("mouseup", onMouseUp);
        document.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("resize", onLayoutChange);
        player.off("resize", onLayoutChange);
        player.off("loadedmetadata", onLayoutChange);
        player.off("loadeddata", onLayoutChange);
        player.off("durationchange", onLayoutChange);
        ro?.disconnect();
        timelineZone.style.removeProperty("left");
        timelineZone.style.removeProperty("width");
        timelineZone.style.removeProperty("right");
        const heatmap = heatmapRef.current;
        if (heatmap) {
          heatmap.style.removeProperty("left");
          heatmap.style.removeProperty("width");
          heatmap.style.removeProperty("right");
          heatmap.style.removeProperty("padding-left");
          heatmap.style.removeProperty("padding-right");
        }
        setScrubbing(false);
        setPreview(null);
      };

      scrubCleanupRef.current = cleanup;
      progressSeekCleanupRef.current = cleanup;
    };

    if (player.readyState() >= 1) bind();
    else player.one("loadedmetadata", bind);
  }

  function seekTo(timeSec: number) {
    const player = playerRef.current;
    if (!player) return;
    const dur = player.duration();
    if (!dur || !Number.isFinite(dur)) return;
    player.userActive(true);
    player.currentTime(Math.min(dur, Math.max(0, timeSec)));
  }

  function seekFromHeatmap(timeSec: number) {
    const from = playerRef.current?.currentTime() || 0;
    seekTo(timeSec);
    trackContentSeek("heatmap", from, timeSec);
  }

  function skipBy(deltaSec: number) {
    const player = playerRef.current;
    if (!player) return;
    const dur = player.duration();
    const cur = player.currentTime() || 0;
    if (!dur || !Number.isFinite(dur)) return;
    seekTo(cur + deltaSec);
  }

  function showSkipFlash(side: "left" | "right", addedSec: number = SKIP_SEC) {
    setSkipFlash((prev) => {
      if (prev && prev.side === side) {
        return { side, seconds: prev.seconds + addedSec, key: prev.key + 1 };
      }
      return { side, seconds: addedSec, key: Date.now() };
    });
    if (skipFlashTimerRef.current) clearTimeout(skipFlashTimerRef.current);
    skipFlashTimerRef.current = setTimeout(() => {
      setSkipFlash(null);
      skipFlashTimerRef.current = null;
    }, SKIP_FLASH_MS);
  }

  function skipWithFlash(side: "left" | "right", method: "double_tap" | "keyboard" = "double_tap") {
    const delta = side === "right" ? SKIP_SEC : -SKIP_SEC;
    skipBy(delta);
    showSkipFlash(side, SKIP_SEC);
    const player = playerRef.current;
    player?.userActive(true);
    setControlsVisible(true);
    if (!adminPreview) {
      trackGaEvent("video_skip", {
        video_id: videoId,
        direction: side === "right" ? "forward" : "back",
        delta_sec: delta,
        method,
        position_sec: Math.round(player?.currentTime() || 0),
      });
    }
  }

  function handleSideTap(side: "left" | "right") {
    const now = Date.now();
    const last = lastSideTapRef.current;
    if (last && last.side === side && now - last.t <= DOUBLE_TAP_MS) {
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastSideTapRef.current = null;
      skipWithFlash(side);
      return;
    }
    lastSideTapRef.current = { side, t: now };
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    singleTapTimerRef.current = setTimeout(() => {
      singleTapTimerRef.current = null;
      const player = playerRef.current;
      if (!player) return;
      player.userActive(true);
      setControlsVisible(true);
      if (player.paused()) {
        player.play()?.catch(() => {});
      } else {
        player.pause();
      }
    }, DOUBLE_TAP_MS);
  }

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (skipFlashTimerRef.current) clearTimeout(skipFlashTimerRef.current);
    };
  }, []);

  function contentSnapshot() {
    const player = playerRef.current;
    const t = player?.currentTime() || 0;
    const d = player?.duration();
    const snap: Record<string, string | number> = {
      video_id: videoId,
      position_sec: Math.round(t),
    };
    if (d && Number.isFinite(d) && d > 0) {
      snap.duration_sec = Math.round(d);
      snap.percent = Math.min(100, Math.floor((t / d) * 100));
    }
    return snap;
  }

  function reportPlaybackError(stage: "hls" | "mp4" | "grant" | "start" | "play") {
    if (adminPreview || gaErrorStages.current.has(stage)) return;
    gaErrorStages.current.add(stage);
    trackGaEvent("playback_error", { video_id: videoId, stage });
  }

  function trackContentSeek(method: "scrub" | "heatmap", fromSec: number, toSec: number) {
    if (adminPreview) return;
    const delta = toSec - fromSec;
    if (Math.abs(delta) < 1) return;
    const snap = contentSnapshot();
    trackGaEvent("video_seek", {
      video_id: videoId,
      method,
      from_sec: Math.round(fromSec),
      to_sec: Math.round(toSec),
      delta_sec: Math.round(delta),
      duration_sec: snap.duration_sec,
      percent: snap.percent,
    });
  }

  function noteScrubStart() {
    scrubOriginRef.current = playerRef.current?.currentTime() || 0;
  }

  function commitScrub() {
    const from = scrubOriginRef.current;
    scrubOriginRef.current = null;
    if (from == null) return;
    trackContentSeek("scrub", from, playerRef.current?.currentTime() || 0);
  }

  function flushWatch(useBeacon = false) {
    const buckets = Array.from(watchedBuckets.current);
    if (buckets.length === 0) return;
    const player = playerRef.current;
    const positionSec = player ? Math.floor(player.currentTime() || 0) : 0;
    const body = JSON.stringify({ buckets, positionSec });
    const url = `/api/videos/${videoId}/watch`;
    if (useBeacon && navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
    } else {
      fetch(url, { method: "POST", body, keepalive: true }).catch(() => {});
    }
  }

  function attachContentTracking() {
    const player = playerRef.current;
    if (!player) return;

    if (trackingAttachedRef.current) return;
    trackingAttachedRef.current = true;

    player.on("timeupdate", () => {
      const t = player.currentTime() || 0;
      onTimeUpdateRef.current?.(t);
      const loop = clipLoopRef.current;
      if (loop && t >= loop.endSec) {
        player.currentTime(loop.startSec);
      }
      if (!adminPreview) {
        watchedBuckets.current.add(Math.floor(t / BUCKET_SEC));
        const snap = contentSnapshot();
        const percent = typeof snap.percent === "number" ? snap.percent : null;
        if (percent != null) {
          for (const mark of [10, 25, 50, 75, 90]) {
            if (percent >= mark && !gaProgressSent.current.has(mark)) {
              gaProgressSent.current.add(mark);
              trackGaEvent("video_progress", { ...snap, percent: mark });
              if (mark === 50) trackGaEvent("video_engaged", snap);
            }
          }
        }
        const now = Date.now();
        if (now - lastFlush.current > 10_000) {
          lastFlush.current = now;
          flushWatch();
        }
      }
    });
    if (!adminPreview) {
      player.on("play", () => {
        if (!viewCounted.current) {
          viewCounted.current = true;
          fetch(`/api/videos/${videoId}/view`, { method: "POST" }).catch(() => {});
        }
        if (!gaPlaySent.current) {
          gaPlaySent.current = true;
          const snap = contentSnapshot();
          trackGaEvent("video_play", snap);
          if (playedAnotherVideo(videoId)) trackGaEvent("video_play_again", snap);
        }
      });
      player.on("pause", () => {
        flushWatch();
        if (!player.ended()) trackGaEvent("video_pause", contentSnapshot());
      });
      player.on("ended", () => {
        flushWatch();
        trackGaEvent("video_complete", { ...contentSnapshot(), percent: 100 });
      });
    }

    player.one("loadedmetadata", () => {
      const d = player.duration();
      if (d && Number.isFinite(d)) onDurationRef.current?.(d);
      if (initialPositionSec > 0) player.currentTime(initialPositionSec);
    });
  }

  useEffect(() => {
    if (status !== "playing") {
      scrubCleanupRef.current?.();
      scrubCleanupRef.current = null;
      progressSeekCleanupRef.current?.();
      progressSeekCleanupRef.current = null;
      return;
    }

    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => attachTimelineInteractions());
    });

    const rebind = () => {
      setPreview(null);
      requestAnimationFrame(() => attachTimelineInteractions());
    };
    const onFullscreenChange = () => {
      const player = playerRef.current;
      const root = rootRef.current;
      if (!player || !root || isMobilePlayerLayout()) {
        rebind();
        return;
      }
      const inFs = document.fullscreenElement === root;
      if (inFs) {
        player.userActive(true);
        setControlsVisible(true);
      }
      applyImmersiveVideoLayout(player, root, inFs);
      rebind();
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);
    const player = playerRef.current;
    player?.on("fullscreenchange", onFullscreenChange);

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", onFullscreenChange);
      player?.off("fullscreenchange", onFullscreenChange);
      scrubCleanupRef.current?.();
      scrubCleanupRef.current = null;
      progressSeekCleanupRef.current?.();
      progressSeekCleanupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, storyboard, heatmap.length]);

  useEffect(() => {
    if (!controlsVisible) setPreview(null);
  }, [controlsVisible]);

  // In-video overlay: appears once per video, ~10s after content playback starts.
  useEffect(() => {
    const hasInvideoAd =
      invideoZoneId ||
      invideoExoFallbackZoneId ||
      invideoJuicyBannerZoneId ||
      invideoExoBannerZoneId ||
      (invideoTwinRedEnabled && invideoTwinRedZoneId);
    if (adminPreview || !hasInvideoAd) return;
    if (status !== "playing" || invideoDoneRef.current) return;
    const timer = setTimeout(() => {
      invideoDoneRef.current = true;
      setInvideoVisible(true);
    }, INVIDEO_AD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    status,
    adminPreview,
    invideoZoneId,
    invideoExoFallbackZoneId,
    invideoJuicyBannerZoneId,
    invideoExoBannerZoneId,
    invideoTwinRedEnabled,
    invideoTwinRedZoneId,
  ]);

  useEffect(() => {
    if (adminPreview) return;
    const onUnload = () => flushWatch(true);
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("visibilitychange", () => document.hidden && flushWatch(true));
    return () => window.removeEventListener("beforeunload", onUnload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminPreview]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const player = playerRef.current;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;

      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        if (!player || status === "loading" || status === "error" || status === "ad") return;
        e.preventDefault();
        skipWithFlash(e.key === "ArrowRight" ? "right" : "left", "keyboard");
        return;
      }

      if (!player || status !== "playing") return;
      if (adminPreview) return;
      if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        if (player.paused()) {
          player.play()?.catch(() => {});
        } else {
          player.pause();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // skipWithFlash closes over latest setters; rebind when playback status changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminPreview, status]);

  function attachPlaybackFallback(player: Player, mp4FallbackUrl?: string | null) {
    const onError = () => {
      if (!mp4FallbackUrl) {
        reportPlaybackError("hls");
        setStatus("error");
        return;
      }
      const resumeAt = player.currentTime() || 0;
      player.src({ src: mp4FallbackUrl, type: "video/mp4" });
      if (resumeAt > 0) {
        player.one("loadedmetadata", () => player.currentTime(resumeAt));
      }
      void player.play()?.catch(() => {
        reportPlaybackError("mp4");
        setStatus("error");
      });
    };
    if (fallbackHandlerRef.current) player.off("error", fallbackHandlerRef.current);
    fallbackHandlerRef.current = onError;
    player.one("error", onError);
  }

  async function grantAndPlay(adSessionId: string, outcome: string) {
    setStatus("loading");
    try {
      const res = await fetch(`/api/videos/${videoId}/stream-grant`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ adSessionId, outcome }),
      });
      if (!res.ok) throw new Error("grant failed");
      const { url, mimeType, mp4FallbackUrl } = await res.json();
      const player = playerRef.current!;
      player.src({ src: url, type: mimeType || "video/mp4" });
      attachPlaybackFallback(player, mp4FallbackUrl);
      attachContentTracking();
      await player.play()?.catch(() => {
        reportPlaybackError("play");
      });
      setStatus("playing");
      window.dispatchEvent(new Event(CONTENT_STARTED_EVENT));
    } catch {
      reportPlaybackError("grant");
      setStatus("error");
    }
  }

  function openVastClick() {
    const ad = vastAdRef.current;
    if (!ad?.clickThrough) return;
    fireImpressions(ad.clickTracking);
    trackAdEvent("preroll_click", { video_id: videoId });
    window.open(ad.clickThrough, "_blank", "noopener,noreferrer");
  }

  function playVastCreative(ad: VastAd, skipAfter: number): Promise<"complete" | "skip" | "error"> {
    const adVideo = adVideoRef.current!;
    vastAdRef.current = ad;
    setVastAd(ad);
    fireImpressions(ad.impressionUrls);
    adVideo.src = ad.mediaUrl;
    setAdSkipIn(skipAfter);
    setAdCanSkip(false);

    const fired = new Set<VastTrackingEvent>();
    const fire = (event: VastTrackingEvent) => {
      if (fired.has(event)) return;
      fired.add(event);
      fireImpressions(
        ad.tracking[event],
        event === "error" ? { "[ERRORCODE]": "405" } : undefined
      );
      if (event === "start") trackAdEvent("preroll_shown", { video_id: videoId });
    };

    return new Promise((resolve) => {
      const tick = setInterval(() => {
        setAdSkipIn((s) => {
          if (s === null) return null;
          if (s <= 1) {
            setAdCanSkip(true);
            clearInterval(tick);
            return 0;
          }
          return s - 1;
        });
      }, 1000);

      let finished = false;
      const finish = (outcome: "complete" | "skip" | "error") => {
        if (finished) return;
        finished = true;
        clearInterval(tick);
        adVideo.onended = null;
        adVideo.onerror = null;
        adVideo.ontimeupdate = null;
        adVideo.onplaying = null;
        adVideo.pause();
        resolve(outcome);
      };

      const onTime = () => {
        const duration = ad.duration || adVideo.duration;
        if (!duration || !Number.isFinite(duration) || duration <= 0) return;
        if (adVideo.currentTime > 0) fire("start");
        const progress = adVideo.currentTime / duration;
        if (progress >= 0.25) fire("firstQuartile");
        if (progress >= 0.5) fire("midpoint");
        if (progress >= 0.75) fire("thirdQuartile");
      };

      adVideo.ontimeupdate = onTime;
      adVideo.onplaying = () => {
        fire("start");
      };
      let prerollErrorSent = false;
      const reportPrerollError = () => {
        if (prerollErrorSent) return;
        prerollErrorSent = true;
        trackGaEvent("preroll_error", { video_id: videoId });
      };
      const adTiming = () => {
        const duration = ad.duration || adVideo.duration || 0;
        const at = adVideo.currentTime || 0;
        return {
          skip_at_sec: Math.round(at),
          ad_duration_sec: duration > 0 ? Math.round(duration) : undefined,
          percent: duration > 0 ? Math.min(100, Math.floor((at / duration) * 100)) : undefined,
        };
      };

      adVideo.onended = () => {
        fire("complete");
        const timing = adTiming();
        trackAdEvent("preroll_complete", {
          video_id: videoId,
          watched_sec: timing.skip_at_sec,
          ad_duration_sec: timing.ad_duration_sec,
          percent: timing.percent ?? 100,
        });
        finish("complete");
      };
      adVideo.onerror = () => {
        fire("error");
        reportPrerollError();
        finish("error");
      };
      (adVideo as HTMLVideoElement & { _skip?: () => void })._skip = () => {
        fire("skip");
        const timing = adTiming();
        trackAdEvent("preroll_skip", {
          video_id: videoId,
          skip_at_sec: timing.skip_at_sec,
          ad_duration_sec: timing.ad_duration_sec,
          skip_offset_sec: skipAfter,
          percent: timing.percent,
        });
        finish("skip");
      };
      void adVideo.play().catch(() => {
        fire("error");
        reportPrerollError();
        finish("error");
      });
    });
  }

  async function runAd(adSessionId: string, cfg: { skipSeconds: number; timeoutMs: number }) {
    let tags: string[] = [];
    try {
      const res = await fetch(`/api/videos/${videoId}/vast`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ adSessionId }),
      });
      if (res.ok) {
        const data = await res.json();
        tags = [data.clientVastTagUrl, data.clientVastTagUrlBackup].filter(
          (tag): tag is string => typeof tag === "string" && tag.length > 0
        );
      }
    } catch {
      tags = [];
    }

    const loadTag = (index: number) => {
      const tag = tags[index];
      if (!tag) return Promise.resolve(null);
      return resolveVastAd(tag, {
        timeoutMs: index === 0 ? cfg.timeoutMs : VAST_BACKUP_TIMEOUT_MS,
        browser: true,
      });
    };

    let ad = await loadTag(0);
    let usedBackup = false;
    if (!ad && tags[1]) {
      ad = await loadTag(1);
      usedBackup = true;
    }
    if (!ad) {
      trackAdEvent("preroll_empty", { video_id: videoId });
      return grantAndPlay(adSessionId, "noad");
    }

    setStatus("ad");
    let outcome = await playVastCreative(ad, ad.skipOffsetSec ?? cfg.skipSeconds);
    if (outcome === "error" && !usedBackup && tags[1]) {
      const backup = await loadTag(1);
      if (backup) {
        outcome = await playVastCreative(backup, backup.skipOffsetSec ?? cfg.skipSeconds);
      }
    }
    vastAdRef.current = null;
    setVastAd(null);
    return grantAndPlay(adSessionId, outcome);
  }

  async function start() {
    setStatus("loading");
    try {
      if (adminPreview) {
        const res = await fetch(`/api/admin/videos/${videoId}/playback`, { method: "POST" });
        if (!res.ok) throw new Error("admin playback failed");
        const { url, mimeType, mp4FallbackUrl } = await res.json();
        const player = playerRef.current!;
        player.src({ src: url, type: mimeType || "video/mp4" });
        attachPlaybackFallback(player, mp4FallbackUrl);
        if (muted) player.muted(true);
        attachContentTracking();
        await player.play()?.catch(() => {});
        setStatus("playing");
        return;
      }
      watchCoveringAdOverlay();
      const res = await fetch(`/api/videos/${videoId}/ad-session`, { method: "POST" });
      const data = await res.json();
      if (data.adRequired) {
        await runAd(data.adSessionId, data);
      } else {
        await grantAndPlay(data.adSessionId, "noad");
      }
    } catch {
      reportPlaybackError("start");
      setStatus("error");
    }
  }

  useImperativeHandle(
    ref,
    () => ({
      getCurrentTime: () => playerRef.current?.currentTime() || 0,
      getDuration: () => playerRef.current?.duration() || 0,
      seek: (seconds: number) => {
        playerRef.current?.currentTime(seconds);
      },
      play: async () => {
        await playerRef.current?.play()?.catch(() => {});
      },
      pause: () => {
        playerRef.current?.pause();
      },
      ensurePlaying: async () => {
        if (statusRef.current !== "playing" && statusRef.current !== "loading") {
          await start();
        }
        for (let i = 0; i < 50 && statusRef.current === "loading"; i++) {
          await new Promise((r) => setTimeout(r, 100));
        }
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [videoId, adminPreview]
  );

  useEffect(() => {
    if (!adminPreview || !autoStart) return;
    start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminPreview, autoStart, videoId]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    player.poster(poster);
  }, [poster]);

  return (
    <div
      ref={rootRef}
      className={`relative w-full video-player-root video-player-themed ${
        touchUi ? "video-player-touch" : ""
      } ${landscapeFill ? "video-player-immersive" : ""} ${
        status !== "playing" ? "video-player-preplay" : ""
      } ${playerMounted ? "video-player-live" : ""}`}
    >

      {heatmap.length > 0 && status === "playing" && (
        <div
          ref={heatmapRef}
          className={`pointer-events-none absolute inset-x-0 px-3 transition-opacity duration-300 video-player-heatmap ${
            controlsVisible ? "opacity-100" : "opacity-0"
          }`}
        >
          <Heatmap buckets={heatmap} bucketSec={BUCKET_SEC} onSeek={seekFromHeatmap} />
        </div>
      )}

      {status === "playing" && (
        <div
          ref={timelineHitRef}
          className="video-player-timeline-zone"
          aria-hidden
        />
      )}

      <div
        data-vjs-player
        className="w-full overflow-hidden rounded-xl border border-zinc-800/80 bg-black shadow-[0_0_0_1px_rgb(var(--brand-rgb)/0.08)]"
      >
        <div ref={videoRef} className="video-player-vjs-mount relative h-full w-full">
          <video
            className="video-player-ssr absolute inset-0 h-full w-full object-contain"
            poster={poster || undefined}
            width={1280}
            height={720}
            playsInline
            preload="none"
            aria-label="Video player"
          />
        </div>
      </div>

      {status === "playing" && touchUi && (
        <>
          <button
            type="button"
            aria-label={`Double-tap to skip back ${SKIP_SEC} seconds`}
            onClick={(e) => {
              e.preventDefault();
              handleSideTap("left");
            }}
            className="video-player-skip-zone absolute left-0 top-0 w-[40%] touch-manipulation bg-transparent"
            style={{ bottom: "var(--player-bar-height)" }}
          />
          <button
            type="button"
            aria-label={`Double-tap to skip forward ${SKIP_SEC} seconds`}
            onClick={(e) => {
              e.preventDefault();
              handleSideTap("right");
            }}
            className="video-player-skip-zone absolute right-0 top-0 w-[40%] touch-manipulation bg-transparent"
            style={{ bottom: "var(--player-bar-height)" }}
          />
        </>
      )}

      {skipFlash && (
        <div
          key={skipFlash.key}
          className={`video-player-skip-flash video-player-skip-flash--${skipFlash.side}`}
          aria-hidden
        >
          <div className="video-player-skip-flash-ring">
            <div
              className={`video-player-skip-chevrons ${
                skipFlash.side === "left" ? "video-player-skip-chevrons--back" : ""
              }`}
            >
              <span className="video-player-skip-chevron" />
              <span className="video-player-skip-chevron" />
            </div>
            <span className="video-player-skip-label">{skipFlash.seconds} seconds</span>
          </div>
        </div>
      )}

      <div className={`absolute inset-0 z-20 flex flex-col bg-black ${status === "ad" ? "" : "hidden"}`}>
        <video ref={adVideoRef} className="h-full w-full" playsInline />
        {vastAd?.clickThrough ? (
          <button
            type="button"
            aria-label="Open advertisement"
            onClick={openVastClick}
            className="absolute inset-0 z-10 cursor-pointer bg-transparent"
          />
        ) : null}
        <div className="absolute bottom-4 right-4 z-20">
          {adCanSkip ? (
            <button
              type="button"
              onClick={() => (adVideoRef.current as HTMLVideoElement & { _skip?: () => void })?._skip?.()}
              className="rounded bg-black/80 px-4 py-2 text-sm text-white hover:bg-black"
            >
              Skip Ad ▶
            </button>
          ) : (
            <span className="rounded bg-black/70 px-3 py-2 text-sm text-zinc-300">
              Skip in {adSkipIn}s
            </span>
          )}
        </div>
        <span className="absolute left-4 top-4 rounded bg-yellow-500/90 px-2 py-0.5 text-xs font-semibold text-black">
          Ad
        </span>
      </div>

      {(status === "idle" || status === "loading" || status === "error") && (
        <button
          onClick={start}
          className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 transition hover:bg-black/30"
        >
          {status === "loading" ? (
            <span className="text-sm text-white">Loading…</span>
          ) : status === "error" ? (
            <span className="rounded bg-red-600/90 px-4 py-2 text-sm text-white">Playback error — tap to retry</span>
          ) : (
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-600/95 shadow-[0_0_40px_rgb(var(--brand-rgb)/0.35)] ring-2 ring-brand-400/40 sm:h-24 sm:w-24">
              <svg className="ml-1 h-8 w-8 text-zinc-950 sm:ml-1.5 sm:h-10 sm:w-10" fill="currentColor" viewBox="0 0 20 20">
                <path d="M6.3 2.8A1.5 1.5 0 004 4.1v11.8a1.5 1.5 0 002.3 1.3l9.3-5.9a1.5 1.5 0 000-2.6L6.3 2.8z" />
              </svg>
            </span>
          )}
        </button>
      )}

      {status === "playing" &&
        invideoVisible &&
        (invideoZoneId ||
          invideoExoFallbackZoneId ||
          invideoJuicyBannerZoneId ||
          invideoExoBannerZoneId ||
          (invideoTwinRedEnabled && invideoTwinRedZoneId)) && (
        <div
          className="absolute inset-x-0 z-30 flex justify-center"
          style={{ bottom: "calc(var(--player-bar-height, 48px) + 8px)" }}
        >
          <InVideoAd
            zoneId={invideoZoneId}
            exoFallbackZoneId={invideoExoFallbackZoneId}
            juicyBannerZoneId={invideoJuicyBannerZoneId}
            exoBannerZoneId={invideoExoBannerZoneId}
            twinRedInvideoZoneId={invideoTwinRedZoneId}
            twinRedEnabled={invideoTwinRedEnabled}
            exoInsClass={invideoExoInsClass}
            onDismiss={() => setInvideoVisible(false)}
          />
        </div>
      )}

      {preview && storyboard && (
        <>
          <div
            className="video-player-scrub-preview pointer-events-none absolute z-40"
            style={{
              left: preview.left,
              bottom: preview.thumbBottom,
              transform: `translateX(-50%) scale(${preview.scale})`,
              transformOrigin: "bottom center",
            }}
          >
            <div
              className="overflow-hidden rounded border border-zinc-500 bg-black shadow-2xl"
              style={{
                width: preview.cue.w,
                height: preview.cue.h,
                backgroundImage: `url(${storyboard.sprite})`,
                backgroundSize: "auto",
                backgroundRepeat: "no-repeat",
                backgroundPosition: `-${preview.cue.x}px -${preview.cue.y}px`,
              }}
            />
          </div>
          <div
            className="video-player-scrub-preview pointer-events-none absolute z-40"
            style={{
              left: preview.left,
              bottom: preview.labelBottom,
              transform: "translateX(-50%)",
            }}
          >
            <div className="rounded bg-black/85 px-2 py-0.5 text-center text-[11px] font-medium text-white">
              {formatTime(preview.time)}
            </div>
          </div>
        </>
      )}
    </div>
  );
});

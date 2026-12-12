#!/usr/bin/env python3
"""
Queue-consuming media worker.

Consumes two Redis queues:
  • `scrape:queue`  — ScrapeRun ids: searches admin-selected sources, dedups by
    sourceUrl, downloads new videos, normalizes to MP4 + HLS, generates
    preview/thumbnail/storyboard,
    uploads to S3, links pornstars/tags, updates per-site + run totals.
  • `creator:queue` — Video ids for creator uploads the web app streamed to the
    shared `uploads` volume: normalize to MP4 + HLS, generate the same media assets,
    upload to S3 under the video id, then flip the video to READY.
  • `hls:backfill:queue` — Video ids for catalog backfill: download existing S3 MP4,
    normalize + HLS-pack, re-upload. Seeded on worker startup (lowest priority).
  • `preview:queue` — Video ids (or JSON {videoId,jobId,previewOnly}) for hover-preview
    regeneration. Prefer HLS time-window fetch (no full download). Seed all catalog
    previews with: python worker/worker.py --seed-preview-backfill

Run modes:
  python worker/worker.py                 # long-running queue consumer (container)
  python worker/worker.py --run <runId>   # process one existing scrape run and exit
  python worker/worker.py --seed-preview-backfill  # enqueue all previews; prints jobId
"""

import argparse
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import NamedTuple
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import db  # noqa: E402
import storage  # noqa: E402
import media  # noqa: E402
import tpdb  # noqa: E402
import gluetun_vpn  # noqa: E402
from site_searchers import SEARCHERS  # noqa: E402
from scrape_search import (  # noqa: E402
    apply_download_urls,
    apply_source_metadata,
    refresh_download_urls,
    resolve_urls,
)

logging.basicConfig(
    level=logging.INFO,
    format='{"service":"worker","level":"%(levelname)s","msg":%(message)s}',
)
log = logging.getLogger("worker")


def _j(msg):
    return json.dumps(msg, default=str)


def _event(level: str, event: str, **fields):
    """Structured log line — one JSON object per message for ELK / docker logs."""
    payload = {"event": event, **fields}
    getattr(log, level)(_j(payload))


def _stderr_tail(result: subprocess.CompletedProcess | None, limit: int = 400) -> str:
    if not result:
        return ""
    parts = []
    if result.stderr:
        parts.append(result.stderr.decode("utf-8", "ignore") if isinstance(result.stderr, bytes) else result.stderr)
    if result.stdout:
        parts.append(result.stdout.decode("utf-8", "ignore") if isinstance(result.stdout, bytes) else result.stdout)
    text = "\n".join(p.strip() for p in parts if p and p.strip())
    return text[-limit:] if len(text) > limit else text


def _video_ctx(video, run, source_site) -> dict:
    return {
        "runId": run.get("id"),
        "sourceSite": source_site,
        "url": video.get("url") or "",
        "title": (video.get("title") or "")[:200],
    }


def _log_video_fail(stage: str, video, run, source_site, reason, **extra):
    _event("warning", "video_failed", stage=stage, reason=str(reason)[:500], **_video_ctx(video, run, source_site), **extra)


class ProcessOutcome(NamedTuple):
    result: str  # new | skip | fail
    reason: str = ""
    stage: str = ""


def _apply_process_outcome(conn, run_id, video, source_site, po: ProcessOutcome, record_fn):
    if po.result == "new":
        # A prior FAILED/SKIPPED row for this URL must not linger in the UI.
        db.delete_run_outcome_url(conn, run_id, video.get("url") or "")
    record_fn(po.result)
    if po.result != "new":
        db.record_run_outcome(
            conn,
            run_id,
            video,
            source_site,
            po.result,
            po.reason or ("Skipped" if po.result == "skip" else "Failed"),
            po.stage or None,
        )


# How many videos to download+save concurrently.
DOWNLOAD_CONCURRENCY = int(os.environ.get("SCRAPE_DOWNLOAD_CONCURRENCY", "5"))
# Page size when paginating a source for a run.
PAGE_BATCH = int(os.environ.get("SCRAPE_PAGE_BATCH", "50"))
# Safety upper bound when maxPerSite is null (download ALL) so a run can't loop forever.
ALL_CAP = int(os.environ.get("SCRAPE_ALL_MAX", "100000"))
QUEUE_KEY = "scrape:queue"
CREATOR_QUEUE_KEY = "creator:queue"
PREVIEW_QUEUE_KEY = "preview:queue"
PREVIEW_JOB_KEY_PREFIX = "preview:job:"
PREVIEW_PROGRESS_EVERY = 25
REDOWNLOAD_QUEUE_KEY = "redownload:queue"
SCRAPE_SEARCH_QUEUE_KEY = "scrape:search:queue"
PORNSTAR_TPDB_QUEUE_KEY = "pornstar:tpdb:queue"
# Seconds to wait after each TPDB enrich (anti-throttle). Concurrency is 1 via tpdb_busy.
PORNSTAR_TPDB_DELAY_SEC = float(os.environ.get("PORNSTAR_TPDB_DELAY_SEC", "3"))
PORNSTAR_TPDB_ENRICH_STATUS_KEY = "pornstar:tpdb:enrich-all:status"
HLS_BACKFILL_QUEUE_KEY = "hls:backfill:queue"
HLS_BACKFILL_SCHEDULED_KEY = "hls:backfill:scheduled"
HLS_BACKFILL_LOCK_PREFIX = "hls:backfill:lock:"
HLS_BACKFILL_ENABLED = os.environ.get("HLS_BACKFILL_ENABLED", "true").lower() not in (
    "0", "false", "no",
)
HLS_BACKFILL_DELAY_SEC = float(os.environ.get("HLS_BACKFILL_DELAY_SEC", "30"))
HLS_BACKFILL_LOCK_SEC = int(os.environ.get("HLS_BACKFILL_LOCK_SEC", "7200"))
HLS_BACKFILL_RESCAN_SEC = int(os.environ.get("HLS_BACKFILL_RESCAN_SEC", "1800"))
# Store only HLS for new/re-processed videos. Requires HLS serving for every video
# in the web app (HLS-only rows already get HLS regardless of HLS_PLAYBACK_ENABLED).
HLS_ONLY_INGEST = os.environ.get("HLS_ONLY_INGEST", "false").lower() in ("1", "true", "yes")
SCRAPE_SEARCH_RESULT_PREFIX = "scrape:search:result:"
# Hard wall-clock cap for one interactive search/URL-resolve request. The search
# runs in a child process so a hung HTTP call inside a searcher can be killed
# instead of wedging the worker (curl_cffi was seen ignoring its own timeout
# behind the VPN proxy and blocking the dispatcher for over a day).
SCRAPE_SEARCH_TIMEOUT_SEC = int(os.environ.get("SCRAPE_SEARCH_TIMEOUT_SEC", "600"))
SCRAPE_SEARCH_SCRIPT = os.path.join(ROOT, "scripts", "scrape_search.py")
# How many scrape runs may download at once. Each run fans out to
# SCRAPE_DOWNLOAD_CONCURRENCY ffmpeg encodes; on the 2-vCPU / 8GB host, running
# several at once pegs the CPU and OOM-kills the web process. Default 1: the
# next QUEUED run starts when the current one finishes.
SCRAPE_RUN_CONCURRENCY = max(1, int(os.environ.get("SCRAPE_RUN_CONCURRENCY", "1")))
# How often the dispatcher re-checks Postgres for QUEUED runs missing from the
# Redis list (lost enqueue, Redis restart, ...) and puts them back.
SCRAPE_QUEUE_RESCAN_SEC = int(os.environ.get("SCRAPE_QUEUE_RESCAN_SEC", "60"))
# Shared volume the web app writes creator uploads to (see docker-compose).
UPLOAD_DIR = os.environ.get("UPLOAD_DIR", os.path.join(ROOT, "uploads"))
# Optional HTTP(S) proxy for source downloads (or use docker-compose.vpn.yml).
SCRAPE_PROXY = os.environ.get("SCRAPE_HTTP_PROXY") or os.environ.get("HTTPS_PROXY") or ""
# SOCKS5 via Gluetun for ffmpeg HLS (HTTP proxy breaks TLS on xhcdn). Same Nord tunnel.
SCRAPE_SOCKS_PROXY = (
    os.environ.get("SCRAPE_SOCKS_PROXY") or os.environ.get("ALL_PROXY") or ""
).strip()
# Per-file wget / m3u8 attempt timeout (ParadiseHill parts can be 100MB+ on slow links).
DOWNLOAD_TIMEOUT = int(os.environ.get("SCRAPE_DOWNLOAD_TIMEOUT_SEC", "900"))
# ffmpeg concat / yt-dlp timeout (full multi-part merge or site extract).
DOWNLOAD_LONG_TIMEOUT = int(os.environ.get("SCRAPE_DOWNLOAD_LONG_TIMEOUT_SEC", "3600"))
# Fast-path download attempts with a fresh page URL each time; final attempt uses yt-dlp.
DOWNLOAD_ATTEMPTS = max(1, int(os.environ.get("SCRAPE_DOWNLOAD_ATTEMPTS", "3")))
DOWNLOAD_RETRY_DELAY_SEC = float(os.environ.get("SCRAPE_DOWNLOAD_RETRY_DELAY_SEC", "5"))
# yt-dlp: best available video+audio; m3u8 fast path tries highest HLS rung first.
YTDLP_FORMAT = "bestvideo+bestaudio/best"
# Fallback rung order when the HLS template has no multi= quality list.
# Cap at 1080p — 2160p is often advertised but too heavy for catalog ingest.
M3U8_QUALITIES = ("1080p", "720p", "480p", "240p", "144p")
_M3U8_QUALITY_PREF = ("1080p", "720p", "480p", "240p", "144p")
# ParadiseHill CDN (vN.paradisehill.cc) returns 503 to NordVPN exits; download it
# direct (no SCRAPE_HTTP_PROXY) when the worker uses proxy-mode VPN.
_PH_CDN_HOST_RE = re.compile(r"(?:^|\.)paradisehill\.cc$", re.I)
# XHamster media CDN: ffmpeg + Gluetun HTTP proxy fails TLS; use SOCKS5 instead.
_XH_CDN_HOST_RE = re.compile(r"(?:^|\.)xhcdn\.com$", re.I)
# CDN also rate-limits parallel connections (wget exit 8 → empty file). Serialize
# PH media downloads across the worker's thread pool.
_PH_CDN_CONCURRENCY = max(1, int(os.environ.get("SCRAPE_PH_CDN_CONCURRENCY", "1")))
_PH_CDN_SEMAPHORE = threading.Semaphore(_PH_CDN_CONCURRENCY)
_PH_CDN_RETRIES = max(1, int(os.environ.get("SCRAPE_PH_CDN_RETRIES", "3")))
_DOWNLOAD_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)


def _m3u8_qualities(m3u8: str) -> tuple[str, ...]:
    """Prefer highest quality advertised in XHamster multi=… templates."""
    m = re.search(r"multi=([^/&?#]+)", m3u8 or "", re.I)
    if not m:
        return M3U8_QUALITIES
    available = {q.lower() for q in re.findall(r"(\d+p)", m.group(1), re.I)}
    ordered = tuple(q for q in _M3U8_QUALITY_PREF if q in available)
    return ordered or M3U8_QUALITIES


def _socks_proxy_url(proxy_url: str) -> str | None:
    """Normalize socks5://host:port for yt-dlp --proxy."""
    raw = (proxy_url or "").strip()
    if not raw:
        return None
    if "://" not in raw:
        raw = f"socks5://{raw}"
    parsed = urlparse(raw)
    if not parsed.hostname:
        return None
    scheme = (parsed.scheme or "socks5").lower()
    if not scheme.startswith("socks"):
        return None
    port = parsed.port or 1080
    auth = ""
    if parsed.username:
        from urllib.parse import quote
        user = quote(parsed.username, safe="")
        password = quote(parsed.password or "", safe="")
        auth = f"{user}:{password}@" if parsed.password is not None else f"{user}@"
    return f"{scheme}://{auth}{parsed.hostname}:{port}"


def _download_m3u8(
    m3u8: str,
    dest: str,
    dl_env: dict,
    timeout: int | None = None,
    duration_sec: int | float | None = None,
):
    """Download XHamster-style HLS template URLs, preferring highest quality.

    xhcdn HLS cannot use Gluetun's HTTP proxy with ffmpeg (TLS errors). When a
    SOCKS5 proxy is configured, download the selected m3u8 via yt-dlp through
    that tunnel (same Nord VPN). Otherwise fall back to ffmpeg (direct / env).
    """
    timeout = timeout if timeout is not None else DOWNLOAD_TIMEOUT
    last_result = None
    socks = _socks_proxy_url(SCRAPE_SOCKS_PROXY)
    for quality in _m3u8_qualities(m3u8):
        stream_url = m3u8.replace("_TPL_", quality)
        env = _dl_env_for_url(dl_env, stream_url)
        if os.path.exists(dest):
            try:
                os.remove(dest)
            except OSError:
                pass

        if _is_xhamster_cdn(stream_url) and socks:
            # yt-dlp speaks SOCKS5; this ffmpeg build only has -http_proxy.
            out_tmpl = os.path.join(os.path.dirname(dest) or ".", "dl.xh.%(ext)s")
            for name in os.listdir(os.path.dirname(dest) or "."):
                if name.startswith("dl.xh."):
                    try:
                        os.remove(os.path.join(os.path.dirname(dest) or ".", name))
                    except OSError:
                        pass
            cmd = [
                "yt-dlp", "--no-playlist", "--merge-output-format", "mp4",
                "-f", "best",
                "-o", out_tmpl,
                "--socket-timeout", "30", "--retries", "3",
                "--proxy", socks,
                stream_url,
            ]
            last_result = subprocess.run(cmd, capture_output=True, timeout=timeout, env=env)
            if not os.path.exists(dest):
                for name in os.listdir(os.path.dirname(dest) or "."):
                    if name.startswith("dl.xh."):
                        shutil.move(os.path.join(os.path.dirname(dest) or ".", name), dest)
                        break
        else:
            cmd = [
                "ffmpeg", "-y",
                "-user_agent", _DOWNLOAD_UA,
                "-i", stream_url,
                "-c", "copy", dest,
            ]
            last_result = subprocess.run(cmd, capture_output=True, timeout=timeout, env=env)

        ok, _reason = _download_looks_complete(dest, duration_sec)
        if ok:
            return True, last_result, quality
        if os.path.exists(dest):
            os.remove(dest)
    return False, last_result, None


def _is_paradisehill_cdn(url: str) -> bool:
    """True for ParadiseHill video CDN hosts (not the HTML site)."""
    host = (urlparse(url or "").hostname or "").lower()
    if not host:
        return False
    # HTML is en.paradisehill.cc; media is v1/v2/...paradisehill.cc
    if host == "en.paradisehill.cc" or host == "paradisehill.cc" or host.startswith("www."):
        return False
    return bool(_PH_CDN_HOST_RE.search(host))


def _is_xhamster_cdn(url: str) -> bool:
    """True for XHamster media CDN hosts (video-*.xhcdn.com, ic-*.xhcdn.com, …)."""
    host = (urlparse(url or "").hostname or "").lower()
    return bool(host and _XH_CDN_HOST_RE.search(host))


def _dl_env_for_url(base_env: dict, url: str) -> dict:
    """Adjust proxy env per CDN: ParadiseHill direct; XHamster SOCKS5 (no HTTP proxy)."""
    env = base_env.copy()
    if _is_paradisehill_cdn(url):
        # NordVPN exits get HTTP 503 from ParadiseHill media CDN — go direct.
        for key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy", "ALL_PROXY", "all_proxy"):
            env.pop(key, None)
        existing = env.get("NO_PROXY") or env.get("no_proxy") or ""
        bypass = "paradisehill.cc,.paradisehill.cc"
        env["NO_PROXY"] = f"{existing},{bypass}" if existing else bypass
        env["no_proxy"] = env["NO_PROXY"]
        return env
    if _is_xhamster_cdn(url):
        # ffmpeg cannot use Gluetun's HTTP proxy for xhcdn HLS (TLS errors).
        # Strip HTTP(S)_PROXY so -socks / ALL_PROXY SOCKS5 is used instead.
        for key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
            env.pop(key, None)
        socks = SCRAPE_SOCKS_PROXY or env.get("ALL_PROXY") or env.get("all_proxy") or ""
        if socks and "socks" in socks.lower():
            env["ALL_PROXY"] = socks
            env["all_proxy"] = socks
        else:
            env.pop("ALL_PROXY", None)
            env.pop("all_proxy", None)
        return env
    return env


def _wget_cdn_cmd(dest: str, cdn_url: str, referer: str = "") -> list[str]:
    """wget with browser-like headers; Referer helps some adult CDNs."""
    cmd = ["wget", "-q", "--no-check-certificate", "--timeout=60", "--tries=1"]
    if referer:
        cmd += ["--referer", referer]
    cmd += [
        "--header", f"User-Agent: {_DOWNLOAD_UA}",
        "--header", "Accept: */*",
        "-O", dest, str(cdn_url),
    ]
    return cmd


def _run_wget_cdn(
    dest: str,
    cdn_url: str,
    dl_env: dict,
    referer: str = "",
    timeout: int | None = None,
) -> subprocess.CompletedProcess | None:
    """
    Download one CDN URL with wget. ParadiseHill hosts are serialized and
    retried — parallel hits return HTTP errors and 0-byte files.
    """
    timeout = timeout if timeout is not None else DOWNLOAD_TIMEOUT
    env = _dl_env_for_url(dl_env, cdn_url)
    cmd = _wget_cdn_cmd(dest, cdn_url, referer=referer)
    is_ph = _is_paradisehill_cdn(cdn_url)
    attempts = _PH_CDN_RETRIES if is_ph else 1
    last: subprocess.CompletedProcess | None = None
    lock = _PH_CDN_SEMAPHORE if is_ph else None

    for attempt in range(1, attempts + 1):
        if os.path.exists(dest):
            try:
                os.remove(dest)
            except OSError:
                pass
        if lock:
            lock.acquire()
        try:
            last = subprocess.run(cmd, capture_output=True, timeout=timeout, env=env)
        finally:
            if lock:
                lock.release()
        size = os.path.getsize(dest) if os.path.exists(dest) else 0
        if size > 100_000:
            return last
        if attempt < attempts:
            time.sleep(min(30.0, 2.0 * attempt))
    return last


def _disk_free_mb(path: str = "/tmp") -> int:
    try:
        st = os.statvfs(path)
        return (st.f_bavail * st.f_frsize) // (1024 * 1024)
    except OSError:
        return 0


def _min_download_bytes(duration_sec: int | float | None) -> int:
    """
    Soft size hint for truncated downloads that still clear a tiny absolute floor.

    Failed/interrupted HLS often leaves 128KiB–512KiB stubs that used to pass
    the old 100KB check and get marked READY — those play as broken videos.

    The duration-scaled value (~200 kbps) is a fast path only: many complete
    low-bitrate encodes (esp. Eporner) land under it and must be accepted via
    ffprobe duration instead of rejected as "too small".
    """
    floor = 2_000_000  # 2 MiB absolute minimum
    if duration_sec and float(duration_sec) > 0:
        # ~200 kbps ≈ 25 KB/s — typical 480p floor; not a hard reject threshold
        return max(floor, int(float(duration_sec) * 25_000))
    return floor


def _duration_looks_complete(
    path: str, duration_sec: int | float | None = None
) -> tuple[bool, str]:
    """
    Verify a download by probed playable length when byte size is inconclusive.
    Returns (ok, reason). reason is "" when ok.
    """
    probed = media.probe_duration(path)
    if not probed:
        return False, "unreadable"
    if duration_sec and float(duration_sec) > 0:
        expected = float(duration_sec)
        if probed < expected * 0.5:
            return False, f"duration too short (probed {probed:.0f}s vs expected {int(expected)}s)"
        return True, ""
    # No expected length — accept anything that probes as real video (>= 30s).
    if probed >= 30:
        return True, ""
    return False, f"duration too short (probed {probed:.0f}s)"


def _download_looks_complete(path: str, duration_sec: int | float | None = None) -> tuple[bool, str]:
    """Return (ok, reason) after size (+ duration) sanity checks."""
    if not os.path.exists(path):
        return False, "missing"
    size = os.path.getsize(path)
    # Absolute stub floor — interrupted HLS often leaves sub-2MiB junk.
    if size < 2_000_000:
        return False, f"too small ({size} bytes)"

    need = _min_download_bytes(duration_sec)
    if size >= need:
        # Size looks healthy; still catch truncated long downloads via probe.
        if duration_sec and float(duration_sec) >= 120:
            ok, reason = _duration_looks_complete(path, duration_sec)
            if not ok and reason != "unreadable":
                return False, reason
        return True, "ok"

    # Under the bitrate heuristic: do not reject on bytes alone. Complete
    # low-quality encodes are often well below ~200 kbps for the claimed length.
    ok, reason = _duration_looks_complete(path, duration_sec)
    if ok:
        return True, "ok"
    if reason == "unreadable":
        return False, f"too small ({size} bytes, need >= {need})"
    return False, reason


def _download_eporner(page_url: str, dload_url: str, dest: str, dl_env: dict) -> tuple[bool, subprocess.CompletedProcess | None]:
    """Download via Eporner /dload/ redirect using a browser-impersonated session."""
    import time
    last_err = ""
    for attempt in range(3):
        ok, err = _download_eporner_once(page_url, dload_url, dest, dl_env)
        if ok:
            return True, None
        last_err = err
        if attempt < 2:
            time.sleep(5 * (attempt + 1))
    return False, None


def _download_eporner_once(page_url: str, dload_url: str, dest: str, dl_env: dict) -> tuple[bool, str]:
    proxy = SCRAPE_PROXY or None
    proxies = {"http": proxy, "https": proxy} if proxy else None
    try:
        from curl_cffi import requests as cr
        session = cr.Session(impersonate="chrome120")
        session.get(page_url, timeout=30, proxies=proxies)
        resp = session.get(
            dload_url, timeout=DOWNLOAD_LONG_TIMEOUT, proxies=proxies,
            allow_redirects=True, stream=True,
        )
        ctype = (resp.headers.get("content-type") or "").lower()
        if resp.status_code != 200 or "text/html" in ctype:
            return False, f"HTTP {resp.status_code} ctype={ctype[:40]}"
        expected = int(resp.headers.get("content-length") or 0)
        with open(dest, "wb") as fh:
            for chunk in resp.iter_content(1024 * 1024):
                if chunk:
                    fh.write(chunk)
        size = os.path.getsize(dest) if os.path.exists(dest) else 0
        if size <= 100_000:
            return False, f"too small ({size} bytes)"
        if expected and size < expected * 0.95:
            return False, f"incomplete ({size}/{expected} bytes)"
        return True, ""
    except Exception as e:
        if os.path.exists(dest):
            try:
                os.remove(dest)
            except OSError:
                pass
        return False, str(e)


def _clean_download_artifacts(dest_dir: str) -> None:
    """Remove partial downloads before a retry."""
    dest = os.path.join(dest_dir, "video.mp4")
    if os.path.exists(dest):
        try:
            os.remove(dest)
        except OSError:
            pass
    try:
        names = os.listdir(dest_dir)
    except OSError:
        return
    for name in names:
        if name.startswith("part_") or name.startswith("dl.") or name == "concat.txt":
            try:
                os.remove(os.path.join(dest_dir, name))
            except OSError:
                pass


def _refresh_video_download_urls(video: dict, source_site: str, attempt: int) -> None:
    url = video.get("url") or ""
    refreshed = refresh_download_urls(url, source_site)
    if refreshed:
        apply_download_urls(video, refreshed)
        apply_source_metadata(video, refreshed)
    _event(
        "info",
        "download_urls_refreshed",
        attempt=attempt,
        hasCdn=bool(video.get("_cdn_url")),
        hasM3u8=bool(video.get("_m3u8_base_url")),
        hasParts=bool(video.get("_part_urls")),
        url=url[:200],
    )


def _fail_reason_for_download(reason: str, extra: dict) -> str:
    """Normalize geo-block failures to a clear admin-facing reason."""
    if gluetun_vpn.is_geo_blocked(reason, extra.get("stderr")):
        return gluetun_vpn.geo_block_fail_reason()
    return reason


def _maybe_rotate_after_geo_block(video, dest_dir, source_site, run, reason, extra) -> bool:
    """
    On HTTP 451 / geo-block, ask Gluetun to reconnect. Returns True if the
    caller should retry the download once on the (possibly) new exit.
    """
    if not gluetun_vpn.is_geo_blocked(reason, extra.get("stderr")):
        return False
    run_id = run.get("id") if isinstance(run, dict) else None
    _event(
        "warning",
        "download_geo_blocked",
        reason=str(reason)[:300],
        method=extra.get("method"),
        **_video_ctx(video, run, source_site),
    )
    rotated = gluetun_vpn.request_rotate(run_id=run_id)
    if not rotated:
        return False
    _clean_download_artifacts(dest_dir)
    return True


def _download_with_retries(video, dest_dir, source_site, run) -> tuple[bool, str, dict]:
    """Download with fresh source URLs on each attempt; yt-dlp after fast-path retries."""
    last_reason = "unknown"
    last_extra: dict = {}
    geo_rotate_retried = False

    for attempt in range(1, DOWNLOAD_ATTEMPTS + 1):
        if attempt > 1:
            _clean_download_artifacts(dest_dir)
            time.sleep(DOWNLOAD_RETRY_DELAY_SEC * (attempt - 1))

        _refresh_video_download_urls(video, source_site, attempt)
        ok, reason, extra = _download(video, dest_dir, force_ytdlp=False)
        if ok:
            if attempt > 1:
                extra = {**extra, "attempt": attempt}
            return True, reason, extra

        # One post-rotate retry for this attempt (process-wide lock/cooldown/cap).
        if not geo_rotate_retried and _maybe_rotate_after_geo_block(
            video, dest_dir, source_site, run, reason, extra
        ):
            geo_rotate_retried = True
            _refresh_video_download_urls(video, source_site, attempt)
            ok, reason, extra = _download(video, dest_dir, force_ytdlp=False)
            if ok:
                return True, reason, {**extra, "attempt": attempt, "vpnRotated": True}
            extra = {**extra, "vpnRotated": True}

        last_reason = _fail_reason_for_download(reason, extra)
        last_extra = {**extra, "attempt": attempt}
        _event(
            "warning",
            "download_attempt_failed",
            attempt=attempt,
            maxAttempts=DOWNLOAD_ATTEMPTS,
            reason=str(last_reason)[:300],
            method=extra.get("method"),
            exitCode=extra.get("exitCode"),
            stderr=str(extra.get("stderr") or "")[:400] or None,
            **_video_ctx(video, run, source_site),
        )

    # yt-dlp cannot extract ParadiseHill film pages; skip the useless fallback.
    if source_site == "ParadiseHill" and (
        video.get("_part_urls") or video.get("_cdn_url")
    ):
        return False, last_reason, {
            **last_extra,
            "attempts": DOWNLOAD_ATTEMPTS,
            "fallback": "skipped-ytdlp",
        }

    _clean_download_artifacts(dest_dir)
    _refresh_video_download_urls(video, source_site, DOWNLOAD_ATTEMPTS + 1)
    ok, reason, extra = _download(video, dest_dir, force_ytdlp=True)
    if ok:
        return True, reason, {**extra, "attempt": DOWNLOAD_ATTEMPTS + 1, "fallback": "yt-dlp"}

    if not geo_rotate_retried and _maybe_rotate_after_geo_block(
        video, dest_dir, source_site, run, reason, extra
    ):
        _refresh_video_download_urls(video, source_site, DOWNLOAD_ATTEMPTS + 1)
        ok, reason, extra = _download(video, dest_dir, force_ytdlp=True)
        if ok:
            return True, reason, {
                **extra,
                "attempt": DOWNLOAD_ATTEMPTS + 1,
                "fallback": "yt-dlp",
                "vpnRotated": True,
            }
        extra = {**extra, "vpnRotated": True}

    fail_reason = _fail_reason_for_download(reason, extra)
    return False, fail_reason, {**extra, "attempts": DOWNLOAD_ATTEMPTS + 1, "fallback": "yt-dlp"}


# ── Downloaders ───────────────────────────────────────────────────────
def _download(video, dest_dir, force_ytdlp: bool = False) -> tuple[bool, str, dict]:
    """
    Download source video to dest_dir/video.mp4.
    Returns (ok, reason, extra) where extra may hold method/stderr for logging.
    """
    os.makedirs(dest_dir, exist_ok=True)
    dest = os.path.join(dest_dir, "video.mp4")
    duration_hint = video.get("duration_sec")
    cached_ok, cached_reason = _download_looks_complete(dest, duration_hint)
    if cached_ok:
        return True, "cached", {"method": "cache"}
    if os.path.exists(dest):
        # Stale truncated cache from a prior failed attempt.
        try:
            os.remove(dest)
        except OSError:
            pass

    free_mb = _disk_free_mb(dest_dir)
    if free_mb and free_mb < 2048:
        return False, f"insufficient disk space ({free_mb}MB free)", {"method": "disk-check"}

    m3u8 = None if force_ytdlp else video.get("_m3u8_base_url")
    cdn = None if force_ytdlp else video.get("_cdn_url")
    parts = None if force_ytdlp else video.get("_part_urls")
    url = video.get("url") or ""
    last_result = None
    dl_env = os.environ.copy()
    if SCRAPE_PROXY:
        dl_env["HTTP_PROXY"] = SCRAPE_PROXY
        dl_env["HTTPS_PROXY"] = SCRAPE_PROXY
        dl_env["http_proxy"] = SCRAPE_PROXY
        dl_env["https_proxy"] = SCRAPE_PROXY
    try:
        if parts and isinstance(parts, list) and len(parts) > 1:
            method = "wget-concat"
            part_files = []
            for i, part_url in enumerate(parts):
                if not part_url:
                    continue
                pf = os.path.join(dest_dir, f"part_{i:03d}.mp4")
                last_result = _run_wget_cdn(pf, str(part_url), dl_env, referer=url)
                if not (os.path.exists(pf) and os.path.getsize(pf) > 100_000):
                    size = os.path.getsize(pf) if os.path.exists(pf) else 0
                    return False, f"part {i + 1} missing or too small ({size} bytes)", {
                        "method": method,
                        "exitCode": last_result.returncode if last_result else None,
                        "stderr": _stderr_tail(last_result),
                    }
                part_files.append(pf)
            if len(part_files) < 2:
                return False, "multi-part download produced fewer than 2 files", {"method": method}
            list_file = os.path.join(dest_dir, "concat.txt")
            with open(list_file, "w", encoding="utf-8") as fh:
                for pf in part_files:
                    fh.write(f"file '{pf}'\n")
            cmd = ["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", list_file, "-c", "copy", dest]
            last_result = subprocess.run(cmd, capture_output=True, timeout=DOWNLOAD_LONG_TIMEOUT, env=dl_env)
        elif m3u8:
            method = "ffmpeg-m3u8"
            ok, last_result, quality = _download_m3u8(
                m3u8, dest, dl_env, duration_sec=duration_hint,
            )
            if not ok:
                return False, "m3u8 download failed at all qualities", {
                    "method": method,
                    "exitCode": last_result.returncode if last_result else None,
                    "stderr": _stderr_tail(last_result),
                }
            method = f"ffmpeg-m3u8-{quality}"
        elif cdn:
            if "eporner.com/dload/" in cdn:
                method = "curl-dload"
                ok, last_result = _download_eporner(url, cdn, dest, dl_env)
                if not ok:
                    return False, "eporner dload download failed", {
                        "method": method,
                        "stderr": _stderr_tail(last_result),
                    }
            else:
                method = "wget-cdn"
                last_result = _run_wget_cdn(dest, cdn, dl_env, referer=url)
        else:
            method = "yt-dlp"
            tmp = os.path.join(dest_dir, "dl.%(ext)s")
            cmd = ["yt-dlp", "--no-playlist", "--merge-output-format", "mp4",
                   "-f", YTDLP_FORMAT,
                   "-o", tmp, "--socket-timeout", "30", "--retries", "3", url]
            if SCRAPE_PROXY:
                cmd[1:1] = ["--proxy", SCRAPE_PROXY]
            last_result = subprocess.run(cmd, capture_output=True, timeout=DOWNLOAD_LONG_TIMEOUT, env=dl_env)
            ok_dest, _ = _download_looks_complete(dest, duration_hint)
            if not ok_dest:
                for f in os.listdir(dest_dir):
                    if f.startswith("dl."):
                        shutil.move(os.path.join(dest_dir, f), dest)
                        break

        ok, reason = _download_looks_complete(dest, duration_hint)
        if ok:
            return True, "ok", {"method": method}

        size = os.path.getsize(dest) if os.path.exists(dest) else 0
        stderr = _stderr_tail(last_result)
        rc = last_result.returncode if last_result else None
        return False, reason if reason != "missing" else f"output missing or too small ({size} bytes)", {
            "method": method,
            "exitCode": rc,
            "stderr": stderr,
        }
    except subprocess.TimeoutExpired as e:
        err = ""
        if e.stderr:
            err = (e.stderr.decode("utf-8", "ignore") if isinstance(e.stderr, bytes) else str(e.stderr))[-400:]
        return False, f"timeout after {e.timeout}s", {
            "method": locals().get("method", "unknown"),
            "stderr": err,
        }
    except Exception as e:
        return False, str(e), {"method": locals().get("method", "unknown"), "stderr": _stderr_tail(last_result)}


def _process_one(run, source_site, video) -> ProcessOutcome:
    """
    Download + save one video. Returns outcome with optional reason/stage.

    Opens short-lived DB connections around DB work only so threads do not hold
    a Postgres slot for the duration of multi-hour CDN downloads.
    """
    url = video.get("url") or ""
    conn = db.connect()
    try:
        if db.get_run_status(conn, run["id"]) == "STOPPED":
            return ProcessOutcome("skip", "Run stopped by admin", "stopped")
        if db.video_exists(conn, url):
            return ProcessOutcome("skip", "Already in catalog", "catalog")
    except Exception as e:
        _log_video_fail("process", video, run, source_site, e,
                        errorType=type(e).__name__,
                        traceback=traceback.format_exc()[-800:])
        return ProcessOutcome("fail", str(e)[:500], "process")
    finally:
        try:
            conn.close()
        except Exception:
            pass

    site_id = run["siteId"]
    tmp_dir = tempfile.mkdtemp(prefix="scrape_")
    try:
        ok, reason, dl_extra = _download_with_retries(video, tmp_dir, source_site, run)
        if not ok:
            _log_video_fail("download", video, run, source_site, reason, **dl_extra)
            return ProcessOutcome("fail", str(reason)[:500], "download")

        video_path = os.path.join(tmp_dir, "video.mp4")
        _normalize_downloaded_video(video_path)
        duration = video.get("duration_sec") or media.probe_duration(video_path)
        if not duration:
            _log_video_fail("probe_duration", video, run, source_site,
                            "could not determine video duration")
            return ProcessOutcome("fail", "Could not determine video duration", "probe_duration")

        preview = os.path.join(tmp_dir, "preview.mp4")
        thumb = os.path.join(tmp_dir, "thumbnail.jpg")
        sprite = os.path.join(tmp_dir, "storyboard.jpg")
        vtt = os.path.join(tmp_dir, "storyboard.vtt")

        if not media.make_preview(video_path, preview, duration=duration):
            _log_video_fail("make_preview", video, run, source_site, "ffmpeg preview generation failed")
            return ProcessOutcome("fail", "Preview generation failed", "make_preview")
        if not media.make_thumbnail(video_path, thumb, video.get("thumbnail", "")):
            _log_video_fail("make_thumbnail", video, run, source_site, "thumbnail generation failed")
            return ProcessOutcome("fail", "Thumbnail generation failed", "make_thumbnail")
        storyboard_ok = media.make_storyboard(video_path, sprite, vtt, duration)
        if not storyboard_ok:
            _event("warning", "storyboard_skipped", reason="storyboard generation failed",
                   **_video_ctx(video, run, source_site))

        conn = db.connect()
        try:
            if db.get_run_status(conn, run["id"]) == "STOPPED":
                return ProcessOutcome("skip", "Run stopped by admin", "stopped")
            if db.video_exists(conn, url):
                return ProcessOutcome("skip", "Already in catalog", "catalog")

            keys = dict(v=None, t=None, p=None, sb=None, vtt=None, hls=None)
            # site_id = run storage/origin (S3 paths); VideoSite covers all publish targets.
            vid, slug, new_pornstar_ids = db.create_video(
                conn, site_id=site_id, source_url=url, title=video["title"],
                description=video.get("description"), duration_sec=duration,
                source_site=source_site, scrape_run_id=run["id"],
                s3_video_key=None, s3_thumb_key=None, s3_preview_key=None,
                s3_storyboard_key=None, s3_storyboard_vtt_key=None,
                tags=video.get("tags"), pornstars=video.get("pornstars"),
                categories=video.get("categories"),
                target_site_ids=run.get("targetSiteIds") or [site_id],
                source_upload_date=video.get("upload_date"),
            )
            _enqueue_pornstar_tpdb(new_pornstar_ids)

            if storage.configured():
                if HLS_ONLY_INGEST:
                    keys["hls"] = _package_and_upload_hls(site_id, vid, video_path, tmp_dir)
                    if not keys["hls"]:
                        # The row was inserted as READY with no media; hide it from the catalog.
                        db.set_video_status(conn, vid, "FAILED")
                        _log_video_fail("upload", video, run, source_site, "S3 HLS upload failed", videoId=vid)
                        return ProcessOutcome("fail", "S3 HLS upload failed", "upload")
                else:
                    keys["v"] = storage.upload(video_path, storage.key_video(site_id, vid), "video/mp4")
                    if not keys["v"]:
                        db.set_video_status(conn, vid, "FAILED")
                        _log_video_fail("upload", video, run, source_site, "S3 video upload failed", videoId=vid)
                        return ProcessOutcome("fail", "S3 video upload failed", "upload")
                if os.path.exists(thumb):
                    keys["t"] = storage.upload(thumb, storage.key_thumb(site_id, vid), "image/jpeg")
                if os.path.exists(preview):
                    keys["p"] = storage.upload(preview, storage.key_preview(site_id, vid), "video/mp4")
                if os.path.exists(sprite):
                    keys["sb"] = storage.upload(sprite, storage.key_storyboard(site_id, vid), "image/jpeg")
                if os.path.exists(vtt):
                    keys["vtt"] = storage.upload(vtt, storage.key_storyboard_vtt(site_id, vid), "text/vtt")
                if not HLS_ONLY_INGEST:
                    keys["hls"] = _package_and_upload_hls(site_id, vid, video_path, tmp_dir)
                with conn.cursor() as cur:
                    cur.execute(
                        'UPDATE "Video" SET "s3VideoKey"=%s,"s3ThumbKey"=%s,"s3PreviewKey"=%s,'
                        '"s3StoryboardKey"=%s,"s3StoryboardVttKey"=%s,"s3HlsMasterKey"=%s,"previewVersion"=%s WHERE id=%s',
                        (keys["v"], keys["t"], keys["p"], keys["sb"], keys["vtt"], keys["hls"], media.PREVIEW_VERSION, vid),
                    )
            else:
                local = os.path.join(ROOT, "downloads", vid)
                os.makedirs(local, exist_ok=True)
                for src, name in [(video_path, "video.mp4"), (preview, "thumbnail.mp4"), (thumb, "thumbnail.jpg")]:
                    if os.path.exists(src):
                        shutil.copy(src, os.path.join(local, name))

            _event("info", "video_added", slug=slug, videoId=vid, durationSec=duration, **_video_ctx(video, run, source_site))
            return ProcessOutcome("new")
        except Exception as e:
            _log_video_fail("process", video, run, source_site, e,
                            errorType=type(e).__name__,
                            traceback=traceback.format_exc()[-800:])
            return ProcessOutcome("fail", str(e)[:500], "process")
        finally:
            try:
                conn.close()
            except Exception:
                pass
    except Exception as e:
        _log_video_fail("process", video, run, source_site, e,
                        errorType=type(e).__name__,
                        traceback=traceback.format_exc()[-800:])
        return ProcessOutcome("fail", str(e)[:500], "process")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _normalize_downloaded_video(video_path: str) -> None:
    """Re-encode to web-friendly MP4 (2s GOP, faststart). In-place on success."""
    normalized = f"{video_path}.norm.mp4"
    if media.transcode_to_mp4(video_path, normalized):
        os.replace(normalized, video_path)


def _package_and_upload_hls(site_id: str, video_id: str, video_path: str, tmp_dir: str) -> str | None:
    hls_dir = os.path.join(tmp_dir, "hls")
    if not media.package_hls_from_mp4(video_path, hls_dir):
        return None
    if storage.configured():
        replacing = storage.object_exists(storage.key_hls_master(site_id, video_id))
        master = storage.upload_hls_dir(hls_dir, site_id, video_id)
        if master and replacing and not storage.invalidate_hls(site_id, video_id):
            _event("warning", "hls_cdn_invalidation_failed", videoId=video_id)
        return master
    return None


def _hls_backfill_queue_contains(r, video_id: str) -> bool:
    """True when video id is already waiting in the backfill queue."""
    try:
        pos = r.execute_command("LPOS", HLS_BACKFILL_QUEUE_KEY, video_id)
        return pos is not None
    except Exception:
        return False


def _reconcile_stale_hls_keys(conn) -> int:
    """Clear s3HlsMasterKey when the S3 playlist object no longer exists."""
    cleared = 0
    for row in db.list_videos_with_hls_key(conn):
        # HLS-only rows have nothing to fall back to; a failed HEAD must not orphan them.
        if not row.get("s3VideoKey"):
            continue
        hls_key = row.get("s3HlsMasterKey")
        if hls_key and not storage.object_exists(hls_key):
            db.clear_video_hls_master_key(conn, row["id"])
            cleared += 1
    return cleared


def _prune_hls_backfill_scheduled(r, pending_ids: set[str]) -> int:
    """Drop scheduled markers for videos that finished backfill."""
    removed = 0
    try:
        scheduled = r.smembers(HLS_BACKFILL_SCHEDULED_KEY)
    except Exception:
        return 0
    for raw in scheduled or []:
        vid = raw.decode() if isinstance(raw, bytes) else raw
        if vid not in pending_ids:
            if r.srem(HLS_BACKFILL_SCHEDULED_KEY, vid):
                removed += 1
    return removed


def seed_hls_backfill_queue(conn, r, *, force: bool = False) -> int:
    """
    Ensure every legacy (MP4-only) catalog video is queued for HLS backfill.

    Called on worker startup and periodically while idle. Safe across restarts:
    re-enqueues pending rows that are not locked and not already in the queue.
    """
    if not HLS_BACKFILL_ENABLED or not storage.configured():
        return 0

    stale = _reconcile_stale_hls_keys(conn)
    if stale:
        _event("info", "hls_backfill_stale_cleared", count=stale)

    pending_rows = db.list_videos_needing_hls_backfill(conn)
    pending_ids = {row["id"] for row in pending_rows}
    _prune_hls_backfill_scheduled(r, pending_ids)

    enqueued = 0
    skipped_no_mp4 = 0
    skipped_locked = 0
    skipped_queued = 0

    for row in pending_rows:
        vid = row["id"]
        site_id = row["siteId"]
        if force:
            r.srem(HLS_BACKFILL_SCHEDULED_KEY, vid)

        lock_key = f"{HLS_BACKFILL_LOCK_PREFIX}{vid}"
        if r.exists(lock_key):
            skipped_locked += 1
            continue

        mp4_key = storage.resolve_video_key(site_id, vid, row.get("s3VideoKey"))
        if not storage.object_exists(mp4_key):
            skipped_no_mp4 += 1
            continue

        if _hls_backfill_queue_contains(r, vid):
            skipped_queued += 1
            r.sadd(HLS_BACKFILL_SCHEDULED_KEY, vid)
            continue

        r.sadd(HLS_BACKFILL_SCHEDULED_KEY, vid)
        r.rpush(HLS_BACKFILL_QUEUE_KEY, vid)
        enqueued += 1

    if enqueued or stale or force:
        _event(
            "info", "hls_backfill_seeded",
            enqueued=enqueued, pending=len(pending_rows), staleCleared=stale,
            skippedLocked=skipped_locked, skippedQueued=skipped_queued,
            skippedNoMp4=skipped_no_mp4,
        )
    return enqueued


def purge_mp4_if_hls(conn, r, *, video_id=None, execute=False, limit=None, workers=8) -> dict:
    """
    Drop the stored MP4 for READY videos whose HLS rendition verifies on S3.
    Dry-run unless execute=True. Never touches hls/, thumbs, preview or storyboard.
    The DB key is cleared before the delete so a failed delete leaves an orphan
    object rather than a row pointing at a missing MP4.
    """
    from concurrent.futures import ThreadPoolExecutor

    rows = db.list_videos_for_mp4_purge(conn, video_id)
    if limit:
        rows = rows[:limit]
    stats = {"candidates": len(rows), "purged": 0, "skipped": 0, "bytes": 0, "errors": 0}
    _event("info", "mp4_purge_start", execute=execute, candidates=len(rows), videoId=video_id)

    def check(v):
        expected_master = storage.key_hls_master(v["siteId"], v["id"])
        if v["s3HlsMasterKey"] != expected_master:
            return v, False, "unexpected_master_key", []
        ok, reason = storage.verify_hls(v["s3HlsMasterKey"], v.get("durationSec"), v["s3VideoKey"])
        if not ok:
            return v, False, reason, []
        keys = []
        for key in dict.fromkeys([v["s3VideoKey"], storage.key_video(v["siteId"], v["id"])]):
            if "/hls/" in key or not key.endswith(".mp4") or key.endswith("/preview.mp4"):
                return v, False, f"refusing_key:{key}", []
            keys.append((key, storage.object_size(key) or 0))
        return v, True, "ok", keys

    with ThreadPoolExecutor(max_workers=max(1, workers)) as ex:
        for v, ok, reason, keys in ex.map(check, rows):
            if not ok:
                stats["skipped"] += 1
                _event("warning", "mp4_purge_skip", videoId=v["id"], reason=reason)
                continue
            if r is not None and r.exists(f"{HLS_BACKFILL_LOCK_PREFIX}{v['id']}"):
                stats["skipped"] += 1
                _event("warning", "mp4_purge_skip", videoId=v["id"], reason="hls_backfill_locked")
                continue
            size = sum(s for _, s in keys)
            if not execute:
                stats["purged"] += 1
                stats["bytes"] += size
                _event("info", "mp4_purge_dry_run", videoId=v["id"], keys=[k for k, _ in keys], bytes=size)
                continue
            try:
                if not db.clear_video_s3_video_key(conn, v["id"], v["s3VideoKey"]):
                    stats["skipped"] += 1
                    _event("warning", "mp4_purge_skip", videoId=v["id"], reason="row_changed")
                    continue
                for key, _ in keys:
                    storage.delete(key)
                stats["purged"] += 1
                stats["bytes"] += size
                _event("info", "mp4_purged", videoId=v["id"], keys=[k for k, _ in keys], bytes=size)
            except Exception as e:  # noqa: BLE001
                stats["errors"] += 1
                _event("error", "mp4_purge_failed", videoId=v["id"], error=str(e)[:300])

    stats["gib"] = round(stats["bytes"] / 1024 ** 3, 2)
    _event("info", "mp4_purge_done", execute=execute, **stats)
    return stats


def process_hls_backfill(conn, video_id: str, r) -> None:
    """
    Download an existing S3 MP4, normalize (2s GOP + faststart), package HLS,
    re-upload to S3, and set s3HlsMasterKey.
    """
    v = db.load_video_hls_backfill(conn, video_id)
    if not v:
        _event("warning", "hls_backfill_not_found", videoId=video_id)
        return
    if v.get("s3HlsMasterKey"):
        if storage.object_exists(v["s3HlsMasterKey"]) or not v.get("s3VideoKey"):
            return
        db.clear_video_hls_master_key(conn, video_id)
        _event("warning", "hls_backfill_stale_key", videoId=video_id)

    site_id = v["siteId"]
    s3_key = storage.resolve_video_key(site_id, video_id, v.get("s3VideoKey"))
    if not s3_key:
        _event("warning", "hls_backfill_no_source", videoId=video_id)
        return
    if not storage.object_exists(s3_key):
        _event("warning", "hls_backfill_mp4_missing", videoId=video_id, s3Key=s3_key)
        return

    lock_key = f"{HLS_BACKFILL_LOCK_PREFIX}{video_id}"
    if not r.set(lock_key, "1", nx=True, ex=HLS_BACKFILL_LOCK_SEC):
        _event("info", "hls_backfill_skip_locked", videoId=video_id)
        return

    tmp_dir = tempfile.mkdtemp(prefix="hls_backfill_")
    failed = False
    try:
        free_mb = _disk_free_mb(tmp_dir)
        if free_mb and free_mb < 4096:
            _event("warning", "hls_backfill_disk_low", videoId=video_id, freeMb=free_mb)
            failed = True
            return

        video_path = os.path.join(tmp_dir, "video.mp4")
        _event("info", "hls_backfill_start", videoId=video_id, s3Key=s3_key)
        if not storage.download(s3_key, video_path):
            _event("warning", "hls_backfill_download_failed", videoId=video_id)
            failed = True
            return

        _normalize_downloaded_video(video_path)

        if not HLS_ONLY_INGEST and not storage.upload(
            video_path, storage.key_video(site_id, video_id), "video/mp4"
        ):
            _event("warning", "hls_backfill_upload_mp4_failed", videoId=video_id)
            failed = True
            return

        hls_master = _package_and_upload_hls(site_id, video_id, video_path, tmp_dir)
        if not hls_master:
            _event("warning", "hls_backfill_hls_failed", videoId=video_id)
            failed = True
            return

        db.update_video_hls_backfill(conn, video_id, s3_hls_master_key=hls_master)
        r.srem(HLS_BACKFILL_SCHEDULED_KEY, video_id)
        _event("info", "hls_backfill_done", videoId=video_id, hlsKey=hls_master)
    except Exception as e:  # noqa: BLE001
        failed = True
        _event(
            "warning", "hls_backfill_failed", videoId=video_id, reason=str(e)[:500],
            errorType=type(e).__name__, traceback=traceback.format_exc()[-800:],
        )
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        r.delete(lock_key)
        if failed:
            r.srem(HLS_BACKFILL_SCHEDULED_KEY, video_id)


def process_creator_upload(conn, video_id: str):
    """
    Process a creator upload that the web app streamed to the shared volume:
    normalize to MP4, generate preview/thumbnail/storyboard, upload to S3 under
    the video id (matching the CDN key scheme), then mark the video READY.
    """
    v = db.load_video(conn, video_id)
    if not v:
        _event("warning", "creator_not_found", videoId=video_id)
        return
    src = os.path.join(UPLOAD_DIR, video_id, "source")
    if not os.path.exists(src):
        _event("warning", "creator_source_missing", videoId=video_id, path=src)
        db.set_video_status(conn, video_id, "FAILED")
        return

    site_id = v["siteId"]
    db.set_video_status(conn, video_id, "PROCESSING")
    _event("info", "creator_start", videoId=video_id)
    tmp_dir = tempfile.mkdtemp(prefix="upload_")
    try:
        video_path = os.path.join(tmp_dir, "video.mp4")
        if not media.transcode_to_mp4(src, video_path):
            # Fallback: keep the original bytes if transcode failed but the file
            # is likely already a playable mp4.
            shutil.copy(src, video_path)
            _normalize_downloaded_video(video_path)
        duration = v.get("durationSec") or media.probe_duration(video_path)

        preview = os.path.join(tmp_dir, "preview.mp4")
        thumb = os.path.join(tmp_dir, "thumbnail.jpg")
        sprite = os.path.join(tmp_dir, "storyboard.jpg")
        vtt = os.path.join(tmp_dir, "storyboard.vtt")
        media.make_preview(video_path, preview, duration=duration or 0)
        media.make_thumbnail(video_path, thumb, "")
        media.make_storyboard(video_path, sprite, vtt, duration or 0)

        keys = dict(v=None, t=None, p=None, sb=None, vtt=None, hls=None)
        if storage.configured():
            if HLS_ONLY_INGEST:
                keys["hls"] = _package_and_upload_hls(site_id, video_id, video_path, tmp_dir)
                if not keys["hls"]:
                    _event("warning", "creator_failed", videoId=video_id, stage="hls_upload")
                    db.set_video_status(conn, video_id, "FAILED")
                    return
            else:
                keys["v"] = storage.upload(video_path, storage.key_video(site_id, video_id), "video/mp4")
            if os.path.exists(thumb):
                keys["t"] = storage.upload(thumb, storage.key_thumb(site_id, video_id), "image/jpeg")
            if os.path.exists(preview):
                keys["p"] = storage.upload(preview, storage.key_preview(site_id, video_id), "video/mp4")
            if os.path.exists(sprite):
                keys["sb"] = storage.upload(sprite, storage.key_storyboard(site_id, video_id), "image/jpeg")
            if os.path.exists(vtt):
                keys["vtt"] = storage.upload(vtt, storage.key_storyboard_vtt(site_id, video_id), "text/vtt")
            if not HLS_ONLY_INGEST:
                keys["hls"] = _package_and_upload_hls(site_id, video_id, video_path, tmp_dir)
        else:
            # Dev fallback: keep files under downloads/{id}/ for local API routes.
            local = os.path.join(ROOT, "downloads", video_id)
            os.makedirs(local, exist_ok=True)
            for s, name in [(video_path, "video.mp4"), (preview, "thumbnail.mp4"), (thumb, "thumbnail.jpg")]:
                if os.path.exists(s):
                    shutil.copy(s, os.path.join(local, name))

        db.update_video_media(
            conn, video_id,
            s3_video_key=keys["v"], s3_thumb_key=keys["t"], s3_preview_key=keys["p"],
            s3_storyboard_key=keys["sb"], s3_storyboard_vtt_key=keys["vtt"],
            s3_hls_master_key=keys["hls"],
            duration_sec=duration, status="READY",
            preview_version=media.PREVIEW_VERSION,
        )
        _event("info", "creator_ready", videoId=video_id, durationSec=duration)
    except Exception as e:
        _event("warning", "creator_failed", videoId=video_id, reason=str(e)[:500],
               errorType=type(e).__name__, traceback=traceback.format_exc()[-800:])
        db.set_video_status(conn, video_id, "FAILED")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        shutil.rmtree(os.path.join(UPLOAD_DIR, video_id), ignore_errors=True)


def _resolve_source_video(conn, video_id: str, site_id: str, s3_video_key: str | None, dest: str,
                          s3_hls_master_key: str | None = None) -> bool:
    """Copy or download the full video to dest for media regeneration."""
    if storage.configured() and (s3_video_key or s3_hls_master_key):
        if storage.download_source(site_id, video_id, s3_video_key, s3_hls_master_key, dest):
            return True
    for name in ("video.mp4", "preview.mp4"):
        local = os.path.join(ROOT, "downloads", video_id, name)
        if os.path.exists(local) and os.path.getsize(local) > 10_000:
            shutil.copy(local, dest)
            return True
    return False


def _parse_preview_queue_item(raw: str) -> tuple[str, str | None, bool]:
    """
    Queue payloads are either a bare video id (admin button) or JSON:
    {"videoId":"...","jobId":"...","previewOnly":true}
    Returns (video_id, job_id, preview_only).
    """
    text = (raw or "").strip()
    if text.startswith("{"):
        try:
            payload = json.loads(text)
            vid = str(payload.get("videoId") or payload.get("id") or "").strip()
            if vid:
                job_id = payload.get("jobId") or payload.get("job_id")
                preview_only = bool(payload.get("previewOnly", payload.get("preview_only", False)))
                return vid, (str(job_id) if job_id else None), preview_only
        except (json.JSONDecodeError, TypeError, ValueError):
            pass
    return text, None, False


def _preview_job_redis_key(job_id: str) -> str:
    return f"{PREVIEW_JOB_KEY_PREFIX}{job_id}"


def _preview_job_note(r, job_id: str | None, field: str) -> dict | None:
    """Increment a job counter and return {total,done,failed,remaining}."""
    if not r or not job_id:
        return None
    key = _preview_job_redis_key(job_id)
    try:
        r.hincrby(key, field, 1)
        data = r.hgetall(key) or {}
    except Exception:  # noqa: BLE001
        return None

    decoded = {}
    for k, v in data.items():
        kk = k.decode() if isinstance(k, bytes) else k
        vv = v.decode() if isinstance(v, bytes) else v
        try:
            decoded[kk] = int(vv)
        except (TypeError, ValueError):
            decoded[kk] = 0

    total = decoded.get("total", 0)
    done = decoded.get("done", 0)
    failed = decoded.get("failed", 0)
    return {
        "total": total,
        "done": done,
        "failed": failed,
        "remaining": max(0, total - done - failed),
    }


def _preview_job_maybe_progress(r, job_id: str | None, stats: dict | None):
    if not job_id or not stats:
        return
    finished = stats["done"] + stats["failed"]
    total = stats["total"]
    if finished == total and total > 0:
        _event("info", "preview_backfill_done", jobId=job_id, **stats)
        return
    if finished == 1 or finished % PREVIEW_PROGRESS_EVERY == 0:
        _event("info", "preview_backfill_progress", jobId=job_id, **stats)


def _redis_client():
    import redis as redis_lib
    return redis_lib.from_url(os.environ.get("REDIS_URL", "redis://localhost:6379"))


def seed_preview_backfill_queue(conn, r) -> tuple[str, int]:
    """
    Enqueue every READY video with a preview + source under one jobId.
    Clears any leftover preview:queue items first so a re-seed is clean.
    Returns (job_id, enqueued_count). Prints jobId for terminal copy/paste.
    """
    job_id = f"preview-backfill-{time.strftime('%Y%m%d-%H%M%S')}"
    ids = db.list_videos_for_preview_backfill(conn)
    key = _preview_job_redis_key(job_id)
    cleared = int(r.delete(PREVIEW_QUEUE_KEY) or 0)
    pipe = r.pipeline()
    pipe.delete(key)
    pipe.hset(key, mapping={"total": len(ids), "done": 0, "failed": 0})
    pipe.expire(key, 60 * 60 * 24 * 14)  # keep counters two weeks
    for vid in ids:
        pipe.rpush(
            PREVIEW_QUEUE_KEY,
            json.dumps({"videoId": vid, "jobId": job_id, "previewOnly": True}),
        )
    pipe.execute()
    _event(
        "info",
        "preview_backfill_start",
        jobId=job_id,
        total=len(ids),
        clearedQueue=bool(cleared),
    )
    print(job_id, flush=True)
    return job_id, len(ids)


def process_regenerate_preview(
    conn,
    video_id: str,
    job_id: str | None = None,
    preview_only: bool = False,
):
    """
    Rebuild hover preview (v4). Admin regenerations also refresh storyboard/thumb
    unless preview_only=True (catalog backfill — HLS windows, preview MP4 only).
    """
    # Allow queue payload to be passed as the first positional string.
    if isinstance(video_id, str) and (video_id.startswith("{") or "\n" in video_id):
        video_id, job_id, preview_only = _parse_preview_queue_item(video_id)

    log_ctx = {"videoId": video_id}
    if job_id:
        log_ctx["jobId"] = job_id

    v = db.load_video_media(conn, video_id)
    if not v:
        _event("warning", "preview_regen_not_found", **log_ctx)
        r = None
        try:
            r = _redis_client()
        except Exception:  # noqa: BLE001
            pass
        stats = _preview_job_note(r, job_id, "failed")
        _preview_job_maybe_progress(r, job_id, stats)
        return

    site_id = v["siteId"]
    duration = v.get("durationSec") or 0
    hls_key = v.get("s3HlsMasterKey")
    if duration <= 0 and storage.configured() and hls_key:
        probed = storage.hls_playlist_duration(hls_key)
        if probed and probed > 0:
            duration = int(probed)
    compiled = (
        v.get("sourceSite") == "VideoEditor"
        or str(v.get("sourceUrl") or "").startswith("editor-compile://")
    )
    # Catalog backfill is always preview-only; admin single-id keeps full media refresh
    # unless explicitly flagged. Compiled ads keep thumb re-cut when not preview_only.
    _event(
        "info",
        "preview_regen_start",
        **log_ctx,
        durationSec=duration,
        previewVersion=v.get("previewVersion"),
        previewOnly=preview_only,
        targetVersion=media.PREVIEW_VERSION,
    )

    tmp_dir = tempfile.mkdtemp(prefix="preview_regen_")
    r = None
    counted = False
    success = False
    try:
        try:
            r = _redis_client()
        except Exception:  # noqa: BLE001
            r = None

        preview = os.path.join(tmp_dir, "preview.mp4")
        made = False
        source_mode = "none"
        thumb = None
        sprite = None
        vtt = None
        storyboard_ok = False

        # Prefer HLS window fetch — no full-video download.
        if storage.configured() and hls_key and duration > 0:
            times = media.preview_sample_times(duration)
            hls_work = os.path.join(tmp_dir, "hls_windows")
            os.makedirs(hls_work, exist_ok=True)
            clips = storage.fetch_hls_time_windows(
                hls_key, times, media.PREVIEW_SEGMENT_SEC, hls_work
            )
            if clips and media.assemble_preview_clips(clips, preview):
                made = True
                source_mode = "hls_windows"

        if not made:
            video_path = os.path.join(tmp_dir, "video.mp4")
            if not _resolve_source_video(
                conn, video_id, site_id, v.get("s3VideoKey"), video_path, hls_key
            ):
                _event("warning", "preview_regen_no_source", **log_ctx)
                stats = _preview_job_note(r, job_id, "failed")
                counted = True
                _preview_job_maybe_progress(r, job_id, stats)
                return
            if duration <= 0:
                duration = media.probe_duration(video_path)
            if not media.make_preview(video_path, preview, duration=duration, force=True):
                _event("warning", "preview_regen_failed", **log_ctx, stage="make_preview")
                stats = _preview_job_note(r, job_id, "failed")
                counted = True
                _preview_job_maybe_progress(r, job_id, stats)
                return
            made = True
            source_mode = "full_source"
            if not preview_only:
                thumb = os.path.join(tmp_dir, "thumbnail.jpg")
                sprite = os.path.join(tmp_dir, "storyboard.jpg")
                vtt = os.path.join(tmp_dir, "storyboard.vtt")
                thumb_at = 8 if compiled else 5
                media.make_thumbnail(video_path, thumb, "", at_sec=thumb_at)
                storyboard_ok = media.make_storyboard(
                    video_path, sprite, vtt, duration, force=True
                )
        elif not preview_only:
            # HLS preview built; still need full source for storyboard/thumb (admin regen).
            video_path = os.path.join(tmp_dir, "video.mp4")
            if _resolve_source_video(
                conn, video_id, site_id, v.get("s3VideoKey"), video_path, hls_key
            ):
                if duration <= 0:
                    duration = media.probe_duration(video_path)
                thumb = os.path.join(tmp_dir, "thumbnail.jpg")
                sprite = os.path.join(tmp_dir, "storyboard.jpg")
                vtt = os.path.join(tmp_dir, "storyboard.vtt")
                thumb_at = 8 if compiled else 5
                media.make_thumbnail(video_path, thumb, "", at_sec=thumb_at)
                storyboard_ok = media.make_storyboard(
                    video_path, sprite, vtt, duration, force=True
                )

        preview_key = v.get("s3PreviewKey")
        storyboard_key = v.get("s3StoryboardKey")
        vtt_key = v.get("s3StoryboardVttKey")
        thumb_key = v.get("s3ThumbKey") if not preview_only else None

        if storage.configured():
            preview_key = storage.upload(
                preview, storage.key_preview(site_id, video_id), "video/mp4"
            ) or preview_key
            if not preview_only and thumb and os.path.exists(thumb):
                thumb_key = storage.upload(
                    thumb, storage.key_thumb(site_id, video_id), "image/jpeg"
                ) or thumb_key
            if not preview_only and storyboard_ok and sprite and vtt:
                storyboard_key = storage.upload(
                    sprite, storage.key_storyboard(site_id, video_id), "image/jpeg"
                ) or storyboard_key
                vtt_key = storage.upload(
                    vtt, storage.key_storyboard_vtt(site_id, video_id), "text/vtt"
                ) or vtt_key
        else:
            local_dir = os.path.join(ROOT, "downloads", video_id)
            os.makedirs(local_dir, exist_ok=True)
            shutil.copy(preview, os.path.join(local_dir, "preview.mp4"))
            if not preview_only and thumb and os.path.exists(thumb):
                shutil.copy(thumb, os.path.join(local_dir, "thumbnail.jpg"))
            if not preview_only and storyboard_ok and sprite and vtt:
                shutil.copy(sprite, os.path.join(local_dir, "storyboard.jpg"))
                shutil.copy(vtt, os.path.join(local_dir, "storyboard.vtt"))
            preview_key = preview_key or f"local:{video_id}/preview.mp4"

        # Compiled ads keep version 3 so thumb-at-8s logic stays distinct;
        # catalog / normal videos use PREVIEW_VERSION (4).
        if compiled and not preview_only:
            preview_version = 3
        else:
            preview_version = media.PREVIEW_VERSION

        db.update_video_preview_media(
            conn,
            video_id,
            s3_preview_key=preview_key,
            s3_storyboard_key=(
                storyboard_key if (not preview_only and storyboard_ok) else v.get("s3StoryboardKey")
            ),
            s3_storyboard_vtt_key=(
                vtt_key if (not preview_only and storyboard_ok) else v.get("s3StoryboardVttKey")
            ),
            preview_version=preview_version,
            s3_thumb_key=thumb_key if not preview_only else None,
        )
        success = True
        _event(
            "info",
            "preview_regen_done",
            **log_ctx,
            previewVersion=preview_version,
            storyboard=(not preview_only and storyboard_ok),
            thumb=bool(thumb_key) if not preview_only else False,
            sourceMode=source_mode,
        )
    except Exception as e:
        _event(
            "warning",
            "preview_regen_failed",
            **log_ctx,
            reason=str(e)[:500],
            errorType=type(e).__name__,
            traceback=traceback.format_exc()[-800:],
        )
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        if not counted:
            stats = _preview_job_note(r, job_id, "done" if success else "failed")
            _preview_job_maybe_progress(r, job_id, stats)


def process_redownload(conn, video_id: str):
    """Re-download a video from its source URL and replace stored media."""
    v = db.load_video_redownload(conn, video_id)
    if not v:
        _event("warning", "redownload_not_found", videoId=video_id)
        return
    source_url = (v.get("sourceUrl") or "").strip()
    if not source_url or source_url.startswith("upload://"):
        _event("warning", "redownload_no_source", videoId=video_id)
        db.set_video_status(conn, video_id, "FAILED")
        return

    site_id = v["siteId"]
    source_site = v.get("sourceSite") or ""
    db.set_video_status(conn, video_id, "PROCESSING")
    _event("info", "redownload_start", videoId=video_id, sourceUrl=source_url[:200])

    video = {
        "url": source_url,
        "title": v.get("title") or "Unknown",
        "description": v.get("description") or "",
        "tags": [],
        "pornstars": [],
        "thumbnail": "",
        "duration_sec": v.get("durationSec"),
    }

    try:
        resolved = resolve_urls([source_url])
        for item in resolved.get("videos") or []:
            video["title"] = item.get("title") or video["title"]
            video["description"] = item.get("description") or video["description"]
            video["thumbnail"] = item.get("thumbnail") or video.get("thumbnail") or ""
            if item.get("durationSec"):
                video["duration_sec"] = item["durationSec"]
            elif item.get("duration_sec"):
                video["duration_sec"] = item["duration_sec"]
            apply_download_urls(video, item)
            apply_source_metadata(video, item)
            break
    except Exception as e:  # noqa: BLE001
        _event("warning", "redownload_resolve_failed", videoId=video_id, reason=str(e)[:300])

    tmp_dir = tempfile.mkdtemp(prefix="redownload_")
    try:
        ok, reason, dl_extra = _download_with_retries(video, tmp_dir, source_site, {})
        if not ok:
            _event("warning", "redownload_failed", videoId=video_id, stage="download",
                   reason=str(reason)[:500], **dl_extra)
            db.set_video_status(conn, video_id, "FAILED")
            return

        video_path = os.path.join(tmp_dir, "video.mp4")
        _normalize_downloaded_video(video_path)
        duration = video.get("duration_sec") or media.probe_duration(video_path)
        if not duration:
            _event("warning", "redownload_failed", videoId=video_id, stage="probe_duration",
                   reason="could not determine duration")
            db.set_video_status(conn, video_id, "FAILED")
            return

        preview = os.path.join(tmp_dir, "preview.mp4")
        thumb = os.path.join(tmp_dir, "thumbnail.jpg")
        sprite = os.path.join(tmp_dir, "storyboard.jpg")
        vtt = os.path.join(tmp_dir, "storyboard.vtt")

        if not media.make_preview(video_path, preview, duration=duration, force=True):
            _event("warning", "redownload_failed", videoId=video_id, stage="make_preview")
            db.set_video_status(conn, video_id, "FAILED")
            return
        if not media.make_thumbnail(video_path, thumb, video.get("thumbnail", "")):
            _event("warning", "redownload_failed", videoId=video_id, stage="make_thumbnail")
            db.set_video_status(conn, video_id, "FAILED")
            return
        storyboard_ok = media.make_storyboard(video_path, sprite, vtt, duration, force=True)

        keys = {
            "v": v.get("s3VideoKey"),
            "t": v.get("s3ThumbKey"),
            "p": v.get("s3PreviewKey"),
            "sb": v.get("s3StoryboardKey"),
            "vtt": v.get("s3StoryboardVttKey"),
            "hls": v.get("s3HlsMasterKey"),
        }
        stale_mp4 = None
        if storage.configured():
            if HLS_ONLY_INGEST:
                new_hls = _package_and_upload_hls(site_id, video_id, video_path, tmp_dir)
                if new_hls:
                    keys["hls"] = new_hls
                    stale_mp4, keys["v"] = keys["v"], None
            else:
                keys["v"] = storage.upload(video_path, storage.key_video(site_id, video_id), "video/mp4") or keys["v"]
            if os.path.exists(thumb):
                keys["t"] = storage.upload(thumb, storage.key_thumb(site_id, video_id), "image/jpeg") or keys["t"]
            if os.path.exists(preview):
                keys["p"] = storage.upload(preview, storage.key_preview(site_id, video_id), "video/mp4") or keys["p"]
            if storyboard_ok:
                keys["sb"] = storage.upload(sprite, storage.key_storyboard(site_id, video_id), "image/jpeg") or keys["sb"]
                keys["vtt"] = storage.upload(vtt, storage.key_storyboard_vtt(site_id, video_id), "text/vtt") or keys["vtt"]
            if not HLS_ONLY_INGEST:
                keys["hls"] = _package_and_upload_hls(site_id, video_id, video_path, tmp_dir) or keys["hls"]
        else:
            local = os.path.join(ROOT, "downloads", video_id)
            os.makedirs(local, exist_ok=True)
            shutil.copy(video_path, os.path.join(local, "video.mp4"))
            if os.path.exists(preview):
                shutil.copy(preview, os.path.join(local, "preview.mp4"))
            if os.path.exists(thumb):
                shutil.copy(thumb, os.path.join(local, "thumbnail.jpg"))
            if storyboard_ok:
                shutil.copy(sprite, os.path.join(local, "storyboard.jpg"))
                shutil.copy(vtt, os.path.join(local, "storyboard.vtt"))

        if storage.configured() and not keys["v"] and not keys["hls"]:
            _event("warning", "redownload_failed", videoId=video_id, stage="no_playable_source")
            db.set_video_status(conn, video_id, "FAILED")
            return

        db.update_video_media(
            conn,
            video_id,
            s3_video_key=keys["v"],
            s3_thumb_key=keys["t"],
            s3_preview_key=keys["p"],
            s3_storyboard_key=keys["sb"] if storyboard_ok else v.get("s3StoryboardKey"),
            s3_storyboard_vtt_key=keys["vtt"] if storyboard_ok else v.get("s3StoryboardVttKey"),
            s3_hls_master_key=keys["hls"],
            duration_sec=duration,
            status="READY",
            preview_version=media.PREVIEW_VERSION,
        )
        if stale_mp4:
            storage.delete(stale_mp4)
        _event("info", "redownload_done", videoId=video_id, durationSec=duration)
    except Exception as e:  # noqa: BLE001
        _event("warning", "redownload_failed", videoId=video_id, reason=str(e)[:500],
               errorType=type(e).__name__, traceback=traceback.format_exc()[-800:])
        db.set_video_status(conn, video_id, "FAILED")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _run_stopped(conn, run_id: str) -> bool:
    """True when an admin has stopped the run (polled to make STOP take effect)."""
    return db.get_run_status(conn, run_id) == "STOPPED"


def _normalize_candidate(c: dict) -> dict:
    """Map API/camelCase candidate fields to the worker video dict shape."""
    return {
        "url": c.get("url") or "",
        "title": c.get("title") or "Unknown",
        "description": c.get("description") or "",
        "upload_date": c.get("upload_date") or c.get("uploadDate") or "",
        "tags": c.get("tags") or [],
        "pornstars": c.get("pornstars") or [],
        "categories": c.get("categories") or [],
        "thumbnail": c.get("thumbnail") or "",
        "duration_sec": c.get("duration_sec") if c.get("duration_sec") is not None else c.get("durationSec"),
        "_m3u8_base_url": c.get("_m3u8_base_url"),
        "_cdn_url": c.get("_cdn_url"),
        "_part_urls": c.get("_part_urls"),
    }


def _process_selected(conn, run, candidates, totals) -> str:
    """Download admin-selected candidates from an interactive scrape run.

    Re-tries every selected URL that is not already in the catalog. Prior FAILED
    outcomes are retried; successful catalog hits are skipped.
    """
    run_id = run["id"]
    by_source: dict[str, list] = {}
    for c in candidates:
        src = c.get("sourceSite") or c.get("source_site") or "unknown"
        by_source.setdefault(src, []).append(_normalize_candidate(c))

    seen: set[str] = set()
    stopped = False
    # Authoritative counters from DB so resume does not double-count.
    totals.clear()
    totals.update(db.load_run_persisted_totals(conn, run_id))

    for source, vids in by_source.items():
        if _run_stopped(conn, run_id):
            stopped = True
            break

        db.set_run_site(conn, run_id, source, status="RUNNING")
        s = db.load_site_persisted_counters(conn, run_id, source)
        # Interactive runs know the candidate count up front.
        s["found"] = max(s["found"], len(vids))
        totals["found"] = max(len(vids), totals["new"] + totals["skip"] + totals["fail"])

        def record(outcome):
            if outcome == "new":
                s["new_videos"] += 1
                totals["new"] += 1
            elif outcome == "skip":
                s["skipped"] += 1
                totals["skip"] += 1
            else:
                s["failed"] += 1
                totals["fail"] += 1

        fresh = []
        for v in vids:
            url = (v.get("url") or "").strip()
            key = db.canonical_key(url) or url
            if not key:
                record("skip")
                db.record_run_outcome(conn, run_id, v, source, "skip", "Missing URL", "dedup")
                continue
            if key in seen:
                continue
            seen.add(key)
            # Already saved (this run or catalog) — keep totals from DB, don't re-download.
            if db.video_exists(conn, url):
                continue
            # Drop stale FAILED/SKIPPED so a successful retry replaces it cleanly.
            db.delete_run_outcome_url(conn, run_id, url)
            fresh.append(v)

        # Recompute fail/skip after clearing outcomes we're about to retry.
        refreshed = db.load_run_persisted_totals(conn, run_id)
        totals["new"] = refreshed["new"]
        totals["skip"] = refreshed["skip"]
        totals["fail"] = refreshed["fail"]
        s = db.load_site_persisted_counters(conn, run_id, source)
        s["found"] = max(s["found"], len(vids))
        totals["found"] = max(len(vids), totals["new"] + totals["skip"] + totals["fail"] + len(fresh))

        _event(
            "info",
            "interactive_queue",
            runId=run_id,
            sourceSite=source,
            selected=len(vids),
            toDownload=len(fresh),
        )

        db.set_run_site(conn, run_id, source, status="RUNNING", **s)
        db.update_run_totals(conn, run_id, totals["new"], totals["skip"],
                             totals["fail"], totals["found"])

        if fresh:
            ex = ThreadPoolExecutor(max_workers=DOWNLOAD_CONCURRENCY)
            futures = {ex.submit(_process_one, run, source, v): v for v in fresh}
            try:
                for fut in as_completed(futures):
                    v = futures[fut]
                    try:
                        po = fut.result()
                    except Exception as e:  # noqa: BLE001
                        _log_video_fail("thread", v, run, source, e,
                                        errorType=type(e).__name__,
                                        traceback=traceback.format_exc()[-800:])
                        po = ProcessOutcome("fail", str(e)[:500], "thread")
                    _apply_process_outcome(conn, run_id, v, source, po, record)
                    db.set_run_site(conn, run_id, source, status="RUNNING", **s)
                    db.update_run_totals(conn, run_id, totals["new"], totals["skip"],
                                         totals["fail"], totals["found"])
                    if _run_stopped(conn, run_id):
                        stopped = True
                        break
            finally:
                ex.shutdown(wait=not stopped, cancel_futures=stopped)

        if stopped:
            db.set_run_site(conn, run_id, source, status="QUEUED", **s)
            return "stopped"
        db.set_run_site(conn, run_id, source, status="DONE", **s)

    return "stopped" if stopped else "done"


def _parse_search_output(stdout: str) -> dict:
    """scrape_search.py prints one JSON object; tolerate stray library prints."""
    text = (stdout or "").strip()
    try:
        return json.loads(text)
    except ValueError:
        for line in reversed(text.splitlines()):
            line = line.strip()
            if line.startswith("{"):
                return json.loads(line)
        raise


def _run_scrape_search_isolated(payload_json: str) -> dict:
    """Run one search request in a child process with a hard deadline."""
    try:
        proc = subprocess.run(
            [sys.executable, SCRAPE_SEARCH_SCRIPT],
            input=payload_json,
            capture_output=True,
            text=True,
            timeout=SCRAPE_SEARCH_TIMEOUT_SEC,
        )
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": f"Search timed out after {SCRAPE_SEARCH_TIMEOUT_SEC}s"}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"Search process failed to start: {e!s}"[:500]}
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "search process failed").strip()
        return {"ok": False, "error": err[-500:]}
    try:
        result = _parse_search_output(proc.stdout)
    except ValueError:
        return {"ok": False, "error": "Search returned invalid output"}
    if not isinstance(result, dict):
        return {"ok": False, "error": "Search returned invalid output"}
    return {"ok": True, **result}


def process_scrape_search(r, payload_json: str):
    """Handle interactive scrape preview search requests from the web app.

    Runs from a background thread (never the dispatcher loop) and delegates the
    actual site scraping to a killable child process, so neither a slow search
    nor a hung HTTP call can stop queued scrape runs from being dispatched.
    """
    try:
        req = json.loads(payload_json)
    except ValueError:
        _event("warning", "scrape_search_bad_payload", payload=payload_json[:200])
        return
    rid = req.get("id") or ""
    result_key = f"{SCRAPE_SEARCH_RESULT_PREFIX}{rid}"
    started = time.time()
    payload = _run_scrape_search_isolated(payload_json)
    # Keep result long enough for the web app's 30-minute poll window.
    r.set(result_key, json.dumps(payload), ex=3600)
    _event("info" if payload.get("ok", True) else "warning", "scrape_search_done",
           requestId=rid, videos=len(payload.get("videos") or []),
           ok=payload.get("ok", True), error=payload.get("error"),
           elapsedSec=round(time.time() - started, 1))


def _redis():
    import redis as redis_lib
    return redis_lib.from_url(os.environ.get("REDIS_URL", "redis://localhost:6379"))


def _enqueue_pornstar_tpdb(pornstar_ids: list[str] | None) -> None:
    """Queue newly created pornstars for ThePornDB enrichment (non-blocking)."""
    ids = [pid for pid in (pornstar_ids or []) if pid]
    if not ids or not tpdb.configured():
        return
    try:
        r = _redis()
        for pid in ids:
            r.rpush(PORNSTAR_TPDB_QUEUE_KEY, pid)
        _event("info", "pornstar_tpdb_enqueued", count=len(ids), pornstarIds=ids[:20])
    except Exception as e:  # noqa: BLE001
        _event("warning", "pornstar_tpdb_enqueue_failed", reason=str(e)[:300], count=len(ids))


def process_pornstar_tpdb(conn, pornstar_id: str, redis_client=None) -> None:
    result = tpdb.enrich_pornstar(conn, pornstar_id)
    if result.get("ok"):
        _event(
            "info",
            "pornstar_tpdb_enriched",
            pornstarId=pornstar_id,
            tpdbId=result.get("tpdbId"),
            imageSaved=result.get("imageSaved"),
        )
    else:
        _event(
            "warning",
            "pornstar_tpdb_enrich_failed",
            pornstarId=pornstar_id,
            reason=(result.get("error") or "unknown")[:300],
        )
        # Back off harder on rate limits / HTTP failures
        err = (result.get("error") or "").lower()
        if "429" in err or "rate" in err or "timeout" in err:
            time.sleep(max(PORNSTAR_TPDB_DELAY_SEC, 15.0))
            return
    if PORNSTAR_TPDB_DELAY_SEC > 0:
        time.sleep(PORNSTAR_TPDB_DELAY_SEC)
    if redis_client is not None:
        try:
            remaining = int(redis_client.llen(PORNSTAR_TPDB_QUEUE_KEY) or 0)
            status = {
                "state": "running" if remaining > 0 else "idle",
                "queueLen": remaining,
                "lastPornstarId": pornstar_id,
                "lastOk": bool(result.get("ok")),
                "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "message": (
                    f"Queue remaining {remaining}"
                    if remaining > 0
                    else "Enrich queue empty"
                ),
            }
            redis_client.set(
                PORNSTAR_TPDB_ENRICH_STATUS_KEY,
                json.dumps(status),
                ex=86400,
            )
        except Exception:  # noqa: BLE001
            pass


def backfill_pornstar_tpdb(conn, limit: int | None = None, delay_sec: float = 0.4) -> None:
    """Enrich all pornstars missing TPDB data (used by --backfill-tpdb)."""
    if not tpdb.configured():
        log.error(_j("TPDB_API_KEY not configured — cannot backfill"))
        return
    rows = tpdb.list_pornstars_without_data(conn, limit=limit)
    _event("info", "pornstar_tpdb_backfill_start", total=len(rows), limit=limit)
    ok = fail = 0
    for i, (pid, name) in enumerate(rows, start=1):
        result = tpdb.enrich_pornstar(conn, pid)
        if result.get("ok"):
            ok += 1
            _event(
                "info",
                "pornstar_tpdb_backfill_ok",
                index=i,
                total=len(rows),
                pornstarId=pid,
                name=name,
                tpdbId=result.get("tpdbId"),
                imageSaved=result.get("imageSaved"),
            )
        else:
            fail += 1
            _event(
                "warning",
                "pornstar_tpdb_backfill_fail",
                index=i,
                total=len(rows),
                pornstarId=pid,
                name=name,
                reason=(result.get("error") or "unknown")[:300],
            )
        if delay_sec > 0:
            time.sleep(delay_sec)
    _event("info", "pornstar_tpdb_backfill_done", ok=ok, fail=fail, total=len(rows))


def _run_background(job_name: str, fn, *args, on_done=None, with_conn: bool = True):
    """Run a job in a thread so the dispatcher loop never blocks on it.

    `fn` receives a fresh DB connection as its first argument when `with_conn`
    is set. `on_done` (if given) always runs after `fn`, even on failure.
    """

    def _wrapper():
        conn = db.connect() if with_conn else None
        try:
            if conn is not None:
                fn(conn, *args)
            else:
                fn(*args)
        except Exception as e:  # noqa: BLE001
            _event("error", "background_job_failed", job=job_name, reason=str(e)[:500],
                   traceback=traceback.format_exc()[-800:])
        finally:
            if conn is not None:
                try:
                    conn.close()
                except Exception:
                    pass
            if on_done is not None:
                try:
                    on_done()
                except Exception:  # noqa: BLE001
                    pass

    threading.Thread(target=_wrapper, name=f"worker-{job_name}", daemon=True).start()


# Scrape runs currently being processed by this worker. Guards against the same
# run id being started twice when it appears more than once on the Redis list
# (startup resume + orphan rescan + admin re-queue can all push the same id).
_ACTIVE_RUNS: set[str] = set()
_ACTIVE_RUNS_LOCK = threading.Lock()


def _claim_run(run_id: str) -> bool:
    with _ACTIVE_RUNS_LOCK:
        if run_id in _ACTIVE_RUNS:
            return False
        _ACTIVE_RUNS.add(run_id)
        return True


def _release_run(run_id: str) -> None:
    with _ACTIVE_RUNS_LOCK:
        _ACTIVE_RUNS.discard(run_id)


def _scrape_slots_full() -> bool:
    with _ACTIVE_RUNS_LOCK:
        return len(_ACTIVE_RUNS) >= SCRAPE_RUN_CONCURRENCY


def _start_scrape_run(run_id: str) -> None:
    if not _claim_run(run_id):
        _event("info", "run_already_active", runId=run_id)
        return
    _run_background("scrape-run", process_run, run_id, on_done=lambda: _release_run(run_id))


def _requeue_orphaned_runs(conn, r) -> int:
    """Push QUEUED runs that are neither on the Redis list nor already being
    processed back onto the queue. Covers lost enqueues (Redis restart, a failed
    RPUSH after the web app flipped the row to QUEUED, a job popped by a worker
    that died before marking it RUNNING)."""
    queued = db.list_queued_runs(conn)
    if not queued:
        return 0
    on_list = set()
    for raw in r.lrange(QUEUE_KEY, 0, -1):
        on_list.add(raw.decode() if isinstance(raw, bytes) else raw)
    with _ACTIVE_RUNS_LOCK:
        active = set(_ACTIVE_RUNS)
    missing = [rid for rid in queued if rid not in on_list and rid not in active]
    for rid in missing:
        r.rpush(QUEUE_KEY, rid)
    if missing:
        _event("warning", "scrape_runs_requeued", count=len(missing), runIds=missing)
    return len(missing)


def _process_source(conn, run, source, min_dur, max_per_site, seen, totals) -> str:
    """
    Process one source for a run: paginate the source API, download new videos
    (up to DOWNLOAD_CONCURRENCY at once), and honor an admin STOP.

    `max_per_site` is None to download ALL results (bounded by ALL_CAP for safety).
    Returns 'done' | 'stopped'.
    """
    run_id = run["id"]
    searcher = SEARCHERS.get(source)
    if not searcher:
        db.set_run_site(conn, run_id, source, status="ERROR", error="unsupported source")
        return "done"

    db.set_run_site(conn, run_id, source, status="RUNNING")
    # Seed from persisted rows so a worker restart doesn't wipe prior progress.
    s = db.load_site_persisted_counters(conn, run_id, source)
    with conn.cursor() as cur:
        cur.execute(
            'SELECT found FROM "ScrapeRunSite" WHERE "runId"=%s AND "sourceSite"=%s',
            (run_id, source),
        )
        row = cur.fetchone()
        if row and int(row[0] or 0) > s["found"]:
            s["found"] = int(row[0])
    download_all = max_per_site is None
    # Already-processed slots toward maxPerSite / ALL_CAP (videos + outcomes).
    collected = s["new_videos"] + s["skipped"] + s["failed"]
    cursor = 0  # page cursor (HTML / Eporner) or result offset (API libs)
    stopped = False

    def record(outcome):
        if outcome == "new":
            s["new_videos"] += 1; totals["new"] += 1
        elif outcome == "skip":
            s["skipped"] += 1; totals["skip"] += 1
        else:
            s["failed"] += 1; totals["fail"] += 1

    try:
        while not stopped:
            if _run_stopped(conn, run_id):
                stopped = True
                break
            if download_all:
                if collected >= ALL_CAP:
                    _event("warning", "source_all_cap", runId=run_id, sourceSite=source,
                           cap=ALL_CAP, collected=collected)
                    break
                batch_n = PAGE_BATCH
            else:
                if collected >= max_per_site:
                    break
                batch_n = min(PAGE_BATCH, max_per_site - collected)
            mode = run.get("searchMode") or "query"
            try:
                results, cursor, exhausted = searcher(
                    run["query"], batch_n, cursor, min_dur, mode
                )
            except TypeError:
                results, cursor, exhausted = searcher(
                    run["query"], batch_n, cursor, min_dur
                )
            if not results:
                break

            # Cross-source / resume dedup by canonical key before downloading.
            # `seen` is warmed from videos/outcomes already handled in this run
            # (including prior worker sessions), so resume does not re-count them.
            fresh = []
            batch_keys: set[str] = set()
            for v in results:
                key = db.canonical_key(v["url"]) or v["url"]
                if key in seen:
                    continue
                if key in batch_keys:
                    record("skip")
                    db.record_run_outcome(
                        conn, run_id, v, source, "skip", "Duplicate in this run", "dedup"
                    )
                    continue
                batch_keys.add(key)
                seen.add(key)
                fresh.append(v)
            s["found"] += len(results)
            totals["found"] += len(results)
            # Persist search hits before downloads so the admin UI doesn't show
            # Found: 0 while yt-dlp is pulling a large first video over VPN.
            db.set_run_site(conn, run_id, source, status="RUNNING", **s)
            db.update_run_totals(conn, run_id, totals["new"], totals["skip"],
                                 totals["fail"], totals["found"])
            _event("info", "search_batch", runId=run_id, sourceSite=source,
                   query=run["query"], batch=len(results), fresh=len(fresh),
                   skipDupes=len(results) - len(fresh))

            if fresh:
                ex = ThreadPoolExecutor(max_workers=DOWNLOAD_CONCURRENCY)
                futures = {ex.submit(_process_one, run, source, v): v for v in fresh}
                try:
                    for fut in as_completed(futures):
                        v = futures[fut]
                        try:
                            po = fut.result()
                        except Exception as e:  # noqa: BLE001
                            _log_video_fail("thread", v, run, source, e,
                                            errorType=type(e).__name__,
                                            traceback=traceback.format_exc()[-800:])
                            po = ProcessOutcome("fail", str(e)[:500], "thread")
                        _apply_process_outcome(conn, run_id, v, source, po, record)
                        db.set_run_site(conn, run_id, source, status="RUNNING", **s)
                        db.update_run_totals(conn, run_id, totals["new"], totals["skip"],
                                             totals["fail"], totals["found"])
                        if _run_stopped(conn, run_id):
                            stopped = True
                            break
                finally:
                    # Don't block the queue on in-flight downloads after an admin STOP.
                    ex.shutdown(wait=not stopped, cancel_futures=stopped)

            if stopped:
                break
            db.set_run_site(conn, run_id, source, status="RUNNING", **s)
            collected += len(results)
            if exhausted:
                break
            if not download_all and len(results) < batch_n:
                break
            time.sleep(1)
    except Exception as e:  # noqa: BLE001
        _event("error", "source_error", runId=run_id, sourceSite=source,
               reason=str(e)[:500], traceback=traceback.format_exc()[-800:], **s)
        db.set_run_site(conn, run_id, source, status="ERROR", error=str(e)[:500], **s)
        return "done"

    if s["failed"]:
        _event("warning", "source_summary", runId=run_id, sourceSite=source,
               failed=s["failed"], newVideos=s["new_videos"], skipped=s["skipped"], found=s["found"])

    if stopped:
        # Re-queue this source so an admin "continue" re-runs it (dedup skips what
        # was already saved). Completed sources stay DONE.
        db.set_run_site(conn, run_id, source, status="QUEUED", **s)
        return "stopped"
    db.set_run_site(conn, run_id, source, status="DONE", **s)
    return "done"


def process_run(conn, run_id: str):
    run = db.load_run(conn, run_id)
    if not run:
        log.warning(_j(f"run {run_id} not found"))
        return
    # A run stopped by an admin (or already finished) must not be (re)started —
    # this guards duplicate queue entries and the startup resume path.
    if run["status"] in ("STOPPED", "DONE", "ERROR"):
        log.info(_j(f"run {run_id} is {run['status']}, skipping"))
        return

    sources = json.loads(run["selectedSites"])
    min_dur = run["minDurationSec"]
    max_per_site = run["maxPerSite"]  # None => download ALL
    selected_raw = run.get("selectedCandidates")
    selected = json.loads(selected_raw) if selected_raw else None
    cap = max_per_site if max_per_site else "all"
    gluetun_vpn.reset_run_rotation_budget()
    _event("info", "run_start", runId=run_id, query=run["query"], sources=sources,
           perSite=cap, concurrency=DOWNLOAD_CONCURRENCY, minDurationSec=min_dur,
           interactive=bool(selected))
    db.set_run_status(conn, run_id, "RUNNING", started=True)

    # Warm the shared S3 client once before spawning threads (avoids a lazy-init race).
    if storage.configured():
        try:
            storage.s3()
        except Exception:  # noqa: BLE001
            pass

    seen = db.load_run_seen_keys(conn, run_id)  # within-run dedup across sources (+ resume)
    totals = db.load_run_persisted_totals(conn, run_id)
    if any(totals.values()):
        _event("info", "run_resume_totals", runId=run_id, **totals)
        db.update_run_totals(conn, run_id, totals["new"], totals["skip"], totals["fail"], totals["found"])
    stopped = False

    if selected:
        outcome = _process_selected(conn, run, selected, totals)
        db.update_run_totals(conn, run_id, totals["new"], totals["skip"], totals["fail"], totals["found"])
        if outcome == "stopped":
            stopped = True
    else:
        for source in sources:
            if _run_stopped(conn, run_id):
                stopped = True
                break
            site_status = db.get_run_site_status(conn, run_id, source)
            if site_status == "DONE":
                _event("info", "source_already_done", runId=run_id, sourceSite=source)
                continue
            outcome = _process_source(conn, run, source, min_dur, max_per_site, seen, totals)
            db.update_run_totals(conn, run_id, totals["new"], totals["skip"], totals["fail"], totals["found"])
            if outcome == "stopped":
                stopped = True
                break

    db.update_run_totals(conn, run_id, totals["new"], totals["skip"], totals["fail"], totals["found"])
    if stopped:
        db.set_run_status(conn, run_id, "STOPPED", finished=True)
        _event("info", "run_stopped", runId=run_id, **totals)
    else:
        db.set_run_status(conn, run_id, "DONE", finished=True)
        _event("info", "run_done", runId=run_id, **totals)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--run", help="Process a single existing ScrapeRun id and exit")
    parser.add_argument("--regenerate-preview", help="Regenerate hover preview for a Video id and exit")
    parser.add_argument("--redownload", help="Re-download source video for a Video id and exit")
    parser.add_argument(
        "--backfill-tpdb",
        action="store_true",
        help="Enrich all pornstars missing ThePornDB data, then exit",
    )
    parser.add_argument(
        "--backfill-limit",
        type=int,
        default=None,
        help="Optional cap for --backfill-tpdb",
    )
    parser.add_argument(
        "--backfill-delay",
        type=float,
        default=3.0,
        help="Seconds between TPDB requests during backfill (default 3)",
    )
    parser.add_argument(
        "--seed-preview-backfill",
        action="store_true",
        help="Enqueue ALL READY previews under one jobId (preview-only HLS regen); prints jobId",
    )
    parser.add_argument(
        "--seed-hls-backfill",
        action="store_true",
        help="Enqueue all catalog videos missing HLS (respects HLS_BACKFILL_ENABLED)",
    )
    parser.add_argument(
        "--seed-hls-backfill-force",
        action="store_true",
        help="Re-enqueue all pending HLS backfill jobs (clears scheduled dedup set)",
    )
    parser.add_argument(
        "--hls-backfill",
        help="Normalize + HLS-pack one Video id from existing S3 MP4, then exit",
    )
    parser.add_argument(
        "--purge-mp4-if-hls",
        action="store_true",
        help="Delete stored MP4s whose HLS verifies on S3 (dry-run unless --execute)",
    )
    parser.add_argument("--video-id", help="Limit --purge-mp4-if-hls to one Video id")
    parser.add_argument("--purge-limit", type=int, default=None, help="Cap rows for --purge-mp4-if-hls")
    parser.add_argument("--purge-workers", type=int, default=8, help="Parallel S3 checks (default 8)")
    parser.add_argument("--execute", action="store_true", help="Actually delete (with --purge-mp4-if-hls)")
    args = parser.parse_args()

    conn = db.connect()

    if args.purge_mp4_if_hls:
        import redis as redis_lib
        r = redis_lib.from_url(os.environ.get("REDIS_URL", "redis://localhost:6379"))
        stats = purge_mp4_if_hls(
            conn, r,
            video_id=args.video_id,
            execute=args.execute,
            limit=args.purge_limit,
            workers=args.purge_workers,
        )
        print(json.dumps(stats))
        return

    if args.hls_backfill:
        import redis as redis_lib
        r = redis_lib.from_url(os.environ.get("REDIS_URL", "redis://localhost:6379"))
        process_hls_backfill(conn, args.hls_backfill, r)
        return

    if args.seed_preview_backfill:
        import redis as redis_lib
        r = redis_lib.from_url(os.environ.get("REDIS_URL", "redis://localhost:6379"))
        job_id, n = seed_preview_backfill_queue(conn, r)
        log.info(_j({"event": "preview_backfill_seeded", "jobId": job_id, "total": n}))
        return

    if args.seed_hls_backfill or args.seed_hls_backfill_force:
        import redis as redis_lib
        r = redis_lib.from_url(os.environ.get("REDIS_URL", "redis://localhost:6379"))
        n = seed_hls_backfill_queue(conn, r, force=args.seed_hls_backfill_force)
        log.info(_j(f"hls backfill seed: enqueued {n} video(s)"))
        return

    if args.regenerate_preview:
        process_regenerate_preview(conn, args.regenerate_preview)
        return

    if args.redownload:
        process_redownload(conn, args.redownload)
        return

    if args.backfill_tpdb:
        backfill_pornstar_tpdb(conn, limit=args.backfill_limit, delay_sec=args.backfill_delay)
        return

    if args.run:
        process_run(conn, args.run)
        return

    import redis as redis_lib
    r = redis_lib.from_url(os.environ.get("REDIS_URL", "redis://localhost:6379"))

    # Resume runs interrupted by a restart: re-enqueue anything still RUNNING or
    # QUEUED. STOPPED/DONE/ERROR runs are excluded, and process_run guards against
    # duplicate queue entries, so this is safe even if some are still in the queue.
    try:
        resumable = db.list_active_runs(conn)
        for rid in resumable:
            r.rpush(QUEUE_KEY, rid)
        if resumable:
            log.info(_j(f"resuming {len(resumable)} interrupted run(s): {resumable}"))
    except Exception as e:  # noqa: BLE001
        log.error(_j(f"resume scan failed: {e}"))

    # HLS backfill stays one-at-a-time and lowest priority, but runs in its own
    # thread: while a job (or the S3-heavy seed scan) is in flight the dispatcher
    # simply stops popping that queue instead of blocking on it.
    hls_busy = threading.Event()
    hls_seed_busy = threading.Event()
    # Preview regen is ffmpeg-heavy; run one at a time on the 2-vCPU host.
    preview_busy = threading.Event()
    # TPDB enrich: one at a time + post-job delay to avoid API throttling.
    tpdb_busy = threading.Event()

    def _seed_hls_in_background(label: str):
        if hls_seed_busy.is_set():
            return
        hls_seed_busy.set()

        def _seed(seed_conn):
            seed_hls_backfill_queue(seed_conn, r)
            log.info(_j(f"hls backfill {label} scan complete"))

        _run_background("hls-seed", _seed, on_done=hls_seed_busy.clear)

    def _hls_backfill_in_background(video_id: str):
        hls_busy.set()

        def _job(job_conn):
            try:
                process_hls_backfill(job_conn, video_id, r)
            finally:
                if HLS_BACKFILL_DELAY_SEC > 0:
                    time.sleep(HLS_BACKFILL_DELAY_SEC)

        _run_background("hls-backfill", _job, on_done=hls_busy.clear)

    def _preview_in_background(payload: str):
        preview_busy.set()

        def _job(job_conn):
            process_regenerate_preview(job_conn, payload)

        _run_background("preview", _job, on_done=preview_busy.clear)

    if HLS_BACKFILL_ENABLED:
        _seed_hls_in_background("startup")

    log.info(_j("worker started, waiting for jobs"))
    # The dispatcher loop must never run site/network/media work itself — every
    # job is handed to a thread so a slow or hung job cannot starve the others.
    # Search / TPDB enrich are listed first so they are picked before long jobs.
    queue_priority = [
        SCRAPE_SEARCH_QUEUE_KEY,
        PORNSTAR_TPDB_QUEUE_KEY,
        PREVIEW_QUEUE_KEY,
        REDOWNLOAD_QUEUE_KEY,
        CREATOR_QUEUE_KEY,
        QUEUE_KEY,
        HLS_BACKFILL_QUEUE_KEY,
    ]
    last_hls_rescan = time.time()
    last_queue_rescan = time.time()
    while True:
        try:
            keys = list(queue_priority)
            if hls_busy.is_set():
                keys = [k for k in keys if k != HLS_BACKFILL_QUEUE_KEY]
            if preview_busy.is_set():
                keys = [k for k in keys if k != PREVIEW_QUEUE_KEY]
            if tpdb_busy.is_set():
                keys = [k for k in keys if k != PORNSTAR_TPDB_QUEUE_KEY]
            # Leave queued scrape runs on the list until a slot frees, so they
            # start when the running one finishes instead of all at once.
            if _scrape_slots_full():
                keys = [k for k in keys if k != QUEUE_KEY]
            item = r.blpop(keys, timeout=5)
            now = time.time()
            if (
                HLS_BACKFILL_ENABLED
                and HLS_BACKFILL_RESCAN_SEC > 0
                and now - last_hls_rescan >= HLS_BACKFILL_RESCAN_SEC
            ):
                last_hls_rescan = now
                _seed_hls_in_background("periodic")
            if SCRAPE_QUEUE_RESCAN_SEC > 0 and now - last_queue_rescan >= SCRAPE_QUEUE_RESCAN_SEC:
                last_queue_rescan = now
                try:
                    _requeue_orphaned_runs(conn, r)
                except Exception as e:  # noqa: BLE001
                    log.error(_j(f"scrape queue rescan failed: {e}"))
                    try:
                        conn.close()
                    except Exception:  # noqa: BLE001
                        pass
                    conn = db.connect()
            if not item:
                continue
            queue = item[0].decode() if isinstance(item[0], bytes) else item[0]
            job_id = item[1].decode() if isinstance(item[1], bytes) else item[1]
            if queue == SCRAPE_SEARCH_QUEUE_KEY:
                _run_background("scrape-search", process_scrape_search, r, job_id, with_conn=False)
            elif queue == PORNSTAR_TPDB_QUEUE_KEY:
                tpdb_busy.set()

                def _tpdb_job(job_conn):
                    process_pornstar_tpdb(job_conn, job_id, redis_client=r)

                _run_background(
                    "pornstar-tpdb",
                    _tpdb_job,
                    on_done=tpdb_busy.clear,
                )
            elif queue == PREVIEW_QUEUE_KEY:
                _preview_in_background(job_id)
            elif queue == REDOWNLOAD_QUEUE_KEY:
                _run_background("redownload", process_redownload, job_id)
            elif queue == CREATOR_QUEUE_KEY:
                _run_background("creator", process_creator_upload, job_id)
            elif queue == HLS_BACKFILL_QUEUE_KEY:
                _hls_backfill_in_background(job_id)
            else:
                _start_scrape_run(job_id)
        except Exception as e:
            log.error(_j(f"worker loop error: {e}"))
            time.sleep(3)


if __name__ == "__main__":
    main()

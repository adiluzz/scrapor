"""S3, local video paths, and FFmpeg helpers."""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
from pathlib import Path

import boto3
from botocore.config import Config

from config import CONFIG
from watermark import DelogoRect, delogo_filter_chain, resolve_delogo_rects

log = logging.getLogger("ad-generator.media")

_s3 = None

TARGET_W = 1920
TARGET_H = 1080
TARGET_FPS = 24


def s3_client():
    global _s3
    if _s3 is None:
        _s3 = boto3.client(
            "s3",
            region_name=CONFIG.aws_region,
            endpoint_url=CONFIG.s3_endpoint,
            config=Config(s3={"addressing_style": "path" if CONFIG.s3_endpoint else "auto"}),
        )
    return _s3


def video_s3_key(site_id: str, video_id: str) -> str:
    return f"sites/{site_id}/videos/{video_id}/video.mp4"


def promo_ad_s3_key(site_id: str, ad_id: str, iteration_number: int) -> str:
    return f"sites/{site_id}/promo-ads/{ad_id}/iter-{iteration_number}.mp4"


def local_video_path(video_id: str) -> Path | None:
    candidates = [
        Path(CONFIG.downloads_dir) / video_id / "video.mp4",
        Path(CONFIG.downloads_dir) / f"{video_id}.mp4",
    ]
    for p in candidates:
        if p.exists():
            return p
    return None


def download_video(site_id: str, video_id: str, dest: Path) -> bool:
    dest.parent.mkdir(parents=True, exist_ok=True)
    local = local_video_path(video_id)
    if local:
        dest.write_bytes(local.read_bytes())
        return True
    if not os.environ.get("AWS_ACCESS_KEY_ID"):
        return False
    try:
        s3_client().download_file(CONFIG.s3_bucket, video_s3_key(site_id, video_id), str(dest))
        return dest.exists()
    except Exception as e:  # noqa: BLE001
        log.info("s3_mp4_unavailable video_id=%s err=%s — trying HLS", video_id, e)
    if download_hls_as_mp4(hls_master_s3_key(site_id, video_id), dest):
        return True
    log.warning("s3_download_failed video_id=%s (no MP4 or HLS)", video_id)
    return False


def hls_master_s3_key(site_id: str, video_id: str) -> str:
    return f"sites/{site_id}/videos/{video_id}/hls/master.m3u8"


def download_hls_as_mp4(master_key: str, dest: Path, workers: int = 16) -> bool:
    """Download HLS segments and remux (stream copy) into one faststart MP4."""
    import shutil
    import tempfile
    from concurrent.futures import ThreadPoolExecutor

    prefix = master_key.rsplit("/", 1)[0] + "/"
    dest.parent.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix=".hls-", dir=dest.parent))
    try:
        client = s3_client()
        body = client.get_object(Bucket=CONFIG.s3_bucket, Key=master_key)["Body"].read().decode("utf-8")
        names = [l.strip() for l in body.splitlines() if l.strip() and not l.startswith("#")]
        if not body.startswith("#EXTM3U") or not names or any("/" in n or ".." in n for n in names):
            return False
        (work / "master.m3u8").write_text(body)
        with ThreadPoolExecutor(max_workers=workers) as ex:
            list(ex.map(lambda n: client.download_file(CONFIG.s3_bucket, prefix + n, str(work / n)), names))
        out = work / "out.mp4"
        r = subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-allowed_extensions", "ALL",
             "-i", str(work / "master.m3u8"),
             "-c", "copy", "-bsf:a", "aac_adtstoasc", "-movflags", "+faststart", str(out)],
            capture_output=True, timeout=1800, check=False,
        )
        if r.returncode != 0 or not out.exists() or out.stat().st_size == 0:
            return False
        out.replace(dest)
        return True
    except Exception as e:  # noqa: BLE001
        log.warning("hls_download_failed key=%s err=%s", master_key, e)
        return False
    finally:
        shutil.rmtree(work, ignore_errors=True)


def upload_file(local_path: Path, s3_key: str) -> None:
    s3_client().upload_file(
        str(local_path),
        CONFIG.s3_bucket,
        s3_key,
        ExtraArgs={"ContentType": "video/mp4"},
    )


def run_ffmpeg(args: list[str], timeout: int = 900) -> None:
    cmd = ["ffmpeg", "-y", *args]
    subprocess.run(cmd, capture_output=True, timeout=timeout, check=True)


def probe_duration(video_path: Path) -> float:
    result = subprocess.run(
        [
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(video_path),
        ],
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    try:
        return float(result.stdout.strip())
    except ValueError:
        return 0.0


def probe_video_size(video_path: Path) -> tuple[int, int]:
    result = subprocess.run(
        [
            "ffprobe", "-v", "error",
            "-select_streams", "v:0",
            "-show_entries", "stream=width,height",
            "-of", "csv=p=0",
            str(video_path),
        ],
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    try:
        parts = result.stdout.strip().split(",")
        return int(parts[0]), int(parts[1])
    except (ValueError, IndexError):
        return TARGET_W, TARGET_H


def has_audio_stream(video_path: Path) -> bool:
    result = subprocess.run(
        [
            "ffprobe", "-v", "error",
            "-select_streams", "a",
            "-show_entries", "stream=codec_type",
            "-of", "csv=p=0",
            str(video_path),
        ],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    return "audio" in result.stdout


def _build_normalize_vf(
    duration: float,
    delogo_rects: list[DelogoRect],
    *,
    ken_burns: bool,
    fade_sec: float,
    target_w: int = TARGET_W,
    target_h: int = TARGET_H,
    crop_filter: str | None = None,
) -> str:
    """Video filter chain after optional delogo prefix."""
    fade_in = max(0.1, min(fade_sec, duration / 4))
    fade_out_start = max(fade_in, duration - fade_in)

    scale_pad = (
        f"scale={target_w}:{target_h}:force_original_aspect_ratio=decrease,"
        f"pad={target_w}:{target_h}:(ow-iw)/2:(oh-ih)/2:black"
    )
    color = "eq=contrast=1.05:saturation=1.08,unsharp=3:3:0.4:3:3:0.0"
    fades = (
        f"fade=t=in:st=0:d={fade_in:.3f},"
        f"fade=t=out:st={fade_out_start:.3f}:d={fade_in:.3f}"
    )

    prefix = f"{crop_filter}," if crop_filter else ""

    if ken_burns:
        frames = max(1, int(duration * TARGET_FPS))
        motion = (
            f"zoompan=z='min(1.0+0.0008*on,1.04)':"
            f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
            f"d={frames}:s={target_w}x{target_h}:fps={TARGET_FPS}"
        )
        core = f"{prefix}{scale_pad},{color},{motion},{fades},format=yuv420p"
    else:
        core = f"{prefix}{scale_pad},{color},{fades},fps={TARGET_FPS},format=yuv420p"

    delogo = delogo_filter_chain(delogo_rects)
    if delogo:
        return f"{delogo};[vout]{core}"
    return core


def normalize_segment(
    src: Path,
    dest: Path,
    start: float,
    end: float,
    *,
    source_site: str | None = None,
    remove_logos: bool = True,
    logo_removal_mode: str = "both",
    ken_burns: bool = False,
    fade_sec: float = 0.25,
    work_dir: Path | None = None,
    crop_norm: dict | None = None,
    target_w: int = TARGET_W,
    target_h: int = TARGET_H,
) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    duration = max(0.5, end - start)

    delogo_rects = resolve_delogo_rects(
        src,
        source_site,
        start,
        end,
        remove=remove_logos,
        mode=logo_removal_mode,
        work_dir=work_dir,
    )
    if delogo_rects:
        log.info(
            "watermark_zones video=%s site=%s zones=%s",
            src.name,
            source_site,
            [(r.x, r.y, r.w, r.h) for r in delogo_rects],
        )

    crop_filter = None
    if crop_norm and all(
        crop_norm.get(k) is not None for k in ("x", "y", "w", "h")
    ):
        vw, vh = probe_video_size(src)
        cx = max(0.0, min(1.0, float(crop_norm["x"])))
        cy = max(0.0, min(1.0, float(crop_norm["y"])))
        cw = max(0.05, min(1.0 - cx, float(crop_norm["w"])))
        ch = max(0.05, min(1.0 - cy, float(crop_norm["h"])))
        px = int(cx * vw)
        py = int(cy * vh)
        pw = max(2, int(cw * vw) // 2 * 2)
        ph = max(2, int(ch * vh) // 2 * 2)
        if px + pw > vw:
            pw = vw - px
        if py + ph > vh:
            ph = vh - py
        crop_filter = f"crop={pw}:{ph}:{px}:{py}"

    vf = _build_normalize_vf(
        duration,
        delogo_rects,
        ken_burns=ken_burns,
        fade_sec=fade_sec,
        target_w=target_w,
        target_h=target_h,
        crop_filter=crop_filter,
    )
    run_ffmpeg([
        "-ss", str(max(0, start - 0.1)),
        "-i", str(src),
        "-t", str(duration + 0.2),
        "-vf", vf,
        "-c:v", "libx264", "-preset", "fast", "-crf", "20",
        "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "128k",
        "-movflags", "+faststart",
        str(dest),
    ])
    return dest


def _xfade_pair(left: Path, right: Path, dest: Path, xfade_sec: float) -> Path:
    """Crossfade exactly two clips. One filter graph of 22 inputs gets killed."""
    d0 = probe_duration(left)
    d1 = probe_duration(right)
    fade = min(xfade_sec, max(0.05, d0 / 2), max(0.05, d1 / 2))
    offset = max(0.0, d0 - fade)
    both_audio = has_audio_stream(left) and has_audio_stream(right)
    if both_audio:
        filter_complex = (
            f"[0:v][1:v]xfade=transition=fade:duration={fade:.3f}:offset={offset:.3f}[vout];"
            f"[0:a][1:a]acrossfade=d={fade:.3f}[aout]"
        )
        maps = ["-map", "[vout]", "-map", "[aout]", "-c:a", "aac", "-b:a", "128k"]
    else:
        filter_complex = (
            f"[0:v][1:v]xfade=transition=fade:duration={fade:.3f}:offset={offset:.3f}[vout]"
        )
        maps = ["-map", "[vout]", "-an"]
    timeout = min(3600, max(600, int((d0 + d1) * 12)))
    run_ffmpeg(
        [
            "-i", str(left),
            "-i", str(right),
            "-filter_complex", filter_complex,
            *maps,
            "-c:v", "libx264", "-preset", "fast", "-crf", "20",
            "-movflags", "+faststart",
            str(dest),
        ],
        timeout=timeout,
    )
    return dest


def concat_with_xfade(
    segments: list[Path],
    out_path: Path,
    xfade_sec: float = 0.5,
) -> Path:
    if not segments:
        raise ValueError("No segments to concat")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if len(segments) == 1:
        if segments[0].resolve() != out_path.resolve():
            shutil.copyfile(segments[0], out_path)
        return out_path

    xfade_sec = max(0.1, min(xfade_sec, 1.5))
    work = out_path.parent / f".xfade-{out_path.stem}"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    try:
        current = list(segments)
        pass_i = 0
        while len(current) > 1:
            nxt: list[Path] = []
            pair_i = 0
            i = 0
            while i < len(current):
                if i + 1 >= len(current):
                    nxt.append(current[i])
                    break
                dest = work / f"p{pass_i}_{pair_i:03d}.mp4"
                log.info(
                    "xfade_pair pass=%s pair=%s of=%s",
                    pass_i,
                    pair_i,
                    len(current) // 2,
                )
                _xfade_pair(current[i], current[i + 1], dest, xfade_sec)
                nxt.append(dest)
                pair_i += 1
                i += 2
            current = nxt
            pass_i += 1
        shutil.copyfile(current[0], out_path)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return out_path


def apply_body_bookends(body_path: Path, out_path: Path, fade_sec: float = 0.3) -> Path:
    """Short fade-in at start and fade-out at end of the composed body."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    duration = probe_duration(body_path)
    if duration <= fade_sec * 2:
        out_path.write_bytes(body_path.read_bytes())
        return out_path

    fade_out_start = duration - fade_sec
    has_audio = has_audio_stream(body_path)
    vf = (
        f"fade=t=in:st=0:d={fade_sec:.3f},"
        f"fade=t=out:st={fade_out_start:.3f}:d={fade_sec:.3f},"
        f"format=yuv420p"
    )
    args = ["-i", str(body_path), "-vf", vf, "-c:v", "libx264", "-preset", "fast", "-crf", "20"]
    if has_audio:
        af = f"afade=t=in:st=0:d={fade_sec:.3f},afade=t=out:st={fade_out_start:.3f}:d={fade_sec:.3f}"
        args.extend(["-af", af, "-c:a", "aac", "-b:a", "128k"])
    else:
        args.append("-an")
    args.extend(["-movflags", "+faststart", str(out_path)])
    run_ffmpeg(args)
    return out_path


def concat_simple(parts: list[Path], out_path: Path) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    list_file = out_path.parent / "concat.txt"
    list_file.write_text("\n".join(f"file '{p.resolve()}'" for p in parts))
    run_ffmpeg([
        "-f", "concat", "-safe", "0", "-i", str(list_file),
        "-c", "copy",
        "-movflags", "+faststart",
        str(out_path),
    ])
    return out_path


def extract_frame(video_path: Path, out_path: Path, at_sec: float = 0.5) -> Path:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    run_ffmpeg([
        "-ss", str(at_sec),
        "-i", str(video_path),
        "-frames:v", "1",
        "-q:v", "3",
        str(out_path),
    ], timeout=120)
    return out_path


def overlay_logo(
    video_path: Path,
    out_path: Path,
    logo_path: Path,
    position: str = "bottom-right",
    opacity: float = 0.85,
) -> Path:
    margin = 24
    positions = {
        "top-left": f"{margin}:{margin}",
        "top-right": f"W-w-{margin}:{margin}",
        "bottom-left": f"{margin}:H-h-{margin}",
        "bottom-right": f"W-w-{margin}:H-h-{margin}",
    }
    xy = positions.get(position, positions["bottom-right"])
    out_path.parent.mkdir(parents=True, exist_ok=True)
    run_ffmpeg([
        "-i", str(video_path),
        "-i", str(logo_path),
        "-filter_complex",
        f"[1:v]format=rgba,colorchannelmixer=aa={opacity}[logo];"
        f"[0:v][logo]overlay={xy}:format=auto,format=yuv420p",
        "-c:v", "libx264", "-preset", "fast", "-crf", "20",
        "-c:a", "copy",
        "-movflags", "+faststart",
        str(out_path),
    ])
    return out_path

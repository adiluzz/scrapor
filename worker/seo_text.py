"""SEO text hygiene for scraped metadata.

Scraped descriptions/titles often mention the source tube ("watch free on
en.paradisehill.cc", "XVideosRED", …). Those strings end up in meta, JSON-LD
and the video sitemap and tell Google our pages are copies of other sites —
so every description and title is cleaned at insert time.
"""

import re
from datetime import datetime, timezone

# Source-site names / domains that must never appear in our copy.
_SOURCE_PATTERNS = [
    r"(?:en\.)?paradisehill\.cc",
    r"paradise\s*hill",
    r"pornone(?:[\s.]*com)?",
    r"eporner(?:[\s.]*com)?",
    r"xhamster(?:[\s.]*(?:com|desi))?",
    r"xnxx(?:[\s.]*com)?",
    r"abxxx(?:[\s.]*com)?",
    r"xozilla(?:[\s.]*(?:xxx|com))?",
    r"pisshamster(?:[\s.]*com)?",
    r"redtube(?:[\s.]*com)?",
    r"spankbang(?:[\s.]*com)?",
    r"youporn(?:[\s.]*com)?",
    r"hqporner(?:[\s.]*com)?",
    r"pornhub(?:[\s.]*com)?",
    r"xvideos(?:red)?(?:[\s.]*com)?",
    r"tube8(?:[\s.]*com)?",
]

# Boilerplate sentences that only exist to funnel traffic to the source.
_BOILERPLATE_RES = [
    re.compile(
        r"[^.!?\n]*\b(?:watch|stream|download)[^.!?\n]*\b(?:free|now|online|full)\b[^.!?\n]*"
        r"\b(?:on|at)\s+(?:%s)[^.!?\n]*[.!?]?" % "|".join(_SOURCE_PATTERNS),
        re.IGNORECASE,
    ),
    re.compile(r"[^.!?\n]*\buploaded\s+(?:by|to|on)\b[^.!?\n]*[.!?]?", re.IGNORECASE),
    re.compile(r"[^.!?\n]*\bfor\s+free\s+(?:on|at)\s+(?:%s)[^.!?\n]*[.!?]?" % "|".join(_SOURCE_PATTERNS), re.IGNORECASE),
]

_SOURCE_RE = re.compile(r"(?:%s)" % "|".join(_SOURCE_PATTERNS), re.IGNORECASE)
_URL_RE = re.compile(r"https?://\S+|www\.\S+", re.IGNORECASE)


def _tidy_whitespace(out: str) -> str:
    out = re.sub(r"\b(?:on|at|from|via)\s*(?=[.,!?]|$)", "", out, flags=re.IGNORECASE)
    out = re.sub(r"\s+([.,!?;:])", r"\1", out)
    out = re.sub(r"([.,!?;:])\1+", r"\1", out)
    out = re.sub(r"\s{2,}", " ", out).strip(" -–—,;:")
    return out.strip()


def clean_description(text: str | None) -> str | None:
    """Strip source-site names, URLs, and traffic-funnel boilerplate."""
    if not text:
        return None
    out = str(text)
    for pattern in _BOILERPLATE_RES:
        out = pattern.sub(" ", out)
    out = _URL_RE.sub(" ", out)
    out = _SOURCE_RE.sub(" ", out)
    out = _tidy_whitespace(out)
    return out or None


def clean_title(text: str | None) -> str:
    """Strip source-site names/URLs from a video title (lighter than description)."""
    if not text:
        return "video"
    out = str(text)
    out = _URL_RE.sub(" ", out)
    out = _SOURCE_RE.sub(" ", out)
    out = _tidy_whitespace(out)
    # Collapse leftover empty brackets/parens from stripped tokens.
    out = re.sub(r"\[\s*\]|\(\s*\)", " ", out)
    out = re.sub(r"\s{2,}", " ", out).strip(" -–—,;:|")
    return out.strip() or "video"


def parse_upload_date(value) -> datetime | None:
    """Parse a source upload date (yt-dlp YYYYMMDD, ISO 8601, or datetime)."""
    if not value:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    s = str(value).strip()
    if not s:
        return None
    if re.fullmatch(r"\d{8}", s):  # yt-dlp upload_date
        try:
            return datetime.strptime(s, "%Y%m%d").replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None

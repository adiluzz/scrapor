"""Gluetun control-API helpers for automatic VPN IP rotation on scrape geo-blocks."""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
from typing import Any

log = logging.getLogger("worker")

GLUETUN_CONTROL_URL = (os.environ.get("GLUETUN_CONTROL_URL") or "http://gluetun:8000").rstrip("/")
GLUETUN_API_KEY = (os.environ.get("GLUETUN_API_KEY") or "").strip()
VPN_ROTATE_ENABLED = os.environ.get("SCRAPE_VPN_ROTATE_ENABLED", "true").lower() not in (
    "0",
    "false",
    "no",
)
VPN_ROTATE_MAX_PER_RUN = max(0, int(os.environ.get("SCRAPE_VPN_ROTATE_MAX_PER_RUN", "5")))
VPN_ROTATE_COOLDOWN_SEC = float(os.environ.get("SCRAPE_VPN_ROTATE_COOLDOWN_SEC", "90"))
VPN_ROTATE_TIMEOUT_SEC = float(os.environ.get("SCRAPE_VPN_ROTATE_TIMEOUT_SEC", "120"))

_rotate_lock = threading.Lock()
_rotate_count = 0
_last_rotate_at = 0.0
_last_rotate_ok = False


def _j(msg: dict | str) -> str:
    if isinstance(msg, str):
        return msg
    return json.dumps(msg, ensure_ascii=False, default=str)


def is_geo_blocked(reason: str | None = None, stderr: str | None = None) -> bool:
    """True when download failure looks like XHamster/legal geo-block (HTTP 451)."""
    blob = f"{reason or ''}\n{stderr or ''}".lower()
    if not blob.strip():
        return False
    return (
        "451" in blob
        or "unavailable for legal reasons" in blob
        or "video-geo-blocked" in blob
        or "geo-blocked" in blob
        or "geo blocked" in blob
    )


def geo_block_fail_reason() -> str:
    return "Geo-blocked (HTTP 451)"


def _control_request(method: str, path: str, body: dict | None = None, timeout: float = 30) -> Any:
    url = f"{GLUETUN_CONTROL_URL}{path}"
    data = None
    headers = {"Accept": "application/json"}
    if GLUETUN_API_KEY:
        headers["X-API-Key"] = GLUETUN_API_KEY
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", "ignore")
        if not raw:
            return {}
        return json.loads(raw)


def get_public_ip() -> str | None:
    """Return Gluetun's current public VPN exit IP, or None on error."""
    try:
        data = _control_request("GET", "/v1/publicip/ip", timeout=15)
    except Exception as e:  # noqa: BLE001
        log.warning(_j({"event": "vpn_public_ip_failed", "reason": str(e)[:300]}))
        return None
    if not isinstance(data, dict):
        return None
    ip = data.get("public_ip") or data.get("ip") or data.get("publicIP")
    return str(ip).strip() if ip else None


def get_vpn_status() -> str | None:
    try:
        data = _control_request("GET", "/v1/vpn/status", timeout=15)
    except Exception as e:  # noqa: BLE001
        log.warning(_j({"event": "vpn_status_failed", "reason": str(e)[:300]}))
        return None
    if not isinstance(data, dict):
        return None
    status = data.get("status")
    return str(status).strip().lower() if status else None


def _set_vpn_status(status: str) -> None:
    _control_request("PUT", "/v1/vpn/status", body={"status": status}, timeout=60)


def _wait_healthy_ip(old_ip: str | None, timeout_sec: float, require_change: bool) -> str | None:
    """
    Poll until VPN status is running AND public IP is known.

    OpenVPN may briefly report running before the tunnel is usable, or crash
    mid-handshake — keep polling through crashed/retry cycles within timeout.
    """
    deadline = time.monotonic() + timeout_sec
    last_status = None
    while time.monotonic() < deadline:
        status = get_vpn_status()
        last_status = status
        if status == "running":
            new_ip = get_public_ip()
            if new_ip and (not require_change or not old_ip or new_ip != old_ip):
                return new_ip
        time.sleep(2)
    # Final attempt even if status flapped.
    new_ip = get_public_ip()
    if new_ip and (not require_change or not old_ip or new_ip != old_ip):
        return new_ip
    log.warning(
        _j(
            {
                "event": "vpn_rotate_wait_timeout",
                "lastStatus": last_status,
                "oldIp": old_ip,
                "requireChange": require_change,
            }
        )
    )
    return new_ip if new_ip and not require_change else None


def rotate_vpn() -> tuple[bool, str | None, str | None]:
    """
    Stop/start Gluetun VPN to pick a new exit.

    Returns (ok, old_ip, new_ip). Caller must hold _rotate_lock if coordinating.
    """
    old_ip = get_public_ip()
    log.info(_j({"event": "vpn_rotate_start", "oldIp": old_ip}))
    try:
        _set_vpn_status("stopped")
        time.sleep(2)
        _set_vpn_status("running")
        # Prefer a changed exit IP; fall back to any healthy IP so downloads can continue.
        new_ip = _wait_healthy_ip(old_ip, VPN_ROTATE_TIMEOUT_SEC, require_change=True)
        if not new_ip:
            new_ip = _wait_healthy_ip(old_ip, max(30.0, VPN_ROTATE_TIMEOUT_SEC / 2), require_change=False)
        ok = bool(new_ip)
        changed = bool(new_ip and old_ip and new_ip != old_ip)
        log.info(
            _j(
                {
                    "event": "vpn_rotate_done",
                    "ok": ok,
                    "ipChanged": changed,
                    "oldIp": old_ip,
                    "newIp": new_ip,
                }
            )
        )
        return ok, old_ip, new_ip
    except Exception as e:  # noqa: BLE001
        log.warning(
            _j(
                {
                    "event": "vpn_rotate_failed",
                    "reason": str(e)[:500],
                    "oldIp": old_ip,
                }
            )
        )
        return False, old_ip, None


def reset_run_rotation_budget() -> None:
    """Call at the start of each scrape run so the per-run cap resets."""
    global _rotate_count
    with _rotate_lock:
        _rotate_count = 0


def request_rotate(run_id: str | None = None) -> bool:
    """
    Rotate VPN if enabled, under cooldown, and under per-process max.

    Thread-safe: concurrent callers wait on the lock; only one rotation runs.
    Returns True if a rotation completed successfully during this call, or if
    another thread just finished a successful rotation while we waited (so the
    caller should retry the download).
    """
    global _rotate_count, _last_rotate_at, _last_rotate_ok

    if not VPN_ROTATE_ENABLED:
        log.info(_j({"event": "vpn_rotate_skipped", "reason": "disabled", "runId": run_id}))
        return False
    if not GLUETUN_API_KEY:
        log.warning(_j({"event": "vpn_rotate_skipped", "reason": "missing GLUETUN_API_KEY", "runId": run_id}))
        return False

    with _rotate_lock:
        now = time.monotonic()
        if _rotate_count >= VPN_ROTATE_MAX_PER_RUN:
            log.info(
                _j(
                    {
                        "event": "vpn_rotate_skipped",
                        "reason": "max_per_run",
                        "count": _rotate_count,
                        "max": VPN_ROTATE_MAX_PER_RUN,
                        "runId": run_id,
                    }
                )
            )
            return False
        if _last_rotate_at and (now - _last_rotate_at) < VPN_ROTATE_COOLDOWN_SEC:
            # Another thread may have just rotated; tell caller to retry.
            log.info(
                _j(
                    {
                        "event": "vpn_rotate_skipped",
                        "reason": "cooldown",
                        "cooldownSec": VPN_ROTATE_COOLDOWN_SEC,
                        "lastOk": _last_rotate_ok,
                        "runId": run_id,
                    }
                )
            )
            return _last_rotate_ok

        ok, old_ip, new_ip = rotate_vpn()
        _rotate_count += 1
        _last_rotate_at = time.monotonic()
        _last_rotate_ok = ok
        if ok:
            log.info(
                _j(
                    {
                        "event": "vpn_rotate_applied",
                        "runId": run_id,
                        "count": _rotate_count,
                        "oldIp": old_ip,
                        "newIp": new_ip,
                    }
                )
            )
        return ok

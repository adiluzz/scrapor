#!/usr/bin/env python3
"""Unit tests for worker CDN proxy handling (XHamster SOCKS5 / ParadiseHill direct)."""

import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
sys.path.insert(0, os.path.join(ROOT, "worker"))

import worker as w  # noqa: E402


class CdnProxyBypassTests(unittest.TestCase):
    def test_xhamster_cdn_detection(self):
        self.assertTrue(w._is_xhamster_cdn("https://video-nss.xhcdn.com/x/240p.av1.mp4.m3u8"))
        self.assertTrue(w._is_xhamster_cdn("https://video-am.xhcdn.com/token/_TPL_.h264.mp4.m3u8"))
        self.assertTrue(w._is_xhamster_cdn("https://ic-vt-nss.xhcdn.com/a/thumb.webp"))
        self.assertFalse(w._is_xhamster_cdn("https://xhamster.com/videos/foo"))
        self.assertFalse(w._is_xhamster_cdn("https://example.com/xhcdn.com/foo"))

    def test_socks_proxy_url_parsing(self):
        self.assertEqual(w._socks_proxy_url("socks5://gluetun:1080"), "socks5://gluetun:1080")
        self.assertEqual(w._socks_proxy_url("gluetun:1080"), "socks5://gluetun:1080")
        self.assertIsNone(w._socks_proxy_url(""))
        self.assertIsNone(w._socks_proxy_url("http://gluetun:8888"))

    def test_dl_env_xhcdn_strips_http_proxy_keeps_socks(self):
        prev = w.SCRAPE_SOCKS_PROXY
        w.SCRAPE_SOCKS_PROXY = "socks5://gluetun:1080"
        try:
            base = {
                "HTTP_PROXY": "http://gluetun:8888",
                "HTTPS_PROXY": "http://gluetun:8888",
                "http_proxy": "http://gluetun:8888",
                "https_proxy": "http://gluetun:8888",
                "PATH": "/usr/bin",
            }
            env = w._dl_env_for_url(
                base,
                "https://video-nss.xhcdn.com/x/multi=426x240:240p:/_TPL_.av1.mp4.m3u8",
            )
            for key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
                self.assertNotIn(key, env)
            self.assertEqual(env["ALL_PROXY"], "socks5://gluetun:1080")
            self.assertEqual(env["PATH"], "/usr/bin")
        finally:
            w.SCRAPE_SOCKS_PROXY = prev

    def test_dl_env_keeps_http_proxy_for_html_hosts(self):
        base = {"HTTP_PROXY": "http://gluetun:8888", "HTTPS_PROXY": "http://gluetun:8888"}
        env = w._dl_env_for_url(base, "https://xhamster.com/videos/foo")
        self.assertEqual(env.get("HTTP_PROXY"), "http://gluetun:8888")
        self.assertEqual(env.get("HTTPS_PROXY"), "http://gluetun:8888")

    def test_dl_env_paradisehill_goes_direct(self):
        base = {
            "HTTP_PROXY": "http://gluetun:8888",
            "HTTPS_PROXY": "http://gluetun:8888",
            "ALL_PROXY": "socks5://gluetun:1080",
        }
        env = w._dl_env_for_url(base, "https://v1.paradisehill.cc/video.mp4")
        for key in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "all_proxy"):
            self.assertNotIn(key, env)
        self.assertIn("paradisehill.cc", env["NO_PROXY"])

    def test_m3u8_qualities_from_multi(self):
        url = (
            "https://video-nss.xhcdn.com/tok/media=hls4/"
            "multi=256x144:144p:,426x240:240p:,854x480:480p:,1280x720:720p:/"
            "_TPL_.av1.mp4.m3u8"
        )
        self.assertEqual(
            w._m3u8_qualities(url),
            ("720p", "480p", "240p", "144p"),
        )
        # 2160p may be advertised but must stay capped out of the preference list.
        url_4k = url.replace("720p:", "720p:,1920x1080:1080p:,3840x2160:2160p:")
        self.assertEqual(
            w._m3u8_qualities(url_4k),
            ("1080p", "720p", "480p", "240p", "144p"),
        )

    def test_m3u8_qualities_fallback(self):
        self.assertEqual(w._m3u8_qualities("https://cdn.example/_TPL_.m3u8"), w.M3U8_QUALITIES)


if __name__ == "__main__":
    unittest.main()

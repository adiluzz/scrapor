#!/usr/bin/env python3
"""Unit tests for Gluetun VPN rotate helpers (no live VPN)."""

from __future__ import annotations

import os
import sys
import threading
import unittest
from unittest.mock import patch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "worker"))

import gluetun_vpn as gv  # noqa: E402


class GeoBlockDetectionTests(unittest.TestCase):
    def test_detects_http_451(self):
        self.assertTrue(gv.is_geo_blocked("HTTP Error 451: Unavailable For Legal Reasons"))

    def test_detects_video_geo_blocked_in_stderr(self):
        self.assertTrue(
            gv.is_geo_blocked(
                "m3u8 download failed",
                stderr="ERROR: Unable to download webpage: HTTP Error 451 (video-geo-blocked)",
            )
        )

    def test_ignores_unrelated_failures(self):
        self.assertFalse(gv.is_geo_blocked("timeout after 120s", stderr="Connection reset by peer"))
        self.assertFalse(gv.is_geo_blocked("TLS handshake failed"))
        self.assertFalse(gv.is_geo_blocked("Invalid data found when processing input"))

    def test_fail_reason_label(self):
        self.assertEqual(gv.geo_block_fail_reason(), "Geo-blocked (HTTP 451)")


class RotatorCapTests(unittest.TestCase):
    def setUp(self):
        # Reset module globals between tests.
        with gv._rotate_lock:
            gv._rotate_count = 0
            gv._last_rotate_at = 0.0
            gv._last_rotate_ok = False

    @patch.object(gv, "VPN_ROTATE_ENABLED", True)
    @patch.object(gv, "GLUETUN_API_KEY", "test-key")
    @patch.object(gv, "VPN_ROTATE_MAX_PER_RUN", 2)
    @patch.object(gv, "VPN_ROTATE_COOLDOWN_SEC", 0)
    @patch.object(gv, "rotate_vpn", return_value=(True, "1.1.1.1", "2.2.2.2"))
    def test_respects_max_per_run(self, mock_rotate):
        self.assertTrue(gv.request_rotate(run_id="r1"))
        self.assertTrue(gv.request_rotate(run_id="r1"))
        self.assertFalse(gv.request_rotate(run_id="r1"))
        self.assertEqual(mock_rotate.call_count, 2)

    @patch.object(gv, "VPN_ROTATE_ENABLED", True)
    @patch.object(gv, "GLUETUN_API_KEY", "test-key")
    @patch.object(gv, "VPN_ROTATE_MAX_PER_RUN", 5)
    @patch.object(gv, "VPN_ROTATE_COOLDOWN_SEC", 90)
    @patch.object(gv, "rotate_vpn", return_value=(True, "1.1.1.1", "2.2.2.2"))
    def test_cooldown_skips_second_rotate_but_allows_retry(self, mock_rotate):
        self.assertTrue(gv.request_rotate(run_id="r1"))
        # Still within cooldown: no second rotate, but last_ok → True so caller retries.
        self.assertTrue(gv.request_rotate(run_id="r1"))
        self.assertEqual(mock_rotate.call_count, 1)

    @patch.object(gv, "VPN_ROTATE_ENABLED", False)
    @patch.object(gv, "GLUETUN_API_KEY", "test-key")
    @patch.object(gv, "rotate_vpn")
    def test_disabled_skips(self, mock_rotate):
        self.assertFalse(gv.request_rotate(run_id="r1"))
        mock_rotate.assert_not_called()

    @patch.object(gv, "VPN_ROTATE_ENABLED", True)
    @patch.object(gv, "GLUETUN_API_KEY", "")
    @patch.object(gv, "rotate_vpn")
    def test_missing_api_key_skips(self, mock_rotate):
        self.assertFalse(gv.request_rotate(run_id="r1"))
        mock_rotate.assert_not_called()

    @patch.object(gv, "VPN_ROTATE_ENABLED", True)
    @patch.object(gv, "GLUETUN_API_KEY", "test-key")
    @patch.object(gv, "VPN_ROTATE_MAX_PER_RUN", 5)
    @patch.object(gv, "VPN_ROTATE_COOLDOWN_SEC", 0)
    @patch.object(gv, "rotate_vpn", return_value=(True, "1.1.1.1", "3.3.3.3"))
    def test_reset_run_budget(self, mock_rotate):
        self.assertTrue(gv.request_rotate(run_id="r1"))
        gv.reset_run_rotation_budget()
        with gv._rotate_lock:
            self.assertEqual(gv._rotate_count, 0)
        self.assertTrue(gv.request_rotate(run_id="r2"))
        self.assertEqual(mock_rotate.call_count, 2)

    @patch.object(gv, "VPN_ROTATE_ENABLED", True)
    @patch.object(gv, "GLUETUN_API_KEY", "test-key")
    @patch.object(gv, "VPN_ROTATE_MAX_PER_RUN", 1)
    @patch.object(gv, "VPN_ROTATE_COOLDOWN_SEC", 0)
    def test_lock_serializes_concurrent_rotates(self):
        calls = []
        barrier = threading.Barrier(3)

        def fake_rotate():
            calls.append(threading.current_thread().name)
            return True, "1.1.1.1", "9.9.9.9"

        with patch.object(gv, "rotate_vpn", side_effect=fake_rotate):
            results = []

            def worker():
                barrier.wait()
                results.append(gv.request_rotate(run_id="r1"))

            threads = [threading.Thread(target=worker) for _ in range(3)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()

        # Cap=1 → only one real rotate; others hit max_per_run after first.
        self.assertEqual(len(calls), 1)
        self.assertEqual(sum(1 for r in results if r), 1)


if __name__ == "__main__":
    unittest.main()

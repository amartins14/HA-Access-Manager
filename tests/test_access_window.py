"""Allowed-access window rules; no HA install needed."""
from datetime import datetime, timedelta, timezone
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "access_window", Path(__file__).resolve().parents[1] / "custom_components/access_manager/access_window.py")
window = importlib.util.module_from_spec(spec)
spec.loader.exec_module(window)

NOW = datetime(2026, 11, 27, 12, 0, tzinfo=timezone.utc)
HOUR = timedelta(hours=1)


class WindowTests(unittest.TestCase):
    def test_parse_requires_timezone(self):
        self.assertEqual(window.parse_time("2026-11-27T12:00:00Z", "x"), NOW)
        self.assertEqual(window.parse_time("2026-11-27T13:00:00+01:00", "x"), NOW)
        self.assertIsNone(window.parse_time("", "x"))
        with self.assertRaises(ValueError):
            window.parse_time("2026-11-27T12:00:00", "access start")
        with self.assertRaises(ValueError):
            window.parse_time("tomorrow", "access start")

    def test_end_after_start(self):
        with self.assertRaises(ValueError):
            window.clean_window("2026-11-28T00:00:00Z", "2026-11-27T00:00:00Z")
        self.assertEqual(window.clean_window(None, None), (None, None))

    def test_status_and_activity(self):
        cases = [
            (True, None, None, "active", True),
            (False, None, None, "disabled", False),
            (True, NOW + HOUR, None, "scheduled", False),
            (True, None, NOW, "expired", False),  # The end itself is already outside.
            (True, NOW - HOUR, NOW + HOUR, "active", True),
            (False, NOW - HOUR, NOW + HOUR, "disabled", False),
        ]
        for enabled, start, end, status, active in cases:
            self.assertEqual(window.status(enabled, start, end, NOW), status)
            self.assertEqual(window.should_be_active(enabled, start, end, NOW), active)

    def test_next_change_is_earliest_future_boundary(self):
        windows = [(NOW - HOUR, NOW + 5 * HOUR), (NOW + 2 * HOUR, None), (None, NOW - HOUR)]
        self.assertEqual(window.next_change(windows, NOW), NOW + 2 * HOUR)
        self.assertIsNone(window.next_change([(None, NOW - HOUR)], NOW))

    def test_duration_limits(self):
        self.assertIsNone(window.clean_duration(None))
        self.assertEqual(window.clean_duration(72), 72)
        for bad in (0, -1, 24 * 367, True, 1.5, "3"):
            with self.assertRaises(ValueError):
                window.clean_duration(bad)

    def test_iso_is_utc(self):
        self.assertEqual(window.iso(NOW), "2026-11-27T12:00:00Z")
        self.assertIsNone(window.iso(None))


if __name__ == "__main__":
    unittest.main()

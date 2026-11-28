"""Home Assistant version check; no HA install needed."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "compat", Path(__file__).resolve().parents[1] / "custom_components/access_manager/compat.py")
compat = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compat)


class CompatTests(unittest.TestCase):
    def test_status_by_release_line(self):
        cases = {"2026.10.1": "tested", "2026.11.3": "tested", "2026.11.0b2": "tested",
                 "2026.12.0": "newer", "2027.1.0": "newer", "2026.9.4": "older", "dev": "unknown"}
        for version, status in cases.items():
            self.assertEqual(compat.check(version)["status"], status, version)

    def test_ok_only_when_tested_and_nothing_missing(self):
        self.assertTrue(compat.check("2026.11.3")["ok"])
        self.assertFalse(compat.check("2026.12.0")["ok"])
        missing = compat.check("2026.11.3", ["conversation/prepare", "conversation/prepare"])
        self.assertFalse(missing["ok"])
        self.assertEqual(missing["missing"], ["conversation/prepare"])

    def test_messages(self):
        self.assertEqual(compat.describe(compat.check("2026.11.3")), "")
        newer = compat.describe(compat.check("2026.12.0"))
        self.assertIn("newer than the versions", newer)
        self.assertIn("may not fully work", newer)
        self.assertIn("older than 2026.10.0", compat.describe(compat.check("2026.9.0")))
        self.assertIn("filtering is off: /api/logbook",
                      compat.describe(compat.check("2026.11.3", ["/api/logbook"])))


if __name__ == "__main__":
    unittest.main()

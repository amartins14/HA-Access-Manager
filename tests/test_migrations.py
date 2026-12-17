"""Upgrading Access Manager's stored data (migrations.py), without Home Assistant."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "custom_components" / "access_manager"))

from migrations import STEPS, VERSIONS, MigrationError, migrate  # noqa: E402

KEY = "access_manager.roles"


class MigrateTest(unittest.TestCase):
    def test_every_file_has_a_version_and_steps(self):
        self.assertEqual(set(VERSIONS), {"access_manager.roles", "access_manager.users", "access_manager.history"})
        self.assertEqual(set(STEPS), set(VERSIONS))
        for key, (major, minor) in VERSIONS.items():
            self.assertGreaterEqual((major, minor), (1, 1), key)

    def test_current_and_newer_minor_are_kept_as_they_are(self):
        data = {"roles": {"a": {}}}
        self.assertIs(migrate(KEY, VERSIONS[KEY], data), data)
        self.assertIs(migrate(KEY, (VERSIONS[KEY][0], VERSIONS[KEY][1] + 3), data), data)

    def test_newer_major_is_refused(self):
        with self.assertRaises(MigrationError):
            migrate(KEY, (VERSIONS[KEY][0] + 1, 1), {})

    def test_steps_run_in_order(self):
        versions = {KEY: (2, 3)}
        steps = {KEY: {
            (1, 1): (lambda d: {**d, "a": 1}, (1, 2)),
            (1, 2): (lambda d: {**d, "b": d["a"] + 1}, (2, 1)),
            (2, 2): (lambda d: {**d, "c": d["b"] + 1}, (2, 3)),
        }}
        self.assertEqual(migrate(KEY, (1, 1), {}, versions=versions, steps=steps), {"a": 1, "b": 2, "c": 3})
        # 2.1 -> 2.2 has nothing to change: skipped.
        self.assertEqual(migrate(KEY, (2, 1), {"b": 5}, versions=versions, steps=steps), {"b": 5, "c": 6})

    def test_missing_major_step_and_backward_step_are_refused(self):
        with self.assertRaises(MigrationError):
            migrate(KEY, (1, 1), {}, versions={KEY: (2, 1)}, steps={KEY: {}})
        with self.assertRaises(MigrationError):
            migrate(KEY, (1, 1), {}, versions={KEY: (1, 3)}, steps={KEY: {(1, 1): (dict, (1, 1))}})


if __name__ == "__main__":
    unittest.main()

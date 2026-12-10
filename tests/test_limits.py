"""Action limits and change-history wording; no HA install needed."""
import importlib.util
from pathlib import Path
import unittest

BASE = Path(__file__).resolve().parents[1] / "custom_components/access_manager"


def load(name):
    spec = importlib.util.spec_from_file_location(name, BASE / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


limits = load("limits")
history = load("history")
LIMITS = {"temp_min": 16.0, "temp_max": 26.0, "light_max": 60, "volume_max": 40}


class CleanTests(unittest.TestCase):
    def test_keeps_only_set_values(self):
        self.assertEqual(limits.clean_limits({"temp_min": 16, "temp_max": None, "light_max": 59.6}),
                         {"temp_min": 16.0, "light_max": 60})
        self.assertEqual(limits.clean_limits(None), {})

    def test_rejects_bad_values(self):
        for bad in ({"light_max": 0}, {"light_max": 101}, {"volume_max": True}, {"temp_min": 30, "temp_max": 20},
                    {"temp_min": "20"}, {"other": 1}, {"temp_max": float("nan")}):
            with self.assertRaises(ValueError, msg=bad):
                limits.clean_limits(bad)


class ClampTests(unittest.TestCase):
    def test_thermostat_range(self):
        data, changed = limits.clamp_call("climate", "set_temperature", {"entity_id": "climate.x", "temperature": 30}, LIMITS)
        self.assertTrue(changed)
        self.assertEqual(data["temperature"], 26.0)
        data, _ = limits.clamp_call("climate", "set_temperature", {"target_temp_low": 10, "target_temp_high": 24}, LIMITS)
        self.assertEqual((data["target_temp_low"], data["target_temp_high"]), (16.0, 24))
        self.assertFalse(limits.clamp_call("climate", "set_temperature", {"temperature": 21}, LIMITS)[1])

    def test_light_brightness(self):
        self.assertEqual(limits.clamp_call("light", "turn_on", {"brightness_pct": 100}, LIMITS)[0]["brightness_pct"], 60)
        self.assertEqual(limits.clamp_call("light", "turn_on", {"brightness": 255}, LIMITS)[0]["brightness"], 153)
        self.assertFalse(limits.clamp_call("light", "turn_on", {"brightness_step_pct": 50}, LIMITS)[1],
                         "relative steps are checked after the fact")
        self.assertFalse(limits.clamp_call("light", "turn_off", {"brightness": 255}, LIMITS)[1])

    def test_volume(self):
        self.assertEqual(limits.clamp_call("media_player", "volume_set", {"volume_level": 0.9}, LIMITS)[0]["volume_level"], 0.4)

    def test_no_limits_no_change(self):
        self.assertEqual(limits.clamp_call("light", "turn_on", {"brightness": 255}, {}), ({"brightness": 255}, False))
        self.assertFalse(limits.clamp_call("climate", "set_temperature", {"temperature": 30}, {"light_max": 50})[1])


class CorrectionTests(unittest.TestCase):
    def test_light_set_back(self):
        self.assertEqual(limits.correction("light.x", "on", {"brightness": 255}, LIMITS),
                         ("light", "turn_on", {"entity_id": "light.x", "brightness": 153}))
        self.assertIsNone(limits.correction("light.x", "on", {"brightness": 154}, LIMITS), "rounding slack")
        self.assertIsNone(limits.correction("light.x", "off", {"brightness": 255}, LIMITS))

    def test_climate_range_sent_whole(self):
        self.assertEqual(limits.correction("climate.x", "heat_cool", {"target_temp_low": 12, "target_temp_high": 22}, LIMITS),
                         ("climate", "set_temperature", {"entity_id": "climate.x", "target_temp_low": 16.0, "target_temp_high": 22}))
        self.assertIsNone(limits.correction("climate.x", "heat", {"temperature": 20}, LIMITS))

    def test_volume_set_back(self):
        self.assertEqual(limits.correction("media_player.tv", "on", {"volume_level": 0.8}, LIMITS),
                         ("media_player", "volume_set", {"entity_id": "media_player.tv", "volume_level": 0.4}))
        self.assertIsNone(limits.correction("sensor.x", "5", {}, LIMITS))


class HistoryTests(unittest.TestCase):
    USER = {"name": "Gil", "username": "gil", "role": "guest", "admin": False, "enabled": True,
            "starts_at": None, "ends_at": None, "local_only": False}

    def test_user_changes(self):
        after = {**self.USER, "role": "kids", "ends_at": "2026-12-01T10:00:00+00:00", "enabled": False}
        names = {"guest": "Guest", "kids": "Kids"}.get
        self.assertEqual(history.describe_user_change(self.USER, after, names, password_reset=True), [
            "Password reset", "Role: Guest → Kids", "Can’t sign in", {"text": "Until", "time": "2026-12-01T10:00:00+00:00"}])
        self.assertEqual(history.describe_user_change(self.USER, dict(self.USER), names), [])

    def test_person_changes(self):
        names = {"guest": "Guest"}.get
        kiosk = {**self.USER, "belongs_to": "shared:k1", "belongs_name": "Home"}
        other = {**self.USER, "belongs_to": "person:p1", "belongs_name": "Ana"}
        self.assertEqual(history.describe_user_change(self.USER, kiosk, names), ["Person: their own → Home (shared)"])
        self.assertEqual(history.describe_user_change(kiosk, other, names), ["Person: Home (shared) → Ana"])
        self.assertEqual(history.describe_user_change(other, {**other, "belongs_to": None}, names), ["Person: Ana → their own"])

    def test_role_changes(self):
        settings = {"pages": None, "assist": True, "default_duration": None, "local_only": False, "limits": {}}
        before = {"name": "Guest", "grants": {"areas": {}}, "settings": settings}
        after = {"name": "Guests", "grants": {"areas": {"living_room": "read"}},
                 "settings": {**settings, "assist": False, "default_duration": 72, "limits": {"light_max": 60}}}
        self.assertEqual(history.describe_role_change(before, after), [
            "Renamed from Guest", "Rooms, devices or entities", "Assist off", "Default access: 3 days",
            "Limits: lights up to 60%"])


if __name__ == "__main__":
    unittest.main()

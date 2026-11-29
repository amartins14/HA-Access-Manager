"""Policy translation rules; no HA install needed."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "roles", Path(__file__).resolve().parents[1] / "custom_components/access_manager/roles.py")
roles = importlib.util.module_from_spec(spec)
spec.loader.exec_module(roles)


class PolicyTests(unittest.TestCase):
    def test_round_trip_drops_hidden(self):
        policy = roles.build_policy({"living_room": "control", "bedroom": "none", "office": "read"}, {"sun.sun": "read"})
        self.assertEqual(policy, {"entities": {
            "area_ids": {"office": {"read": True}, "living_room": True}, "entity_ids": {"sun.sun": {"read": True}}}})
        self.assertEqual(roles.parse_policy(policy), ({"office": "read", "living_room": "control"}, {"sun.sun": "read"}, True))

    def test_empty_role_grants_nothing(self):
        self.assertEqual(roles.build_policy({}, {}), {"entities": {}})

    def test_existing_manual_group_is_editable(self):
        policy = {"entities": {"area_ids": {"living_room": True, "office": True, "bathroom": True}}}
        self.assertEqual(roles.parse_policy(policy)[2], True)

    def test_unmanaged_rules_are_protected(self):
        for policy in ({"entities": True}, {"entities": {"domains": {"light": True}}},
                       {"entities": {"all": True}}, {"entities": {}, "other": {}}):
            self.assertFalse(roles.parse_policy(policy)[2], policy)

    def test_ids_never_collide_with_system_groups(self):
        self.assertEqual(roles.new_role_id("Guest access", {"guest-access"}), "guest-access-2")
        self.assertEqual(roles.new_role_id("System admin", set()), "role-system-admin")
        self.assertEqual(roles.new_role_id("!!!", set()), "role")

    def test_validation(self):
        self.assertEqual(roles.validate_grants({"a": "read", "b": "none"}, {"a", "b"}, "areas"), {"a": "read"})
        with self.assertRaises(ValueError):
            roles.validate_grants({"x": "read"}, {"a"}, "areas")
        with self.assertRaises(ValueError):
            roles.validate_grants({"a": "admin"}, {"a"}, "areas")
        with self.assertRaises(ValueError):
            roles.clean_name("   ")
        self.assertEqual(roles.clean_name("  Guest   room "), "Guest room")


if __name__ == "__main__":
    unittest.main()


class ResolveTests(unittest.TestCase):
    """Rooms set the default; a device or entity setting overrides its room."""
    INDEX = [
        ("light.living_room", "dev_lamp", "living_room"),
        ("binary_sensor.door", "dev_door", "living_room"),
        ("sensor.door_battery", "dev_door", "living_room"),
        ("light.bedroom", "dev_bedroom", "bedroom"),
        ("sun.sun", None, None),
        ("sensor.own_area", "dev_bedroom", "living_room"),  # Entity placed in Living room, its device in Bedroom.
    ]

    def test_room_default(self):
        self.assertEqual(roles.resolve(self.INDEX, {"living_room": "control"}, {}, {}), {
            "binary_sensor.door": "control", "light.living_room": "control",
            "sensor.own_area": "control", "sensor.door_battery": "control"})

    def test_device_hidden_inside_controlled_room(self):
        levels = roles.resolve(self.INDEX, {"living_room": "control"}, {"dev_door": "none"}, {})
        self.assertEqual(levels, {"light.living_room": "control", "sensor.own_area": "control"})

    def test_entity_beats_device_beats_room(self):
        levels = roles.resolve(self.INDEX, {"living_room": "read"}, {"dev_door": "none", "dev_bedroom": "control"},
                               {"sensor.door_battery": "read", "light.living_room": "none", "sun.sun": "read"})
        # sensor.own_area sits in Living room (See) but its device is set to Control: the device wins.
        self.assertEqual(levels, {"light.bedroom": "control", "sensor.own_area": "control",
                                  "sensor.door_battery": "read", "sun.sun": "read"})

    def test_device_shown_in_hidden_room(self):
        self.assertEqual(roles.resolve(self.INDEX, {}, {"dev_lamp": "read"}, {}), {"light.living_room": "read"})

    def test_entity_setting_kept_while_entity_not_listed(self):
        self.assertEqual(roles.resolve([], {}, {}, {"light.later": "control", "light.gone": "none"}),
                         {"light.later": "control"})

    def test_explicit_policy_never_grants_rooms(self):
        policy = roles.entity_policy({"light.living_room": "control", "sun.sun": "read"})
        self.assertEqual(policy, {"entities": {"entity_ids": {"light.living_room": True, "sun.sun": {"read": True}}}})
        self.assertEqual(roles.entity_policy({}), {"entities": {}})
        self.assertTrue(roles.parse_policy(policy)[2], "explicit policies stay editable")

    def test_overrides_keep_hidden(self):
        self.assertEqual(roles.validate_overrides({"d1": "none", "d2": "read"}, {"d1", "d2"}, "devices"),
                         {"d1": "none", "d2": "read"})
        with self.assertRaises(ValueError):
            roles.validate_overrides({"d9": "read"}, {"d1"}, "devices")
        with self.assertRaises(ValueError):
            roles.validate_overrides({"d1": "all"}, {"d1"}, "devices")

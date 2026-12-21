"""settings.for_user for users in no group; HA modules are stubbed, no HA install needed."""
import importlib.util
from pathlib import Path
import sys
import types
import unittest
from types import SimpleNamespace

BASE = Path(__file__).resolve().parents[1] / "custom_components/access_manager"


def load():
    for name in ("homeassistant", "homeassistant.helpers", "homeassistant.helpers.storage"):
        sys.modules.setdefault(name, types.ModuleType(name))
    sys.modules["homeassistant.helpers.storage"].Store = type("Store", (), {})
    package = types.ModuleType("am_pkg")
    package.__path__ = [str(BASE)]
    sys.modules["am_pkg"] = package
    gate = types.ModuleType("am_pkg.core_gate")  # actions.py imports it; it needs a real HA.
    gate.OTHER, gate.SAFE_ACTIONS, gate.SCRIPT_SERVICES, gate.action_kind = "other", set(), set(), None
    sys.modules["am_pkg.core_gate"] = gate
    spec = importlib.util.spec_from_file_location("am_pkg.settings", BASE / "settings.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["am_pkg.settings"] = module
    spec.loader.exec_module(module)
    return module


settings = load()


def user(groups, admin=False, system=False):
    return SimpleNamespace(is_admin=admin, system_generated=system, groups=[
        SimpleNamespace(id=g, system_generated=g.startswith("system-")) for g in groups])


class NoGroupTests(unittest.TestCase):
    def setUp(self):
        self.s = settings.RoleSettings.__new__(settings.RoleSettings)
        self.s._roles = {"none": {"pages": None, "assist": True}}  # a stored role named "none" must not leak in

    def test_no_group_gets_new_role_defaults(self):
        member = user([])
        self.assertEqual(self.s.for_user(member), self.s.get("unsaved-role"))
        self.assertFalse(self.s.allows_page(member, "home"))
        self.assertTrue(self.s.allows(member, "search"))
        for flag in ("assist", "notifications", "edit_dashboard"):
            self.assertFalse(self.s.allows(member, flag), flag)
        self.assertTrue(self.s.allows_profile(member, "sign_out"))
        self.assertFalse(self.s.allows_profile(member, "password"))
        self.assertFalse(self.s.allows_integration(member, "x"))
        self.assertFalse(self.s.allows_action(member, "notify.notify"))
        self.assertFalse(self.s.allows_dashboard(member, None))
        self.assertEqual(self.s.popup_access(member), self.s.popup_access(user(["unsaved-role"])))

    def test_others_stay_unrestricted(self):
        for other in (user([], admin=True), user(["system-admin"], admin=True), user(["system-users"]),
                      user(["a", "b"]), user([], system=True), None):
            self.assertIsNone(self.s.for_user(other))
            self.assertTrue(self.s.allows_page(other, "home"))
            self.assertTrue(self.s.allows_action(other, "notify.notify"))


if __name__ == "__main__":
    unittest.main()

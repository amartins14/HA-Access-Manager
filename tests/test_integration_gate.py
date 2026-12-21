"""Show only's read check and the refusal it drives; HA imports are stubbed, no HA install needed."""
import importlib
from pathlib import Path
import sys
import types
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]


def load():
    """Import integration_gate as part of a stub package, with HA and aiohttp faked."""
    stubs = {name: mock.MagicMock() for name in (
        "aiohttp", "homeassistant", "homeassistant.components", "homeassistant.components.websocket_api",
        "homeassistant.components.websocket_api.connection", "homeassistant.const", "homeassistant.core")}
    stubs["homeassistant.core"].callback = lambda fn: fn
    package = types.ModuleType("am_stub")
    package.__path__ = [str(ROOT / "custom_components" / "access_manager")]
    with mock.patch.dict(sys.modules, {**stubs, "am_stub": package}):
        return importlib.import_module("am_stub.integration_gate")


gate = load()


class ShowOnlyTests(unittest.TestCase):
    """A member whose role has `d` on Show only."""

    def setUp(self):
        settings = mock.MagicMock()
        settings.for_user.return_value = {"integrations": [], "integrations_read": ["d"]}
        self.gate = gate.IntegrationGate(mock.MagicMock(), settings)
        self.gate.owner = lambda command, handler: command.split("/", 1)[0]

    def refused(self, command, admin=False):
        user = types.SimpleNamespace(is_admin=admin)
        return self.gate.refuses_command(user, command, {command: (object(), None)})

    def test_reads_pass(self):
        for action in ("subscribe", "get", "list", "info", "status", "get_config", "get_layout",
                       "get_settings", "GET", "Get_Layout"):
            self.assertFalse(self.refused(f"d/{action}"), action)

    def test_plain_subscribe_is_a_read(self):
        self.assertTrue(gate.reads_only("d/subscribe"))

    def test_get_config_is_a_read(self):
        self.assertTrue(gate.reads_only("d/get_config"))

    def test_config_update_is_not_a_read(self):
        self.assertFalse(gate.reads_only("d/config_update"))

    def test_load_x_is_not_a_read(self):
        self.assertFalse(gate.reads_only("d/load_x"))

    def test_load_and_config_are_not_read_verbs(self):
        for action in ("load", "config", "LOAD", "Config"):
            self.assertTrue(self.refused(f"d/{action}"), action)

    def test_writes_are_refused(self):
        for action in ("save", "set", "delete", "update", "reset", "send", "set_layout", "layout/save",
                       "default/set"):
            self.assertTrue(self.refused(f"d/{action}"), action)

    def test_custom_names_with_a_read_prefix_are_refused(self):
        for action in ("get_reset", "list_send", "read_trigger", "get_and_clear", "get_layout_save",
                       "get_layout/save", "get/reset", "subscribe_reset", "status_set", "get_", "getter",
                       "list_then_reset", "get_and_set", "Get_Reset", "get-reset"):
            self.assertTrue(self.refused(f"d/{action}"), action)

    def test_names_without_an_action_are_refused(self):
        for command in ("d", "d/", "d_get"):
            self.assertFalse(gate.reads_only(command), command)

    def test_admins_are_not_refused(self):
        self.assertFalse(self.refused("d/get_reset", admin=True))


if __name__ == "__main__":
    unittest.main()

"""Wrap HA websocket commands and REST routes, and put the originals back on unload.

HA has no hook for per-user filtering of these responses, so the manager replaces entries in
the websocket command table (`hass.data["websocket_api"]`) and the handler of existing
aiohttp routes. Each wrapper receives the original and decides per request; anything not
found is logged and left untouched rather than guessed at.
"""
import logging

_LOGGER = logging.getLogger(__name__)
WS_DOMAIN = "websocket_api"  # hass.data key holding {command: (handler, schema)}


class CommandPatcher:
    def __init__(self, hass):
        self.hass = hass
        self._commands = {}
        self._routes = []
        self.missing = []  # Commands/routes expected but not found: shown with the version check.

    def commands(self):
        handlers = self.hass.data.get(WS_DOMAIN)
        return handlers if isinstance(handlers, dict) else {}

    def wrap(self, command, make_wrapper):
        """make_wrapper(original_handler) -> replacement handler(hass, connection, msg)."""
        handlers = self.commands()
        original = handlers.get(command)
        if not (isinstance(original, tuple) and len(original) == 2 and callable(original[0])):
            _LOGGER.warning("Access Manager: websocket command %s not found; left unfiltered", command)
            self.missing.append(command)
            return False
        if command in self._commands:
            return True
        self._commands[command] = original
        handlers[command] = (make_wrapper(original[0]), original[1])
        return True

    def wrap_prefix(self, prefix, make_wrapper):
        return [command for command in list(self.commands()) if command.startswith(prefix)
                and self.wrap(command, make_wrapper)]

    def wrap_route(self, path_prefix, make_wrapper):
        """Wrap existing REST routes whose path starts with path_prefix."""
        app = getattr(getattr(self.hass, "http", None), "app", None)
        if app is None:
            return 0
        count = 0
        for resource in app.router.resources():
            if not (resource.canonical or "").startswith(path_prefix):
                continue
            for route in resource:
                original = getattr(route, "_handler", None)
                if original is None:
                    continue
                route._handler = make_wrapper(original)
                self._routes.append((route, original))
                count += 1
        if not count:
            _LOGGER.warning("Access Manager: REST route %s not found; left unfiltered", path_prefix)
            self.missing.append(path_prefix)
        return count

    def restore(self):
        handlers = self.commands()
        handlers.update(self._commands)
        self._commands.clear()
        for route, original in self._routes:
            route._handler = original
        self._routes.clear()

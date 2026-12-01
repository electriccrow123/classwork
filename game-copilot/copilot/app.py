"""Wires every subsystem together and routes UI commands."""
from __future__ import annotations

import asyncio
import logging
from pathlib import Path

from .actions.console import ConsoleController
from .actions.executor import ActionExecutor
from .actions.input import InputController
from .brain.agent import CompanionAgent
from .brain.backends import make_backend
from .events import EventBus
from .games.adapters import make_adapter
from .games.profile import MODES, list_profiles, load_profile
from .perception.audio import MicListener
from .perception.camera import CameraWatcher
from .perception.screen import ScreenWatcher, find_window_box as find_box
from .quests.manager import QuestManager
from .ui.server import UIServer

log = logging.getLogger(__name__)


class CopilotApp:
    def __init__(self, cfg: dict, data_dir: Path | None = None, screen_backend=None, input_backend=None,
                 brain_backend=None):
        self.cfg = cfg
        self.bus = EventBus()
        self.data_dir = Path(data_dir or ".")
        self.profile = load_profile(cfg["game"].get("profile", "generic"))

        scfg = dict(cfg["screen"])
        if self.profile.window_title and not scfg.get("window_title"):
            scfg["window_title"] = self.profile.window_title
        self.screen = ScreenWatcher(self.bus, scfg, screen_backend)
        self.mic = MicListener(self.bus, cfg["audio"])
        self.camera = CameraWatcher(self.bus, cfg["camera"])

        self.input = InputController(cfg["control"], input_backend, self.bus)
        self.input.window_title = self.profile.window_title
        self.console = ConsoleController(self.input, self.profile.console, cfg["control"].get("console_enabled", False))
        self.adapter = make_adapter(self.bus, cfg["game"].get("adapter") or self.profile.adapter)
        self.executor = ActionExecutor(self.bus, self.input, self.console, self.adapter)
        self.quests = QuestManager(self.data_dir / cfg["quests"]["save_file"])

        self.backend = brain_backend or make_backend(cfg["brain"])
        self.agent = CompanionAgent(self.bus, cfg["brain"], cfg["companion"], self.backend, self.profile,
                                    self.quests, self.executor, self.screen, self.camera, self.adapter)

        ui = cfg["ui"]
        self.ui = UIServer(self, ui.get("host", "127.0.0.1"), int(ui.get("port", 8765)))
        self._tasks: list[asyncio.Task] = []
        self._loop: asyncio.AbstractEventLoop | None = None
        self._wire_events()

    # ------------------------------------------------------------ lifecycle
    async def start(self) -> None:
        self._loop = asyncio.get_running_loop()
        await self.ui.start()
        await self.screen.start()
        await self.mic.start()
        await self.camera.start()
        if self.adapter:
            await self.adapter.start()
        await self.agent.start()
        self.input.start_panic_listener(self._panic_from_thread)
        self._tasks.append(asyncio.create_task(self.ui.preview_loop(float(self.cfg["ui"].get("preview_fps", 2)))))
        self._tasks.append(asyncio.create_task(self._track_window()))
        self.bus.publish("log", f"Ready. Game profile: {self.profile.name}. Brain: {self.backend.name}.")

    async def stop(self) -> None:
        self.executor.cancel()
        for t in self._tasks:
            t.cancel()
        await self.agent.stop()
        await self.screen.stop()
        await self.mic.stop()
        await self.camera.stop()
        if self.adapter:
            await self.adapter.stop()
        await self.backend.close()
        await self.ui.stop()

    async def _track_window(self) -> None:
        """Keep the game's screen rectangle fresh so click x/y map onto the game."""
        while True:
            if self.profile.window_title:
                self.input.game_box = find_box(self.profile.window_title)
            await asyncio.sleep(2)

    # ---------------------------------------------------------------- status
    def status(self) -> dict:
        return {
            "companion": self.cfg["companion"].get("name", "Claude"),
            "profile": self.profile.name,
            "profiles": list_profiles(),
            "profile_id": self.cfg["game"].get("profile", "generic"),
            "mode": self.agent.mode,
            "modes": {m: MODES[m] for m in self.profile.modes if m in MODES},
            "mic": self.mic.enabled,
            "camera": self.camera.enabled,
            "screen": self.screen.enabled,
            "control": self.input.enabled,
            "console": self.console.enabled,
            "console_available": self.console.available or bool(self.adapter and self.adapter.supports_console),
            "paused": self.agent.paused,
            "input_backend": self.input.backend.name,
            "brain": ":".join(x for x in (self.backend.name, getattr(self.backend, "model", "")) if x),
            "bridge": None if not self.adapter else ("connected" if self.adapter.connected else "waiting"),
            "stats": self.agent.stats,
        }

    # ---------------------------------------------------------------- events
    def _wire_events(self) -> None:
        b = self.bus
        ui = self.ui

        def send(payload, remember=False):
            asyncio.ensure_future(ui.broadcast(payload, remember))

        b.subscribe("companion.say", lambda t, d: send({"type": "say", "text": d["text"]}, True))
        b.subscribe("companion.thought", lambda t, d: send({"type": "thought", "text": d}))
        b.subscribe("companion.thinking", lambda t, d: send({"type": "thinking", "on": d}))
        b.subscribe("companion.plan", lambda t, d: send({"type": "plan", "actions": d}))
        b.subscribe("user.speech", lambda t, d: send({"type": "user", "text": d["text"], "via": "voice"}, True))
        b.subscribe("action.done", lambda t, d: send({"type": "action", "text": d["action"], "ok": True}))
        b.subscribe("action.blocked", lambda t, d: send(
            {"type": "action", "text": f"{d['action']} - {d['reason']}", "ok": False}))
        b.subscribe("log", lambda t, d: send({"type": "log", "text": d}, True))
        b.subscribe("quest.update", lambda t, d: (
            send({"type": "quests", "items": self.quests.to_json()}),
            send({"type": "log", "text": f"Quest {d['event']}: {d['quest']}"}, True)))
        b.subscribe("status.changed", lambda t, d: send({"type": "status", **self.status()}))

    def _panic_from_thread(self) -> None:
        if self._loop:
            self._loop.call_soon_threadsafe(self.panic)

    def panic(self) -> None:
        self.executor.cancel()
        self.input.panic()
        self.console.enabled = False
        self.bus.publish("log", "PANIC: all keys released, control and console turned off.")
        self.bus.publish("status.changed", None)

    # ------------------------------------------------------------ UI routing
    async def handle_ui(self, msg: dict) -> None:
        t = msg.get("type")
        if t == "chat":
            text = str(msg.get("text", "")).strip()[:1000]
            if text:
                await self.ui.broadcast({"type": "user", "text": text, "via": "chat"}, True)
                self.bus.publish("user.chat", {"text": text})
        elif t == "toggle":
            self.set_toggle(str(msg.get("what")), bool(msg.get("on")))
        elif t == "mode":
            if msg.get("mode") in self.profile.modes:
                self.agent.mode = msg["mode"]
                self.bus.publish("log", f"Mode: {self.agent.mode}")
        elif t == "profile":
            self.set_profile(str(msg.get("name", "generic")))
        elif t == "panic":
            self.panic()
        elif t == "quest_request":
            self.agent.add_trigger("user", "Player asked: please invent a fun custom quest for us right now "
                                           "that fits what is on screen. Use a 'new' quest update.")
        elif t == "quest_abandon":
            self.quests.apply({"abandon": True})
            await self.ui.broadcast({"type": "quests", "items": self.quests.to_json()})
        self.bus.publish("status.changed", None)

    def set_toggle(self, what: str, on: bool) -> None:
        if what == "mic":
            self.mic.set_enabled(on)
        elif what == "camera":
            self.camera.set_enabled(on)
        elif what == "screen":
            self.screen.enabled = on
        elif what == "control":
            self.input.enabled = on
            if not on:
                self.executor.cancel()
        elif what == "console":
            self.console.enabled = on
        elif what == "pause":
            self.agent.paused = on
            if on:
                self.executor.cancel()
        self.bus.publish("log", f"{what} {'on' if on else 'off'}")

    def set_profile(self, name: str) -> None:
        if name not in list_profiles():
            return
        self.executor.cancel()
        self.profile = load_profile(name)
        self.cfg["game"]["profile"] = name
        self.input.window_title = self.profile.window_title
        self.screen.cfg["window_title"] = self.profile.window_title or self.cfg["screen"].get("window_title")
        if hasattr(self.screen.backend, "window_title"):
            self.screen.backend.window_title = self.screen.cfg["window_title"]
        self.console.__init__(self.input, self.profile.console, self.console.enabled)
        self.agent.profile = self.profile
        if self.agent.mode not in self.profile.modes:
            self.agent.mode = self.profile.modes[0]
        self.bus.publish("log", f"Switched game profile to {self.profile.name}")

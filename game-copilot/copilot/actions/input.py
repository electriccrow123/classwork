"""Keyboard/mouse output with safety rails.

Backends:
* ``pydirectinput`` - Windows SendInput with hardware scan codes. Most DirectX
  games ignore normal virtual-key events but accept these. Preferred on Windows.
* ``pynput``        - cross-platform fallback (Linux/macOS, older or windowed games).
* ``dryrun``        - logs what *would* be pressed. Great for testing a profile.

Safety:
* control is OFF until you flip it on in the UI
* the panic key (default F12) instantly releases everything and turns control off
* with ``require_game_focus`` input is only sent while the game window is focused
* actions are rate limited and every held key is released on cancel
"""
from __future__ import annotations

import asyncio
import logging
import platform
import time

from .schema import Action

log = logging.getLogger(__name__)


class InputBackend:
    name = "base"

    def key_down(self, key: str) -> None: ...
    def key_up(self, key: str) -> None: ...
    def mouse_rel(self, dx: int, dy: int) -> None: ...
    def mouse_down(self, button: str) -> None: ...
    def mouse_up(self, button: str) -> None: ...
    def move_to(self, x: int, y: int) -> None: ...
    def type_text(self, text: str) -> None:
        for ch in text:
            k = "space" if ch == " " else ch.lower()
            self.key_down(k)
            self.key_up(k)


class DryRunBackend(InputBackend):
    name = "dryrun"

    def __init__(self):
        self.log: list[tuple] = []

    def key_down(self, key): self.log.append(("down", key))
    def key_up(self, key): self.log.append(("up", key))
    def mouse_rel(self, dx, dy): self.log.append(("mouse", dx, dy))
    def mouse_down(self, b): self.log.append(("mdown", b))
    def mouse_up(self, b): self.log.append(("mup", b))
    def move_to(self, x, y): self.log.append(("moveto", x, y))
    def type_text(self, text): self.log.append(("type", text))


_MOUSE_KEYS = {"mouse1": "left", "lmb": "left", "mouse2": "right", "rmb": "right",
               "mouse3": "middle", "mmb": "middle"}


class PyDirectInputBackend(InputBackend):
    name = "pydirectinput"

    def __init__(self):
        import pydirectinput as pdi

        pdi.PAUSE = 0
        pdi.FAILSAFE = False
        self.p = pdi

    def key_down(self, key):
        if key in _MOUSE_KEYS:
            return self.mouse_down(_MOUSE_KEYS[key])
        self.p.keyDown(key)

    def key_up(self, key):
        if key in _MOUSE_KEYS:
            return self.mouse_up(_MOUSE_KEYS[key])
        self.p.keyUp(key)

    def mouse_rel(self, dx, dy): self.p.moveRel(dx, dy, relative=True)
    def mouse_down(self, b): self.p.mouseDown(button=b)
    def mouse_up(self, b): self.p.mouseUp(button=b)
    def move_to(self, x, y): self.p.moveTo(x, y)
    def type_text(self, text): self.p.write(text, interval=0.02)


class PynputBackend(InputBackend):
    name = "pynput"

    def __init__(self):
        from pynput import keyboard, mouse

        self.kb = keyboard.Controller()
        self.ms = mouse.Controller()
        self.Key = keyboard.Key
        self.Button = mouse.Button

    def _k(self, key):
        special = {"esc": "esc", "enter": "enter", "space": "space", "tab": "tab",
                   "shift": "shift", "ctrl": "ctrl", "alt": "alt", "backspace": "backspace",
                   "up": "up", "down": "down", "left": "left", "right": "right",
                   "delete": "delete", "home": "home", "end": "end", "pageup": "page_up",
                   "pagedown": "page_down", "insert": "insert", "capslock": "caps_lock"}
        if key in special:
            return getattr(self.Key, special[key])
        if key.startswith("f") and key[1:].isdigit():
            return getattr(self.Key, key)
        return key

    def key_down(self, key):
        if key in _MOUSE_KEYS:
            return self.mouse_down(_MOUSE_KEYS[key])
        self.kb.press(self._k(key))

    def key_up(self, key):
        if key in _MOUSE_KEYS:
            return self.mouse_up(_MOUSE_KEYS[key])
        self.kb.release(self._k(key))

    def mouse_rel(self, dx, dy): self.ms.move(dx, dy)
    def mouse_down(self, b): self.ms.press(getattr(self.Button, b))
    def mouse_up(self, b): self.ms.release(getattr(self.Button, b))
    def move_to(self, x, y): self.ms.position = (x, y)
    def type_text(self, text): self.kb.type(text)


def make_backend(name: str = "auto") -> InputBackend:
    order = {"auto": (["pydirectinput", "pynput"] if platform.system() == "Windows" else ["pynput"]),
             "pydirectinput": ["pydirectinput"], "pynput": ["pynput"], "dryrun": []}.get(name, ["pynput"])
    for n in order:
        try:
            return PyDirectInputBackend() if n == "pydirectinput" else PynputBackend()
        except Exception as e:
            log.info("input backend %s unavailable: %s", n, e)
    return DryRunBackend()


def active_window_title() -> str | None:
    try:
        import pygetwindow as gw

        w = gw.getActiveWindow()
        return w.title if w else None
    except Exception:
        return None


class InputController:
    def __init__(self, cfg: dict, backend: InputBackend | None = None, bus=None):
        self.cfg = cfg
        self.bus = bus
        self.backend = backend or make_backend(cfg.get("backend", "auto"))
        self.enabled = bool(cfg.get("enabled", False))
        self.window_title: str | None = None  # set from the game profile
        self.game_box: dict | None = None     # screen rectangle of the game, for click x/y
        self.held: set[str] = set()
        self._min_gap = 1.0 / max(1, int(cfg.get("max_actions_per_second", 12)))
        self._last = 0.0
        self._panic_listener = None

    # --------------------------------------------------------------- safety
    def start_panic_listener(self, on_panic) -> None:
        key_name = str(self.cfg.get("panic_key", "f12")).lower()
        try:
            from pynput import keyboard
        except Exception:
            log.info("pynput missing: panic hotkey disabled (use the UI Stop button)")
            return
        target = getattr(keyboard.Key, key_name, None) or keyboard.KeyCode.from_char(key_name)

        def on_press(key):
            if key == target:
                self.panic()
                on_panic()

        self._panic_listener = keyboard.Listener(on_press=on_press)
        self._panic_listener.daemon = True
        self._panic_listener.start()

    def panic(self) -> None:
        self.enabled = False
        self.release_all()

    def release_all(self) -> None:
        for k in list(self.held):
            try:
                self.backend.key_up(k)
            except Exception:
                pass
        self.held.clear()

    def allowed(self) -> tuple[bool, str]:
        if not self.enabled:
            return False, "control is off"
        return self.focused()

    def focused(self) -> tuple[bool, str]:
        if self.cfg.get("require_game_focus", True) and self.window_title:
            title = active_window_title()
            if title is not None and self.window_title.lower() not in title.lower():
                return False, f"game not focused (active: {title!r})"
        return True, ""

    async def _pace(self) -> None:
        gap = self._min_gap - (time.monotonic() - self._last)
        if gap > 0:
            await asyncio.sleep(gap)
        self._last = time.monotonic()

    # ------------------------------------------------------------ execution
    async def tap(self, key: str, hold: float = 0.06) -> None:
        await self._pace()
        self.backend.key_down(key)
        self.held.add(key)
        try:
            await asyncio.sleep(hold)
        finally:
            self.backend.key_up(key)
            self.held.discard(key)

    async def run(self, a: Action) -> None:
        """Execute one low-level action (not console/adapter, those are routed elsewhere)."""
        if a.type == "press":
            await self.tap(a.key)
        elif a.type == "hold":
            await self.tap(a.key, a.seconds)
        elif a.type == "combo":
            await self._pace()
            try:
                for k in a.keys:
                    self.backend.key_down(k)
                    self.held.add(k)
                await asyncio.sleep(0.06)
            finally:
                for k in reversed(a.keys):
                    self.backend.key_up(k)
                    self.held.discard(k)
        elif a.type == "mouse":
            await self._pace()
            # split big moves into steps so games that read raw deltas see smooth motion
            steps = max(1, int(max(abs(a.dx), abs(a.dy)) / 80))
            for i in range(steps):
                self.backend.mouse_rel(a.dx // steps + (a.dx % steps if i == 0 else 0),
                                       a.dy // steps + (a.dy % steps if i == 0 else 0))
                await asyncio.sleep(0.01)
        elif a.type == "click":
            await self._pace()
            if a.x is not None and a.y is not None and self.game_box:
                b = self.game_box
                self.backend.move_to(int(b["left"] + a.x * b["width"]), int(b["top"] + a.y * b["height"]))
                await asyncio.sleep(0.03)
            self.backend.mouse_down(a.button)
            await asyncio.sleep(0.05)
            self.backend.mouse_up(a.button)
        elif a.type == "type":
            await self._pace()
            await asyncio.to_thread(self.backend.type_text, a.text)
        elif a.type == "wait":
            await asyncio.sleep(a.seconds)

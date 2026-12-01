"""The action language the brain speaks.

The model never touches the keyboard directly. It returns a list of small JSON
actions, which are validated, clamped and resolved against the game profile's
key bindings before anything is pressed:

    {"type": "press",  "key": "jump"}                  tap a key (binding name or raw key)
    {"type": "hold",   "key": "forward", "seconds": 1.5}
    {"type": "combo",  "keys": ["ctrl", "s"]}
    {"type": "mouse",  "dx": 200, "dy": 0}             relative look / aim
    {"type": "click",  "button": "left", "x": 0.5, "y": 0.4}   x/y optional, 0..1 of game area
    {"type": "type",   "text": "hello"}
    {"type": "wait",   "seconds": 0.5}
    {"type": "console","command": "player.additem f 100"}
    {"type": "adapter","command": "follow_player", "args": {}}   game-bridge API (mods)
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

MAX_HOLD = 5.0
MAX_WAIT = 5.0
MAX_TEXT = 200
MAX_MOUSE = 2000
MAX_ACTIONS = 24

KNOWN_KEYS = set(
    "abcdefghijklmnopqrstuvwxyz0123456789"
) | {
    "space", "enter", "esc", "escape", "tab", "shift", "ctrl", "alt", "backspace",
    "up", "down", "left", "right", "home", "end", "pageup", "pagedown", "insert",
    "delete", "capslock", "`", "~", "-", "=", "[", "]", ";", "'", ",", ".", "/", "\\",
    *(f"f{i}" for i in range(1, 13)),
}


class ActionError(ValueError):
    pass


@dataclass
class Action:
    type: str
    key: str | None = None
    keys: list[str] = field(default_factory=list)
    seconds: float = 0.0
    dx: int = 0
    dy: int = 0
    x: float | None = None
    y: float | None = None
    button: str = "left"
    text: str = ""
    command: str = ""
    args: dict[str, Any] = field(default_factory=dict)

    def describe(self) -> str:
        t = self.type
        if t == "press":
            return f"press {self.key}"
        if t == "hold":
            return f"hold {self.key} {self.seconds:.1f}s"
        if t == "combo":
            return "combo " + "+".join(self.keys)
        if t == "mouse":
            return f"look dx={self.dx} dy={self.dy}"
        if t == "click":
            where = f" at ({self.x:.2f},{self.y:.2f})" if self.x is not None else ""
            return f"click {self.button}{where}"
        if t == "type":
            return f"type {self.text!r}"
        if t == "wait":
            return f"wait {self.seconds:.1f}s"
        if t == "console":
            return f"console: {self.command}"
        if t == "adapter":
            return f"game api: {self.command} {self.args or ''}"
        return t


def resolve_key(name: str, bindings: dict[str, str]) -> str:
    """Map a semantic binding ("jump") or a raw key ("space") to a raw key name."""
    k = str(name).strip().lower()
    k = bindings.get(k, k)
    k = {"escape": "esc", "return": "enter", "control": "ctrl", "spacebar": "space"}.get(k, k)
    if k in ("mouse1", "mouse2", "mouse3", "lmb", "rmb", "mmb"):
        return k
    if k not in KNOWN_KEYS:
        raise ActionError(f"unknown key {name!r}")
    return k


def _clamp(v, lo, hi, default=0.0) -> float:
    try:
        return max(lo, min(hi, float(v)))
    except (TypeError, ValueError):
        return default


def parse_action(d: dict, bindings: dict[str, str] | None = None) -> Action:
    if not isinstance(d, dict):
        raise ActionError("action must be an object")
    bindings = {k.lower(): str(v).lower() for k, v in (bindings or {}).items()}
    t = str(d.get("type", "")).lower()
    if t in ("tap", "key"):
        t = "press"
    if t == "press":
        return Action("press", key=resolve_key(d.get("key", ""), bindings))
    if t == "hold":
        return Action("hold", key=resolve_key(d.get("key", ""), bindings),
                      seconds=_clamp(d.get("seconds", 1), 0.05, MAX_HOLD, 1.0))
    if t == "combo":
        keys = [resolve_key(k, bindings) for k in (d.get("keys") or [])][:4]
        if not keys:
            raise ActionError("combo needs keys")
        return Action("combo", keys=keys)
    if t in ("mouse", "look", "mouse_move"):
        return Action("mouse", dx=int(_clamp(d.get("dx", 0), -MAX_MOUSE, MAX_MOUSE)),
                      dy=int(_clamp(d.get("dy", 0), -MAX_MOUSE, MAX_MOUSE)))
    if t == "click":
        button = str(d.get("button", "left")).lower()
        if button not in ("left", "right", "middle"):
            raise ActionError("bad mouse button")
        x = d.get("x")
        y = d.get("y")
        return Action("click", button=button,
                      x=None if x is None else _clamp(x, 0, 1),
                      y=None if y is None else _clamp(y, 0, 1))
    if t == "type":
        text = str(d.get("text", ""))[:MAX_TEXT]
        if not text:
            raise ActionError("type needs text")
        return Action("type", text=text)
    if t == "wait":
        return Action("wait", seconds=_clamp(d.get("seconds", 0.5), 0, MAX_WAIT, 0.5))
    if t == "console":
        cmd = str(d.get("command", "")).strip()[:MAX_TEXT]
        if not cmd:
            raise ActionError("console needs command")
        return Action("console", command=cmd)
    if t == "adapter":
        cmd = str(d.get("command", "")).strip()
        if not cmd:
            raise ActionError("adapter needs command")
        args = d.get("args") if isinstance(d.get("args"), dict) else {}
        return Action("adapter", command=cmd, args=args)
    raise ActionError(f"unknown action type {t!r}")


def parse_actions(items, bindings=None) -> tuple[list[Action], list[str]]:
    """Parse a list leniently: keep valid actions, report the rest as errors."""
    actions, errors = [], []
    for item in (items or [])[:MAX_ACTIONS]:
        try:
            actions.append(parse_action(item, bindings))
        except ActionError as e:
            errors.append(str(e))
    return actions, errors

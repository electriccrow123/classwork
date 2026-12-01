"""Typing commands into a game's developer console.

Many single-player games (Skyrim/Fallout-style ` consoles, Source engine,
Minecraft chat commands, Terraria/Valheim with mods, ...) expose a console.
The profile tells us how to open it and which commands are allowed. Anything
in the block list (quitting, deleting saves, ...) is refused no matter what
the model asks for.
"""
from __future__ import annotations

import asyncio
import re

from .input import InputController

DEFAULT_BLOCK = [
    r"^\s*(qqq|quit|exit|kill_game)\b",
    r"\bdelete\b.*\bsave",
    r"\b(deletesave|resetall|wipe)\b",
    r"\bexec\b",             # running arbitrary script files
    r"[;&|]{2}",             # command chaining tricks
]


class ConsoleController:
    def __init__(self, inp: InputController, console_cfg: dict | None, enabled: bool = False):
        self.inp = inp
        self.cfg = console_cfg or {}
        self.enabled = enabled
        self.allow = [re.compile(p, re.I) for p in self.cfg.get("allow", [])]
        self.block = [re.compile(p, re.I) for p in DEFAULT_BLOCK + list(self.cfg.get("block", []))]

    @property
    def available(self) -> bool:
        return bool(self.cfg.get("open_key") or self.cfg.get("prefix"))

    def check(self, command: str, via_adapter: bool = False) -> tuple[bool, str]:
        if not self.enabled:
            return False, "console control is off"
        if not self.available and not via_adapter:
            return False, "this game profile has no console configured"
        if any(b.search(command) for b in self.block):
            return False, f"blocked command: {command}"
        if self.allow and not any(a.search(command) for a in self.allow):
            return False, f"not in this game's allow list: {command}"
        return True, ""

    async def run(self, command: str) -> None:
        open_key = self.cfg.get("open_key")
        submit = self.cfg.get("submit_key", "enter")
        prefix = self.cfg.get("prefix", "")
        delay = float(self.cfg.get("open_delay", 0.35))
        if open_key:
            await self.inp.tap(open_key)
            await asyncio.sleep(delay)
        await asyncio.to_thread(self.inp.backend.type_text, prefix + command)
        await asyncio.sleep(0.1)
        await self.inp.tap(submit)
        if open_key and self.cfg.get("close_after", True):
            await asyncio.sleep(delay)
            await self.inp.tap(self.cfg.get("close_key", open_key))

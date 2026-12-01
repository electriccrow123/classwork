"""Runs action plans from the brain, one plan at a time, interruptibly.

A new plan replaces the old one (the newest intention wins), the panic key
cancels everything, and every action is reported to the UI so you always
see what your co-player is doing.
"""
from __future__ import annotations

import asyncio
import logging

from ..events import EventBus
from .console import ConsoleController
from .input import InputController
from .schema import Action

log = logging.getLogger(__name__)


class ActionExecutor:
    def __init__(self, bus: EventBus, inp: InputController, console: ConsoleController, adapter=None):
        self.bus = bus
        self.inp = inp
        self.console = console
        self.adapter = adapter
        self._task: asyncio.Task | None = None

    @property
    def busy(self) -> bool:
        return self._task is not None and not self._task.done()

    def submit(self, actions: list[Action]) -> None:
        if not actions:
            return
        self.cancel()
        self._task = asyncio.create_task(self._run(actions))

    def cancel(self) -> None:
        if self.busy:
            self._task.cancel()
        self.inp.release_all()

    async def _run(self, actions: list[Action]) -> None:
        try:
            for a in actions:
                await self.run_one(a)
        except asyncio.CancelledError:
            pass
        finally:
            self.inp.release_all()

    async def run_one(self, a: Action) -> bool:
        if a.type == "adapter":
            if not self.adapter:
                return self._blocked(a, "no game adapter connected")
            try:
                result = await self.adapter.send(a.command, a.args)
                self.bus.publish("action.done", {"action": a.describe(), "result": result})
                return True
            except Exception as e:
                return self._blocked(a, f"adapter error: {e}")

        if a.type == "console":
            via_adapter = bool(self.adapter and getattr(self.adapter, "supports_console", False)
                               and self.adapter.connected)
            ok, why = self.console.check(a.command, via_adapter)
            if not ok:
                return self._blocked(a, why)
            if via_adapter:
                result = await self.adapter.send("console", {"command": a.command})
                self.bus.publish("action.done", {"action": a.describe(), "result": result})
                return True
            # the console toggle is its own permission; we still never type into the wrong window
            ok, why = self.inp.focused()
            if not ok:
                return self._blocked(a, why)
            await self.console.run(a.command)
            self.bus.publish("action.done", {"action": a.describe()})
            return True

        if a.type != "wait":
            ok, why = self.inp.allowed()
            if not ok:
                return self._blocked(a, why)
        await self.inp.run(a)
        self.bus.publish("action.done", {"action": a.describe()})
        return True

    def _blocked(self, a: Action, why: str) -> bool:
        self.bus.publish("action.blocked", {"action": a.describe(), "reason": why})
        return False

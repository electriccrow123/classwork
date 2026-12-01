"""Game adapters: a direct line into a game, when one exists.

Screen + keyboard works with *any* game, but some things need a real hook:
controlling an NPC that is not your character, reading exact health/position,
or running commands without stealing your keyboard. For that a game mod (or a
script running inside the game) speaks the small JSON-over-WebSocket
"Copilot Bridge" protocol in ``docs/BRIDGE_PROTOCOL.md``.
"""
from __future__ import annotations

import asyncio
import itertools
import json
import logging

import aiohttp

from ..events import EventBus

log = logging.getLogger(__name__)


class GameAdapter:
    supports_console = False

    async def start(self) -> None: ...
    async def stop(self) -> None: ...

    @property
    def connected(self) -> bool:
        return False

    def state_summary(self) -> str:
        return ""

    def commands_help(self) -> str:
        return ""

    async def send(self, command: str, args: dict | None = None):
        raise RuntimeError("no adapter")


class WebSocketBridge(GameAdapter):
    """Client for the Copilot Bridge protocol. Reconnects automatically."""

    def __init__(self, bus: EventBus, url: str, timeout: float = 5.0):
        self.bus = bus
        self.url = url
        self.timeout = timeout
        self.state: dict = {}
        self.commands: list[dict] = []
        self.supports_console = False
        self._ws: aiohttp.ClientWebSocketResponse | None = None
        self._session: aiohttp.ClientSession | None = None
        self._pending: dict[int, asyncio.Future] = {}
        self._ids = itertools.count(1)
        self._task: asyncio.Task | None = None

    @property
    def connected(self) -> bool:
        return self._ws is not None and not self._ws.closed

    async def start(self) -> None:
        self._session = aiohttp.ClientSession()
        self._task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
        if self._ws:
            await self._ws.close()
        if self._session:
            await self._session.close()

    async def _run(self) -> None:
        delay = 1.0
        while True:
            try:
                async with self._session.ws_connect(self.url, heartbeat=15) as ws:
                    self._ws = ws
                    delay = 1.0
                    self.bus.publish("log", f"Game bridge connected: {self.url}")
                    self.bus.publish("status.changed", None)
                    await ws.send_json({"type": "hello", "client": "game-copilot", "version": 1})
                    async for msg in ws:
                        if msg.type == aiohttp.WSMsgType.TEXT:
                            self._on_message(json.loads(msg.data))
                        elif msg.type in (aiohttp.WSMsgType.ERROR, aiohttp.WSMsgType.CLOSED):
                            break
            except asyncio.CancelledError:
                raise
            except Exception as e:
                log.debug("bridge connect failed: %s", e)
            if self._ws is not None:
                self.bus.publish("log", "Game bridge disconnected; retrying...")
                self.bus.publish("status.changed", None)
            self._ws = None
            for fut in self._pending.values():
                if not fut.done():
                    fut.set_exception(ConnectionError("bridge disconnected"))
            self._pending.clear()
            await asyncio.sleep(delay)
            delay = min(delay * 2, 15)

    def _on_message(self, m: dict) -> None:
        t = m.get("type")
        if t == "welcome":
            self.commands = m.get("commands", [])
            self.supports_console = bool(m.get("console", False))
            if m.get("game"):
                self.bus.publish("log", f"Bridge game: {m['game']}")
        elif t == "state":
            self.state = m.get("state", {})
        elif t == "event":
            # game-side happenings: damage taken, quest done, NPC said something...
            self.bus.publish("game.event", m.get("event", {}))
        elif t == "result":
            fut = self._pending.pop(m.get("id"), None)
            if fut and not fut.done():
                if m.get("ok", True):
                    fut.set_result(m.get("result"))
                else:
                    fut.set_exception(RuntimeError(m.get("error", "command failed")))

    async def send(self, command: str, args: dict | None = None):
        if not self.connected:
            raise ConnectionError("game bridge not connected")
        i = next(self._ids)
        fut = asyncio.get_running_loop().create_future()
        self._pending[i] = fut
        await self._ws.send_json({"type": "command", "id": i, "command": command, "args": args or {}})
        return await asyncio.wait_for(fut, self.timeout)

    def state_summary(self) -> str:
        if not self.state:
            return ""
        return "Live game state from bridge: " + json.dumps(self.state, separators=(",", ":"))[:1500]

    def commands_help(self) -> str:
        if not self.commands:
            return ""
        parts = []
        for c in self.commands[:30]:
            args = ", ".join(c.get("args", []))
            parts.append(f"{c['name']}({args}) - {c.get('description', '')}")
        return "Game bridge commands (use adapter actions): " + "; ".join(parts)


def make_adapter(bus: EventBus, cfg: dict | None) -> GameAdapter | None:
    if not cfg:
        return None
    kind = cfg.get("type", "websocket")
    if kind == "websocket":
        return WebSocketBridge(bus, cfg["url"], float(cfg.get("timeout", 5)))
    raise ValueError(f"unknown adapter type {kind}")

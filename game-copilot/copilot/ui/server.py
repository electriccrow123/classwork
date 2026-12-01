"""Local web server behind the companion window (127.0.0.1 only).

The UI is plain HTML/JS shown in a native window (pywebview) or your browser,
and talks to the app over one WebSocket.
"""
from __future__ import annotations

import asyncio
import base64
import json
import logging
from pathlib import Path

from aiohttp import WSMsgType, web

log = logging.getLogger(__name__)
STATIC = Path(__file__).parent / "static"


class UIServer:
    def __init__(self, app, host: str = "127.0.0.1", port: int = 8765):
        self.app = app  # CopilotApp
        self.host = host
        self.port = port
        self.clients: set[web.WebSocketResponse] = set()
        self.history: list[dict] = []
        self._runner: web.AppRunner | None = None

    async def start(self) -> None:
        wa = web.Application()
        wa.router.add_get("/", self._index)
        wa.router.add_get("/ws", self._ws)
        wa.router.add_static("/static", STATIC)
        self._runner = web.AppRunner(wa)
        await self._runner.setup()
        await web.TCPSite(self._runner, self.host, self.port).start()
        log.info("UI at http://%s:%s", self.host, self.port)

    async def stop(self) -> None:
        for ws in list(self.clients):
            await ws.close()
        if self._runner:
            await self._runner.cleanup()

    @property
    def url(self) -> str:
        return f"http://{self.host}:{self.port}/"

    async def _index(self, request):
        return web.FileResponse(STATIC / "index.html")

    async def _ws(self, request):
        ws = web.WebSocketResponse(heartbeat=20, max_msg_size=4 * 1024 * 1024)
        await ws.prepare(request)
        self.clients.add(ws)
        await ws.send_json({"type": "status", **self.app.status()})
        await ws.send_json({"type": "history", "items": self.history[-100:]})
        await ws.send_json({"type": "quests", "items": self.app.quests.to_json()})
        try:
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    try:
                        await self.app.handle_ui(json.loads(msg.data))
                    except Exception as e:
                        log.exception("ui message failed")
                        await ws.send_json({"type": "log", "text": f"UI error: {e}"})
        finally:
            self.clients.discard(ws)
        return ws

    async def broadcast(self, payload: dict, remember: bool = False) -> None:
        if remember:
            self.history.append(payload)
            self.history = self.history[-200:]
        dead = []
        for ws in self.clients:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def preview_loop(self, fps: float) -> None:
        while True:
            await asyncio.sleep(1.0 / max(0.2, fps))
            if not self.clients:
                continue
            jpg = self.app.screen.preview_jpeg() if self.app.screen else None
            if jpg:
                await self.broadcast({"type": "preview", "jpeg": base64.b64encode(jpg).decode()})
            cam = self.app.camera.jpeg(200) if self.app.camera and self.app.camera.enabled else None
            if cam:
                await self.broadcast({"type": "camera", "jpeg": base64.b64encode(cam).decode()})

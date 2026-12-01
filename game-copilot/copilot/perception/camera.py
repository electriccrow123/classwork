"""Optional webcam so the companion can see you (reactions, gestures, a thumbs up).

Off by default. Frames are only grabbed while the UI camera toggle is on, at a
slow interval, and are never written to disk.
"""
from __future__ import annotations

import asyncio
import logging

from PIL import Image

from ..events import EventBus
from .screen import to_jpeg

log = logging.getLogger(__name__)


class CameraWatcher:
    def __init__(self, bus: EventBus, cfg: dict):
        self.bus = bus
        self.cfg = cfg
        self.enabled = bool(cfg.get("enabled", False))
        self.latest: Image.Image | None = None
        self._cap = None
        self._task: asyncio.Task | None = None

    async def start(self) -> None:
        self._task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
        self._release()

    def set_enabled(self, on: bool) -> None:
        self.enabled = on
        if not on:
            self._release()
            self.latest = None

    def _release(self) -> None:
        if self._cap is not None:
            self._cap.release()
            self._cap = None

    def _grab(self) -> Image.Image | None:
        import cv2

        if self._cap is None:
            self._cap = cv2.VideoCapture(int(self.cfg.get("index", 0)))
        ok, frame = self._cap.read()
        if not ok:
            return None
        return Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))

    async def _run(self) -> None:
        while True:
            if self.enabled:
                try:
                    self.latest = await asyncio.to_thread(self._grab)
                except ImportError:
                    self.bus.publish("log", "Camera: opencv-python not installed; pip install opencv-python")
                    self.enabled = False
                    self.bus.publish("status.changed", None)
                except Exception as e:
                    log.warning("camera grab failed: %s", e)
            await asyncio.sleep(float(self.cfg.get("interval_seconds", 5)))

    def jpeg(self, max_side: int = 320) -> bytes | None:
        return to_jpeg(self.latest, max_side) if self.latest is not None else None

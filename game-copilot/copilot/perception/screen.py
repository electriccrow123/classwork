"""Continuous screen perception.

Instead of taking one-off screenshots when asked, the watcher runs all the
time at a few frames per second and turns the stream into *events*:

* every frame is cheaply compared against the last keyframe (64x36 grayscale)
* if enough of the picture changed, it becomes a new keyframe and a
  ``screen.change`` event fires (menus opening, new area, combat starting...)
* a rolling ``activity`` score tells the brain how hectic things are
* when the brain wants to look, it gets a *filmstrip*: the last few keyframes
  plus the live frame stitched into one image, so even a single-image vision
  model sees what happened over the last seconds, not just one instant.
"""
from __future__ import annotations

import asyncio
import io
import logging
import time
from collections import deque
from dataclasses import dataclass, field

import numpy as np
from PIL import Image, ImageDraw

from ..events import EventBus

log = logging.getLogger(__name__)

THUMB = (64, 36)
PIXEL_DELTA = 25  # grayscale difference that counts as "this pixel changed"


class CaptureBackend:
    def grab(self) -> Image.Image:  # pragma: no cover - interface
        raise NotImplementedError

    def close(self) -> None:
        pass


class MssCapture(CaptureBackend):
    """Fast cross-platform capture. Follows a window if ``window_title`` is set."""

    def __init__(self, monitor: int = 1, region=None, window_title: str | None = None):
        import mss  # imported lazily so tests run headless

        self._sct = mss.mss()
        self.monitor = monitor
        self.region = region
        self.window_title = window_title

    def _bbox(self) -> dict:
        if self.window_title:
            box = find_window_box(self.window_title)
            if box:
                return box
        if self.region:
            left, top, width, height = self.region
            return {"left": left, "top": top, "width": width, "height": height}
        return self._sct.monitors[self.monitor]

    def grab(self) -> Image.Image:
        shot = self._sct.grab(self._bbox())
        return Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")

    def close(self) -> None:
        self._sct.close()


def find_window_box(title: str) -> dict | None:
    """Return the screen rectangle of the first window whose title contains ``title``."""
    try:
        import pygetwindow as gw  # Windows/macOS only
    except Exception:
        return None
    for w in gw.getWindowsWithTitle(title):
        if w.width > 50 and w.height > 50 and not getattr(w, "isMinimized", False):
            return {"left": w.left, "top": w.top, "width": w.width, "height": w.height}
    return None


def thumbnail(img: Image.Image) -> np.ndarray:
    return np.asarray(img.convert("L").resize(THUMB, Image.BILINEAR), dtype=np.int16)


def change_fraction(a: np.ndarray, b: np.ndarray) -> float:
    return float((np.abs(a - b) > PIXEL_DELTA).mean())


def changed_region(a: np.ndarray, b: np.ndarray) -> str:
    """Describe where on screen the change happened, in words a model understands."""
    mask = np.abs(a - b) > PIXEL_DELTA
    if not mask.any():
        return "none"
    ys, xs = np.nonzero(mask)
    cx, cy = xs.mean() / THUMB[0], ys.mean() / THUMB[1]
    spread = mask.mean()
    if spread > 0.5:
        return "whole screen"
    v = "top" if cy < 0.33 else "bottom" if cy > 0.66 else "middle"
    h = "left" if cx < 0.33 else "right" if cx > 0.66 else "center"
    return f"{v}-{h}"


def to_jpeg(img: Image.Image, max_side: int = 768, quality: int = 70) -> bytes:
    img = img.convert("RGB")
    img.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


@dataclass
class Keyframe:
    t: float
    image: Image.Image
    thumb: np.ndarray
    change: float
    region: str


@dataclass
class ScreenState:
    activity: float = 0.0        # smoothed frame-to-frame motion, 0..1
    last_change_t: float = 0.0
    keyframes: deque = field(default_factory=lambda: deque(maxlen=8))
    frames_seen: int = 0


class ScreenWatcher:
    def __init__(self, bus: EventBus, cfg: dict, backend: CaptureBackend | None = None):
        self.bus = bus
        self.cfg = cfg
        self.backend = backend
        self.enabled = bool(cfg.get("enabled", True))
        self.state = ScreenState()
        self.latest: Image.Image | None = None
        self._prev_thumb: np.ndarray | None = None
        self._task: asyncio.Task | None = None

    # ----------------------------------------------------------------- loop
    async def start(self) -> None:
        if self.backend is None:
            try:
                self.backend = MssCapture(
                    self.cfg.get("monitor", 1), self.cfg.get("region"), self.cfg.get("window_title")
                )
            except Exception as e:
                log.warning("screen capture unavailable: %s", e)
                self.bus.publish("log", f"Screen capture unavailable: {e}")
                return
        self._task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
        if self.backend:
            self.backend.close()

    async def _run(self) -> None:
        period = 1.0 / max(0.5, float(self.cfg.get("fps", 4)))
        while True:
            t0 = time.monotonic()
            if self.enabled:
                try:
                    img = await asyncio.to_thread(self.backend.grab)
                    self.process(img, time.time())
                except Exception as e:
                    log.debug("grab failed: %s", e)
            await asyncio.sleep(max(0.0, period - (time.monotonic() - t0)))

    # ------------------------------------------------------------ analysis
    def process(self, img: Image.Image, now: float) -> bool:
        """Feed one frame. Returns True if it became a keyframe (scene change)."""
        self.latest = img
        self.state.frames_seen += 1
        th = thumbnail(img)
        if self._prev_thumb is not None:
            motion = change_fraction(th, self._prev_thumb)
            self.state.activity = 0.8 * self.state.activity + 0.2 * motion
        self._prev_thumb = th

        last = self.state.keyframes[-1] if self.state.keyframes else None
        frac = 1.0 if last is None else change_fraction(th, last.thumb)
        if frac < float(self.cfg.get("change_threshold", 0.06)):
            return False
        region = "whole screen" if last is None else changed_region(th, last.thumb)
        kf = Keyframe(now, img, th, frac, region)
        self.state.keyframes.append(kf)
        self.state.last_change_t = now
        self.bus.publish("screen.change", {"t": now, "change": round(frac, 3), "region": region,
                                           "activity": round(self.state.activity, 3)})
        return True

    def summary(self) -> str:
        s = self.state
        if not s.keyframes:
            return "No screen data yet."
        ago = time.time() - s.last_change_t
        pace = "hectic" if s.activity > 0.25 else "active" if s.activity > 0.08 else "calm"
        recent = ", ".join(f"{k.region} ({k.change:.0%})" for k in list(s.keyframes)[-3:])
        return f"Screen is {pace} (activity {s.activity:.2f}). Last big change {ago:.0f}s ago. Recent changes: {recent}."

    def filmstrip(self, n: int | None = None, max_side: int | None = None) -> bytes | None:
        """Recent keyframes + live frame side by side (oldest left, NOW right) as JPEG."""
        if self.latest is None:
            return None
        n = n or int(self.cfg.get("filmstrip_frames", 3))
        max_side = max_side or int(self.cfg.get("max_side", 768))
        frames = [k.image for k in list(self.state.keyframes)[-(n - 1):]] if n > 1 else []
        if not frames or frames[-1] is not self.latest:
            frames.append(self.latest)
        frames = frames[-n:]
        if len(frames) == 1:
            return to_jpeg(frames[0], max_side)
        # big live frame on top, small history row below
        w = max_side
        live = frames[-1].copy()
        live.thumbnail((w, w))
        tw = w // (len(frames) - 1)
        hist = []
        for f in frames[:-1]:
            t = f.copy()
            t.thumbnail((tw, tw))
            hist.append(t)
        hh = max(t.height for t in hist)
        canvas = Image.new("RGB", (live.width, live.height + hh + 4), (0, 0, 0))
        canvas.paste(live, (0, 0))
        x = 0
        draw = ImageDraw.Draw(canvas)
        for i, t in enumerate(hist):
            canvas.paste(t, (x, live.height + 4))
            draw.text((x + 3, live.height + 6), f"-{len(hist) - i}", fill=(255, 255, 0))
            x += t.width
        draw.text((4, 4), "NOW", fill=(255, 255, 0))
        return to_jpeg(canvas, max(canvas.size))

    def preview_jpeg(self, max_side: int = 480) -> bytes | None:
        return to_jpeg(self.latest, max_side, 60) if self.latest is not None else None

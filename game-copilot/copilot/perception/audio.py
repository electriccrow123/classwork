"""Microphone listener: energy-based voice activity detection + local Whisper.

The mic stays open only while ``enabled`` (the UI mute button flips it).
When you stop talking for ``silence_seconds``, the utterance is transcribed
locally with faster-whisper and published as ``user.speech``.
"""
from __future__ import annotations

import asyncio
import logging
import queue
import time

import numpy as np

from ..events import EventBus

log = logging.getLogger(__name__)
RATE = 16000


class Utterances:
    """Pure VAD state machine so it can be unit-tested without a microphone."""

    def __init__(self, energy_threshold: float, silence_seconds: float, max_seconds: float = 20):
        self.th = energy_threshold
        self.silence = silence_seconds
        self.max = max_seconds
        self.buf: list[np.ndarray] = []
        self.speaking = False
        self.quiet_for = 0.0

    def feed(self, chunk: np.ndarray) -> np.ndarray | None:
        dur = len(chunk) / RATE
        loud = float(np.sqrt(np.mean(chunk.astype(np.float32) ** 2))) > self.th
        if loud:
            self.speaking = True
            self.quiet_for = 0.0
        if self.speaking:
            self.buf.append(chunk)
            if not loud:
                self.quiet_for += dur
            total = sum(len(c) for c in self.buf) / RATE
            if self.quiet_for >= self.silence or total >= self.max:
                audio = np.concatenate(self.buf)
                self.buf, self.speaking, self.quiet_for = [], False, 0.0
                return audio if total > 0.4 else None
        return None


class MicListener:
    def __init__(self, bus: EventBus, cfg: dict):
        self.bus = bus
        self.cfg = cfg
        self.enabled = bool(cfg.get("enabled", False))
        self._q: queue.Queue = queue.Queue()
        self._stream = None
        self._model = None
        self._task: asyncio.Task | None = None
        self.available = True

    async def start(self) -> None:
        self._task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
        self._close_stream()

    def set_enabled(self, on: bool) -> None:
        self.enabled = on
        if not on:
            self._close_stream()

    def _open_stream(self) -> bool:
        if self._stream is not None:
            return True
        try:
            import sounddevice as sd
        except Exception as e:
            self._unavailable(f"sounddevice not installed ({e}); pip install sounddevice")
            return False

        def cb(indata, frames, t, status):
            self._q.put(indata[:, 0].copy())

        try:
            self._stream = sd.InputStream(samplerate=RATE, channels=1, dtype="float32",
                                          blocksize=int(RATE * 0.1), callback=cb,
                                          device=self.cfg.get("device"))
            self._stream.start()
            return True
        except Exception as e:
            self._unavailable(f"could not open microphone: {e}")
            return False

    def _close_stream(self) -> None:
        if self._stream is not None:
            try:
                self._stream.stop()
                self._stream.close()
            except Exception:
                pass
            self._stream = None

    def _unavailable(self, msg: str) -> None:
        if self.available:
            self.bus.publish("log", f"Microphone: {msg}")
        self.available = False
        self.enabled = False
        self.bus.publish("status.changed", None)

    def _load_model(self):
        if self._model is None:
            from faster_whisper import WhisperModel
            self._model = WhisperModel(self.cfg.get("stt_model", "base.en"), device="auto",
                                       compute_type="int8")
        return self._model

    def _transcribe(self, audio: np.ndarray) -> str:
        model = self._load_model()
        segments, _ = model.transcribe(audio, language="en", vad_filter=True, beam_size=1)
        return " ".join(s.text.strip() for s in segments).strip()

    async def _run(self) -> None:
        vad = Utterances(float(self.cfg.get("energy_threshold", 0.015)),
                         float(self.cfg.get("silence_seconds", 0.8)))
        while True:
            if not self.enabled or not self._open_stream():
                await asyncio.sleep(0.3)
                continue
            try:
                chunk = await asyncio.to_thread(self._q.get, True, 0.5)
            except queue.Empty:
                continue
            audio = vad.feed(chunk)
            if audio is None:
                continue
            self.bus.publish("user.speaking", False)
            try:
                text = await asyncio.to_thread(self._transcribe, audio)
            except ImportError:
                self._unavailable("faster-whisper not installed; pip install faster-whisper")
                continue
            except Exception as e:
                log.warning("transcription failed: %s", e)
                continue
            if text:
                self.bus.publish("user.speech", {"text": text, "t": time.time()})

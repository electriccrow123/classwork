"""Model backends. All take chat messages (+ optional JPEG images) and return text.

* ``ollama``         - default. Fully local. Vision models such as
                       ``qwen2.5vl:3b``, ``gemma3:4b``, ``llava-phi3`` or ``moondream``.
* ``openai_compat``  - any local server with an OpenAI-style /v1/chat/completions
                       endpoint (LM Studio, llama.cpp server, vLLM, KoboldCpp...).
* ``anthropic``      - Claude via the official Anthropic SDK (needs ANTHROPIC_API_KEY).
* ``scripted``       - no model at all; canned replies so you can test the plumbing.

Your own custom model later = a new class with the same ``chat`` method.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import random

import aiohttp

log = logging.getLogger(__name__)


class Backend:
    name = "base"

    async def chat(self, system: str, messages: list[dict], images: list[bytes] | None = None) -> str:
        raise NotImplementedError

    async def close(self) -> None:
        pass


def _b64(img: bytes) -> str:
    return base64.b64encode(img).decode("ascii")


class OllamaBackend(Backend):
    name = "ollama"

    def __init__(self, cfg: dict):
        self.host = cfg.get("host", "http://127.0.0.1:11434").rstrip("/")
        self.model = cfg.get("model", "qwen2.5vl:3b")
        self.temperature = float(cfg.get("temperature", 0.6))
        self.max_tokens = int(cfg.get("max_tokens", 400))
        self._session: aiohttp.ClientSession | None = None

    async def chat(self, system, messages, images=None):
        self._session = self._session or aiohttp.ClientSession()
        msgs = [{"role": "system", "content": system}] + [dict(m) for m in messages]
        if images and msgs:
            msgs[-1]["images"] = [_b64(i) for i in images]
        body = {"model": self.model, "messages": msgs, "stream": False, "format": "json",
                "keep_alive": "30m",
                "options": {"temperature": self.temperature, "num_predict": self.max_tokens,
                            "num_ctx": 8192}}
        async with self._session.post(f"{self.host}/api/chat", json=body,
                                      timeout=aiohttp.ClientTimeout(total=120)) as r:
            if r.status != 200:
                raise RuntimeError(f"ollama {r.status}: {(await r.text())[:300]}")
            data = await r.json()
        return data.get("message", {}).get("content", "")

    async def close(self):
        if self._session:
            await self._session.close()


class OpenAICompatBackend(Backend):
    name = "openai_compat"

    def __init__(self, cfg: dict):
        self.host = cfg.get("host", "http://127.0.0.1:1234").rstrip("/")
        self.model = cfg.get("model", "local-model")
        self.temperature = float(cfg.get("temperature", 0.6))
        self.max_tokens = int(cfg.get("max_tokens", 400))
        key_env = cfg.get("api_key_env")
        self.key = os.environ.get(key_env, "") if key_env else ""
        self._session: aiohttp.ClientSession | None = None

    async def chat(self, system, messages, images=None):
        self._session = self._session or aiohttp.ClientSession()
        msgs = [{"role": "system", "content": system}] + [dict(m) for m in messages]
        if images and msgs:
            content = [{"type": "text", "text": msgs[-1]["content"]}]
            content += [{"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{_b64(i)}"}}
                        for i in images]
            msgs[-1]["content"] = content
        headers = {"Authorization": f"Bearer {self.key}"} if self.key else {}
        body = {"model": self.model, "messages": msgs, "temperature": self.temperature,
                "max_tokens": self.max_tokens}
        async with self._session.post(f"{self.host}/v1/chat/completions", json=body, headers=headers,
                                      timeout=aiohttp.ClientTimeout(total=120)) as r:
            if r.status != 200:
                raise RuntimeError(f"server {r.status}: {(await r.text())[:300]}")
            data = await r.json()
        return data["choices"][0]["message"]["content"]

    async def close(self):
        if self._session:
            await self._session.close()


class AnthropicBackend(Backend):
    """Claude through the official SDK. Uses low effort for fast in-game reactions."""

    name = "anthropic"

    def __init__(self, cfg: dict):
        import anthropic

        self.anthropic = anthropic
        self.client = anthropic.AsyncAnthropic()  # reads ANTHROPIC_API_KEY / ant auth profile
        self.model = cfg.get("model") or "claude-opus-5-5"
        if not str(self.model).startswith("claude"):
            self.model = "claude-opus-5-5"
        self.max_tokens = max(1024, int(cfg.get("max_tokens", 400)))
        self.effort = cfg.get("effort", "low")

    async def chat(self, system, messages, images=None):
        msgs = [dict(m) for m in messages]
        if images and msgs:
            blocks = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                                   "data": _b64(i)}} for i in images]
            msgs[-1]["content"] = blocks + [{"type": "text", "text": msgs[-1]["content"]}]
        resp = await self.client.beta.messages.create(
            model=self.model,
            max_tokens=self.max_tokens,
            system=system,
            messages=msgs,
            output_config={"effort": self.effort},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
        if resp.stop_reason == "refusal":
            return json.dumps({"say": "I'd rather not do that one. Want to try something else?"})
        return "".join(b.text for b in resp.content if b.type == "text")

    async def close(self):
        await self.client.close()


class ScriptedBackend(Backend):
    """Offline stand-in so the whole app can run before any model is installed."""

    name = "scripted"
    LINES = ["Looking good out there!", "I'm watching the screen with you.",
             "Want me to cook up a quest? Just ask.", "That looked close!"]

    async def chat(self, system, messages, images=None):
        last = messages[-1]["content"].lower() if messages else ""
        if "quest" in last and "player" in last:
            return json.dumps({"say": "Here's a little quest for us!", "quest": {"new": {
                "title": "The Lost Lantern", "story": "A villager lost their lantern near the river.",
                "objectives": ["Find the river", "Search the riverbank", "Return the lantern"]}}})
        if "player" in last and ("said" in last or "typed" in last):
            return json.dumps({"say": "Got it! (I'm the scripted test brain - install a model for real answers.)"})
        return json.dumps({"say": random.choice(self.LINES) if random.random() < 0.3 else ""})


def make_backend(cfg: dict) -> Backend:
    kind = cfg.get("backend", "ollama")
    return {"ollama": OllamaBackend, "openai_compat": OpenAICompatBackend,
            "anthropic": AnthropicBackend, "scripted": lambda c: ScriptedBackend()}[kind](cfg)

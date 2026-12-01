"""The companion's mind: an event-driven think loop.

Rather than calling the model on a fixed timer (expensive, laggy) or for every
frame (impossible locally), the agent *wakes up* when something worth reacting
to happens and otherwise idles:

    trigger                       priority   example
    player typed / spoke          high       "can you grab that chest?"
    game bridge event             medium     {"type": "damage", "amount": 30}
    big screen change             medium     menu opened, new area, boss
    heartbeat                     low        nothing happened for 20s

Pending triggers are batched into one prompt, so a burst of events costs one
model call. A minimum interval keeps a small local model from being swamped,
and the actions it returns are executed asynchronously while it keeps
watching.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections import deque
from dataclasses import dataclass

from ..actions.executor import ActionExecutor
from ..actions.schema import parse_actions
from ..events import EventBus
from ..games.profile import GameProfile
from ..quests.manager import QuestManager
from .backends import Backend

log = logging.getLogger(__name__)

PRIORITY = {"user": 3, "game": 2, "screen": 2, "info": 1, "heartbeat": 0}
STOP_WORDS = re.compile(r"^\s*(stop|halt|freeze|wait|hold on|stop it|cancel)[.! ]*$", re.I)

RESPONSE_FORMAT = """Reply with ONE JSON object and nothing else:
{
  "say": "what you say out loud to the player (short, natural; empty string to stay quiet)",
  "thought": "very short private note about what you see/plan (optional)",
  "actions": [ ...zero or more actions... ],
  "quest": { optional quest update }
}
Actions (only when your mode and the player allow it):
  {"type":"press","key":"jump"}            {"type":"hold","key":"forward","seconds":1.5}
  {"type":"combo","keys":["ctrl","s"]}     {"type":"mouse","dx":200,"dy":0}   (turn/aim)
  {"type":"click","button":"left","x":0.5,"y":0.5}   {"type":"type","text":"hi"}
  {"type":"wait","seconds":0.5}            {"type":"console","command":"..."}
  {"type":"adapter","command":"follow_player","args":{}}
Quest updates:
  {"new":{"title":"...","story":"...","objectives":["...","..."],
          "setup_commands":["console cmds that set it up"],"reward_commands":["..."]}}
  {"complete_objective": 0}   {"complete": true}   {"abandon": true}"""

RULES = """Rules:
- You are a co-player, not an assistant reading a manual. Be warm, brief and in the moment.
- Do not narrate every frame. Only speak when you have something worth saying, or when the player talks to you.
- When the player talks to you, ALWAYS answer them in "say".
- Only describe what you can actually see in the image or game state. If unsure, say so.
- The image shows the live screen as NOW (large) with earlier moments in a strip underneath.
- Never send actions if control is OFF. Never send console commands if console is OFF; offer instead.
- Keep action plans short (a few seconds); you will get to look again right after.
- Never do anything destructive (quitting, deleting saves, spending the player's resources) unless explicitly asked."""


@dataclass
class Trigger:
    kind: str
    text: str
    t: float


def extract_json(text: str) -> dict:
    """Pull the first JSON object out of a model reply; fall back to plain speech."""
    text = (text or "").strip()
    if not text:
        return {}
    text = re.sub(r"^```(?:json)?|```$", "", text, flags=re.M).strip()
    start = text.find("{")
    while start != -1:
        depth, in_str, esc = 0, False, False
        for i in range(start, len(text)):
            c = text[i]
            if in_str:
                if esc:
                    esc = False
                elif c == "\\":
                    esc = True
                elif c == '"':
                    in_str = False
            elif c == '"':
                in_str = True
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    try:
                        obj = json.loads(text[start:i + 1])
                        if isinstance(obj, dict):
                            return obj
                    except ValueError:
                        pass
                    break
        start = text.find("{", start + 1)
    return {"say": text[:400]}


class CompanionAgent:
    def __init__(self, bus: EventBus, cfg: dict, companion_cfg: dict, backend: Backend,
                 profile: GameProfile, quests: QuestManager, executor: ActionExecutor,
                 screen=None, camera=None, adapter=None):
        self.bus = bus
        self.cfg = cfg
        self.companion = companion_cfg
        self.backend = backend
        self.profile = profile
        self.quests = quests
        self.executor = executor
        self.screen = screen
        self.camera = camera
        self.adapter = adapter
        self.mode = profile.modes[0] if profile.modes else "advisor"
        self.memory: deque = deque(maxlen=int(cfg.get("memory_turns", 16)) * 2)
        self.pending: list[Trigger] = []
        self.thinking = False
        self.paused = False
        self.last_think = 0.0
        self.last_activity = time.time()
        self._wake = asyncio.Event()
        self._tasks: list[asyncio.Task] = []
        self.stats = {"thinks": 0, "errors": 0, "last_latency": 0.0}

        bus.subscribe("user.chat", self._on_user)
        bus.subscribe("user.speech", self._on_user)
        bus.subscribe("screen.change", self._on_screen)
        bus.subscribe("game.event", self._on_game)
        bus.subscribe("action.blocked", self._on_blocked)

    # -------------------------------------------------------------- triggers
    def add_trigger(self, kind: str, text: str) -> None:
        self.pending.append(Trigger(kind, text, time.time()))
        self.pending = self.pending[-12:]
        self._wake.set()

    def _on_user(self, topic, data):
        text = (data or {}).get("text", "").strip()
        if not text:
            return
        if STOP_WORDS.match(text):  # reflex: no model round-trip needed
            self.executor.cancel()
            self.bus.publish("companion.say", {"text": "Stopping!", "reflex": True})
        verb = "said (voice)" if topic == "user.speech" else "typed"
        self.add_trigger("user", f'Player {verb}: "{text}"')

    def _on_screen(self, topic, data):
        if data and data.get("change", 0) >= 0.25:  # small flickers are covered by heartbeat
            self.add_trigger("screen", f"Screen changed a lot ({data['change']:.0%}, {data['region']}).")

    def _on_game(self, topic, data):
        self.add_trigger("game", "Game event: " + json.dumps(data)[:300])

    def _on_blocked(self, topic, data):
        self.pending.append(Trigger("info", f"Your action '{data['action']}' was blocked: {data['reason']}",
                                    time.time()))

    # ------------------------------------------------------------------ loop
    async def start(self) -> None:
        self._tasks = [asyncio.create_task(self._loop()), asyncio.create_task(self._heartbeat())]

    async def stop(self) -> None:
        for t in self._tasks:
            t.cancel()

    async def _heartbeat(self) -> None:
        period = float(self.cfg.get("heartbeat_seconds", 20))
        while True:
            await asyncio.sleep(period)
            if not self.pending and time.time() - self.last_activity > period:
                self.add_trigger("heartbeat", "Periodic check-in: nothing specific happened.")

    async def _loop(self) -> None:
        min_gap = float(self.cfg.get("min_think_interval", 2.5))
        while True:
            await self._wake.wait()
            self._wake.clear()
            if self.paused or not self.pending:
                continue
            urgent = any(t.kind == "user" for t in self.pending)
            gap = min_gap - (time.monotonic() - self.last_think)
            if gap > 0 and not urgent:
                await asyncio.sleep(gap)
            elif not urgent:
                await asyncio.sleep(0.3)  # let bursts of events coalesce
            batch, self.pending = self.pending, []
            if all(t.kind == "info" for t in batch):
                self.pending = batch  # keep info for the next real think
                continue
            await self.think(batch)
            if self.pending:
                self._wake.set()

    # ----------------------------------------------------------------- think
    def system_prompt(self) -> str:
        name = self.companion.get("name", "Claude")
        return "\n\n".join([
            f"You are {name}, playing a video game together with the player on their PC. "
            f"Personality: {self.companion.get('personality', '')}",
            self.profile.prompt_block(self.mode),
            RULES,
            RESPONSE_FORMAT,
        ])

    def build_user_turn(self, batch: list[Trigger]) -> str:
        batch = sorted(batch, key=lambda t: -PRIORITY.get(t.kind, 0))
        parts = ["WHAT JUST HAPPENED:"] + [f"- {t.text}" for t in batch]
        ctx = []
        if self.screen is not None:
            ctx.append(self.screen.summary())
        if self.adapter is not None and self.adapter.connected:
            ctx += [self.adapter.state_summary(), self.adapter.commands_help()]
        ctx.append(self.quests.summary())
        inp = self.executor.inp
        ctx.append(f"Control: {'ON' if inp.enabled else 'OFF'}. "
                   f"Console: {'ON' if self.executor.console.enabled else 'OFF'}. "
                   f"Currently executing actions: {'yes' if self.executor.busy else 'no'}.")
        if self.camera is not None and self.camera.latest is not None:
            ctx.append("A second image shows the player's webcam.")
        parts += ["", "CONTEXT:"] + [f"- {c}" for c in ctx if c]
        parts.append("\nRespond with the JSON object now.")
        return "\n".join(parts)

    def gather_images(self, batch: list[Trigger]) -> list[bytes]:
        if not self.cfg.get("use_vision", True):
            return []
        imgs = []
        if self.screen is not None:
            strip = self.screen.filmstrip()
            if strip:
                imgs.append(strip)
        if self.camera is not None:
            cam = self.camera.jpeg()
            if cam:
                imgs.append(cam)
        return imgs

    async def think(self, batch: list[Trigger]) -> dict:
        self.thinking = True
        self.bus.publish("companion.thinking", True)
        user_turn = self.build_user_turn(batch)
        messages = list(self.memory) + [{"role": "user", "content": user_turn}]
        t0 = time.monotonic()
        try:
            raw = await self.backend.chat(self.system_prompt(), messages, self.gather_images(batch))
        except Exception as e:
            self.stats["errors"] += 1
            log.warning("model call failed: %s", e)
            self.bus.publish("log", f"Brain error ({self.backend.name}): {e}")
            if any(t.kind == "user" for t in batch):
                self.bus.publish("companion.say", {"text": "Sorry, my brain hiccuped. Is the model running?"})
            return {}
        finally:
            self.thinking = False
            self.last_think = time.monotonic()
            self.stats["last_latency"] = round(time.monotonic() - t0, 2)
            self.bus.publish("companion.thinking", False)
        self.stats["thinks"] += 1
        reply = extract_json(raw)
        # store a compact memory: the events (no images) and what we answered
        self.memory.append({"role": "user", "content": "\n".join(f"- {t.text}" for t in batch)})
        self.memory.append({"role": "assistant", "content": json.dumps(reply)[:800]})
        self.last_activity = time.time()
        await self.handle_reply(reply)
        return reply

    async def handle_reply(self, reply: dict) -> None:
        say = str(reply.get("say") or "").strip()
        if say:
            self.bus.publish("companion.say", {"text": say})
        if reply.get("thought"):
            self.bus.publish("companion.thought", str(reply["thought"])[:300])

        actions_out: list[dict] = []
        q = reply.get("quest")
        if isinstance(q, dict):
            event, quest = self.quests.apply(q)
            if quest and event != "none":
                self.bus.publish("quest.update", {"event": event, "quest": quest.title})
                if event == "created":
                    actions_out += [{"type": "console", "command": c} for c in quest.setup_commands]
                elif event == "completed":
                    actions_out += [{"type": "console", "command": c} for c in quest.reward_commands]

        raw_actions = reply.get("actions") if isinstance(reply.get("actions"), list) else []
        if self.mode == "advisor":
            raw_actions = [a for a in raw_actions if isinstance(a, dict) and a.get("type") == "console"]
        actions, errors = parse_actions(actions_out + raw_actions, self.profile.bindings)
        for e in errors:
            self.bus.publish("action.blocked", {"action": "?", "reason": e})
        if actions:
            self.bus.publish("companion.plan", [a.describe() for a in actions])
            self.executor.submit(actions)

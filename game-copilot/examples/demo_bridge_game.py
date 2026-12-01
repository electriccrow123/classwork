"""A tiny simulated game that speaks the Copilot Bridge protocol.

Run it, then start the copilot with the demo profile:

    python examples/demo_bridge_game.py
    python -m copilot --profile demo_bridge

The companion controls its own NPC "Sparrow" through adapter commands, sees
the live state, and can run "console" commands to spawn things for quests.
Use this file as the template for a real game mod: whatever language the mod
is written in (C# for Unity/BepInEx, Lua, Java for Minecraft, Papyrus/SKSE...),
it only needs to speak the same JSON messages over a WebSocket.
"""
from __future__ import annotations

import asyncio
import json
import math
import random

from aiohttp import WSMsgType, web

COMMANDS = [
    {"name": "move_to", "args": ["x", "y"], "description": "walk Sparrow to a map position (0-20)"},
    {"name": "follow_player", "args": [], "description": "keep close to the player"},
    {"name": "attack_nearest", "args": [], "description": "attack the nearest enemy"},
    {"name": "say", "args": ["text"], "description": "speech bubble above Sparrow"},
    {"name": "pick_up", "args": [], "description": "pick up the nearest item"},
]


class World:
    def __init__(self):
        self.player = {"x": 5.0, "y": 5.0, "hp": 100}
        self.npc = {"name": "Sparrow", "x": 6.0, "y": 5.0, "hp": 80, "task": "idle", "bubble": ""}
        self.enemies: list[dict] = []
        self.items = [{"kind": "lantern", "x": 15, "y": 3}]
        self.inventory: list[str] = []
        self.events: list[dict] = []

    def snapshot(self) -> dict:
        return {"player": self.player, "npc": self.npc,
                "enemies": [{**e, "dist_to_npc": round(self.dist(self.npc, e), 1)} for e in self.enemies],
                "items": self.items, "npc_inventory": self.inventory}

    @staticmethod
    def dist(a, b):
        return math.hypot(a["x"] - b["x"], a["y"] - b["y"])

    def step_towards(self, who, tx, ty, speed=0.6):
        d = math.hypot(tx - who["x"], ty - who["y"])
        if d > 0.1:
            k = min(1, speed / d)
            who["x"] = round(who["x"] + (tx - who["x"]) * k, 2)
            who["y"] = round(who["y"] + (ty - who["y"]) * k, 2)
        return d

    def tick(self):
        # the "human player" wanders a bit
        self.player["x"] = max(0, min(20, self.player["x"] + random.uniform(-0.5, 0.5)))
        self.player["y"] = max(0, min(20, self.player["y"] + random.uniform(-0.5, 0.5)))
        t = self.npc["task"]
        if t == "follow":
            if self.dist(self.npc, self.player) > 1.5:
                self.step_towards(self.npc, self.player["x"], self.player["y"])
        elif t.startswith("move:"):
            x, y = map(float, t[5:].split(","))
            if self.step_towards(self.npc, x, y) < 0.2:
                self.npc["task"] = "idle"
                self.events.append({"type": "arrived", "x": x, "y": y})
        elif t == "attack" and self.enemies:
            e = min(self.enemies, key=lambda e: self.dist(self.npc, e))
            if self.step_towards(self.npc, e["x"], e["y"]) < 1:
                e["hp"] -= 25
                if e["hp"] <= 0:
                    self.enemies.remove(e)
                    self.events.append({"type": "enemy_defeated", "kind": e["kind"]})
                    self.npc["task"] = "follow"
        for e in self.enemies:  # enemies chase the player
            if self.step_towards(e, self.player["x"], self.player["y"], 0.3) < 1 and random.random() < 0.3:
                self.player["hp"] = max(0, self.player["hp"] - 5)
                self.events.append({"type": "player_hit", "by": e["kind"], "hp": self.player["hp"]})

    def command(self, name: str, args: dict):
        if name == "move_to":
            self.npc["task"] = f"move:{float(args['x'])},{float(args['y'])}"
        elif name == "follow_player":
            self.npc["task"] = "follow"
        elif name == "attack_nearest":
            if not self.enemies:
                raise ValueError("no enemies around")
            self.npc["task"] = "attack"
        elif name == "say":
            self.npc["bubble"] = str(args.get("text", ""))[:80]
        elif name == "pick_up":
            near = [i for i in self.items if self.dist(self.npc, i) < 1.5]
            if not near:
                raise ValueError("nothing within reach")
            self.items.remove(near[0])
            self.inventory.append(near[0]["kind"])
            self.events.append({"type": "item_picked", "kind": near[0]["kind"]})
        elif name == "console":
            return self.console(str(args.get("command", "")))
        else:
            raise ValueError(f"unknown command {name}")
        return "ok"

    def console(self, cmd: str):
        parts = cmd.split()
        if parts[:1] == ["spawn"] and len(parts) >= 2:
            n = int(parts[2]) if len(parts) > 2 else 1
            for _ in range(min(n, 5)):
                self.enemies.append({"kind": parts[1], "hp": 50,
                                     "x": random.uniform(0, 20), "y": random.uniform(0, 20)})
            return f"spawned {n} {parts[1]}"
        if parts[:2] == ["give", "player"] and len(parts) > 2:
            self.player["hp"] = min(100, self.player["hp"] + 30) if parts[2] == "potion" else self.player["hp"]
            return f"gave {parts[2]}"
        if parts[:1] == ["place"] and len(parts) >= 4:
            self.items.append({"kind": parts[1], "x": float(parts[2]), "y": float(parts[3])})
            return f"placed {parts[1]}"
        raise ValueError("console knows: spawn <kind> [n], give player <item>, place <item> <x> <y>")


WORLD = web.AppKey("world", World)


async def bridge(request):
    world: World = request.app[WORLD]
    ws = web.WebSocketResponse(heartbeat=15)
    await ws.prepare(request)
    print("copilot connected")
    await ws.send_json({"type": "welcome", "game": "Demo Meadow", "commands": COMMANDS, "console": True})

    async def pump():
        while not ws.closed:
            world.tick()
            await ws.send_json({"type": "state", "state": world.snapshot()})
            while world.events:
                await ws.send_json({"type": "event", "event": world.events.pop(0)})
            await asyncio.sleep(1.0)

    task = asyncio.create_task(pump())
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                continue
            m = json.loads(msg.data)
            if m.get("type") == "command":
                try:
                    res = world.command(m["command"], m.get("args") or {})
                    await ws.send_json({"type": "result", "id": m["id"], "ok": True, "result": res})
                except Exception as e:
                    await ws.send_json({"type": "result", "id": m["id"], "ok": False, "error": str(e)})
    finally:
        task.cancel()
        print("copilot disconnected")
    return ws


def make_app() -> web.Application:
    app = web.Application()
    app[WORLD] = World()
    app.router.add_get("/bridge", bridge)
    return app


if __name__ == "__main__":
    print("Demo bridge game on ws://127.0.0.1:8770/bridge")
    web.run_app(make_app(), host="127.0.0.1", port=8770, print=None)

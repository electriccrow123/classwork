# Copilot Bridge protocol (v1)

Screen capture plus keyboard input works with any game, but it can only drive
*your* character. To give the companion **its own NPC**, exact game state, or
console access that doesn't take over your keyboard, the game needs a small mod
that speaks this protocol. The mod runs a WebSocket server, and the copilot
connects to it as a client.

The mod can be written in any language. `examples/demo_bridge_game.py` is a
complete working reference.

## Transport
- WebSocket, JSON text frames, usually `ws://127.0.0.1:<port>/bridge`
- Only listen on 127.0.0.1.
- Set the URL in the profile under `adapter.url`.

## Copilot → game

| message | meaning |
|---|---|
| `{"type":"hello","client":"game-copilot","version":1}` | sent once on connect |
| `{"type":"command","id":7,"command":"move_to","args":{"x":3,"y":4}}` | run a command; reply with a `result` that has the same `id` |
| `{"type":"command","id":8,"command":"console","args":{"command":"spawn slime 2"}}` | console command (only if `welcome.console` is true) |

## Game → copilot

| message | meaning |
|---|---|
| `{"type":"welcome","game":"My Game","console":true,"commands":[{"name":"move_to","args":["x","y"],"description":"..."}]}` | lists the commands the AI may use. The AI sees these descriptions. |
| `{"type":"state","state":{...}}` | the latest game state, about once a second. Keep it small (under about 1.5 KB of JSON): positions, health, nearby entities, current objective. |
| `{"type":"event","event":{"type":"player_hit","hp":40}}` | something happened. Events wake the AI immediately. |
| `{"type":"result","id":7,"ok":true,"result":"ok"}` / `{"type":"result","id":7,"ok":false,"error":"no path"}` | the reply to a command |

## Tips for mod authors
- Make commands **high-level and goal-based** (`follow_player`,
  `attack_nearest`, `go_to(marker)`) and let the game's own pathfinding and
  combat AI carry them out. The language model decides *what* to do every few
  seconds, and your game code handles *how*, frame by frame. This split is what
  keeps a small local model playable.
- Send events for anything a teammate would react to, such as damage, loot,
  dialogue, quest changes, deaths, or entering a new area.
- Spawn the companion NPC through the game's normal follower or companion
  system where one exists.

## Where to hook in, by engine
- **Unity games**: a BepInEx plugin using `System.Net.WebSockets` or websocket-sharp.
- **Minecraft**: a Fabric or Forge mod, or a Paper server plugin. Spawn a
  Citizens NPC or a custom entity for the companion.
- **Skyrim / Fallout 4**: an SKSE/F4SE plugin, or the community "WebSocket for
  Papyrus" bridges. Drive a follower with packages.
- **Godot**: the built-in `WebSocketPeer`.
- **Lua-scripted games** (Factorio, Don't Starve, many others): a mod using the
  game's socket or RCON support, plus a small relay script.

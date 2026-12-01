# Game Copilot

An AI co-player that sits beside you while you play a single-player game. It
**watches the screen continuously**, **hears you** through your mic, can **see
you** on your webcam if you allow it, **chats** with you, **plays the game**
(your controls, or its own NPC through a mod bridge), and acts as a **game
master** that invents custom quests and sets them up through the game console.

It runs fully on your own PC with a small local model by default. Claude can be
plugged in as the brain instead.

```
 ┌──────────── Companion window (pywebview / browser) ────────────┐
 │  Mic · Cam · Watch · Voice · Control · Console · Pause · STOP   │
 │  live screen preview · quest card · chat                        │
 └──────────────────────────────┬──────────────────────────────────┘
                                │ WebSocket (127.0.0.1 only)
 ┌──────────────────────────────┴──────────────────────────────────┐
 │                      Event bus (asyncio)                        │
 │  PERCEPTION               BRAIN                    ACTION       │
 │  ScreenWatcher 4fps ──▶  CompanionAgent  ──▶  ActionExecutor    │
 │   change detection       event-driven         ├ keyboard/mouse  │
 │   filmstrip of recent    think loop           ├ console cmds    │
 │   moments                + memory             └ game bridge API │
 │  MicListener (Whisper)   + QuestManager                         │
 │  CameraWatcher           backends: Ollama /   safety: F12 panic,│
 │  Game bridge state/events  LM Studio / Claude focus check, allow│
 │                                               lists, rate limit │
 └─────────────────────────────────────────────────────────────────┘
```

## Quick start (Windows)

1. Install **Python 3.10+** from python.org (tick "Add to PATH").
2. Install **[Ollama](https://ollama.com)**, then pull a small vision model:
   ```
   ollama pull qwen2.5vl:3b
   ```
3. Double-click **`run_windows.bat`**. The first run installs everything. The
   companion window opens.
4. Start your game, choose its profile in the **Game** dropdown, and say hi.

On Linux or macOS, run `./run.sh`. Useful flags:

```
python -m copilot --profile bethesda          # pick a game profile
python -m copilot --backend scripted          # no model at all: test the plumbing
python -m copilot --dry-run                   # log keypresses instead of pressing them
python -m copilot --browser                   # use your browser instead of a window
```

Copy `config.example.yaml` to `config.yaml` to change the defaults.

### Try it with no game at all

```
python examples/demo_bridge_game.py           # a tiny simulated world
python -m copilot --profile demo_bridge       # in a second terminal
```

The companion controls its own NPC ("Sparrow"), reacts to game events, and
when you click **Make us a quest** it writes a quest and spawns the enemies for
it through the console.

## The controls in the window

| Button | What it does | Default |
|---|---|---|
| Mic | Listens and transcribes your speech locally with faster-whisper. Mute it to stop listening. | off |
| Cam | Sends a webcam frame every few seconds so it can see your reactions. Frames are never saved. | off |
| Watch | Continuous screen perception | on |
| Voice | Reads replies aloud | on |
| Control | Lets the AI press keys and move the mouse (asks you to confirm) | off |
| Console | Lets the AI type console commands (asks you to confirm) | off |
| Pause | Stops it thinking | off |
| **STOP** / **F12** | Releases every key and turns Control and Console off | — |

In the chat you can type `stop` (or say "stop") to cancel actions instantly
without waiting for the model. Type `/thoughts` to show its private notes.

## Modes

Each game profile lists the modes it supports. Pick one in the **Mode** dropdown.

- **advisor**: watches and talks only. It sends no inputs.
- **shared**: shares your controls. It only acts when you ask ("take over
  this fight", "sprint to that tower").
- **companion**: controls its *own* character through a game bridge mod. This
  is the true co-op NPC.
- **director**: game master. It invents quests and uses console commands to
  spawn encounters, rewards and weather.

## How live perception works (not one-off screenshots)

The `ScreenWatcher` grabs the screen about 4 times a second with `mss`. That
takes a few milliseconds and adds no GPU load. Each frame is compared against
the last *keyframe* on a 64×36 thumbnail, which gives you:

- **scene-change events** when a big part of the screen changes, such as a
  menu opening, a new area, or a fight starting. These wake the brain right
  away.
- an **activity score** (calm / active / hectic) and *where* on screen things
  changed
- a **filmstrip** for the model: the live frame large, with the last few
  keyframes in a strip underneath. A single-image vision model therefore sees
  motion and the last few seconds, not one frozen instant.

The brain does not run on a timer. It wakes on events: you speaking or typing
(immediately), a game event, a big scene change, or a heartbeat after 20
quiet seconds. Bursts of events are batched into one model call, and a minimum
interval keeps a small local model from being overloaded. That keeps it
reactive without running your GPU at 100%. If a game mod is connected, it
streams exact state and events too, which is better than pixels.

## Choosing a brain

| Backend | Model suggestions | Notes |
|---|---|---|
| `ollama` (default) | `qwen2.5vl:3b` (about 3 GB VRAM, good default), `gemma3:4b`, `qwen2.5vl:7b` (smarter, about 6 GB), `moondream` (tiny) | Fully local |
| `openai_compat` | anything in LM Studio, llama.cpp `server`, KoboldCpp, or vLLM | Set `host` to its address |
| `anthropic` | `claude-opus-5-5` | Needs `pip install anthropic` and `ANTHROPIC_API_KEY`. Much smarter, but uses the internet and costs money per call. It runs at low effort for faster replies. |
| `scripted` | — | Canned lines for testing |

To plug in **your own model later**, add a class with an
`async chat(system, messages, images)` method to `copilot/brain/backends.py`.
Nothing else needs to change.

Rough cost on a gaming PC: screen watching is under 2% CPU. A 3B vision model
uses about 3 GB of VRAM and replies in about 1–3 s per thought. On a weaker
GPU, raise `min_think_interval` or set `use_vision: false` and rely on a
game bridge.

## Adding a game

Copy `profiles/generic.yaml` to `profiles/<yourgame>.yaml` and fill in:

- `window_title`: part of the game window's title. Used to follow the window
  and to block input when the game isn't focused.
- `notes`: anything the AI should know about the game.
- `bindings`: names the AI can use (`jump: space`, `attack: mouse1`).
- `console`: the open key, plus `allow` and `block` regex lists. Dangerous
  commands are always blocked.
- `adapter`: the WebSocket URL of a mod, if you have one. See
  [docs/BRIDGE_PROTOCOL.md](docs/BRIDGE_PROTOCOL.md).

Profiles included: generic, Bethesda (Skyrim/Fallout), Minecraft Java, Source
engine, and the demo bridge.

## Safety

- Control and Console both start **off**, and each asks you to confirm.
- F12 or STOP releases everything immediately. Every held key is also released
  on cancel or error.
- Input goes only to the game window when `window_title` is set.
- Every action is validated, clamped and rate limited: hold time is limited to
  5 s, and only known keys are allowed.
- Console commands go through the profile's allow list plus a built-in block
  list (quit, delete save, exec, chaining tricks).
- Every action shows up in the chat log.
- The UI server listens on 127.0.0.1 only. With the local brain, nothing
  leaves your PC.

## Project layout

```
copilot/
  app.py               wiring + UI command routing
  events.py            pub/sub bus
  perception/          screen.py (continuous watcher), audio.py (mic+VAD+Whisper), camera.py
  brain/               agent.py (event-driven think loop, prompt, memory), backends.py
  actions/             schema.py (action language), input.py (keyboard/mouse+safety),
                       console.py, executor.py
  games/               profile.py (YAML profiles, modes), adapters.py (bridge client)
  quests/manager.py    custom quests, persisted to quests.json
  ui/                  server.py + static/ (the window)
profiles/              one YAML per game
examples/demo_bridge_game.py   reference mod / test world
tests/                 pytest suite (runs headless)
```

Run the tests with `python -m pytest`.

## Roadmap ideas

- A tiny "reflex" policy (YOLO or a small CNN) for frame-by-frame aiming and
  dodging, with the language model setting goals. This is where your own model
  could slot in.
- Streaming speech-to-text and text-to-speech (Piper) for faster back-and-forth
- Gamepad output through ViGEm, so it can play as a real second controller in
  local co-op games
- Long-term memory of past sessions, per game
- Ready-made bridge mods for popular games

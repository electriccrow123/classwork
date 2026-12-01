"""Configuration: defaults merged with an optional ``config.yaml``."""
from __future__ import annotations

import copy
from pathlib import Path
from typing import Any

import yaml

DEFAULTS: dict[str, Any] = {
    "companion": {
        "name": "Claude",
        "personality": (
            "A friendly, curious co-op partner. Talks like a teammate, keeps "
            "remarks short during action, celebrates wins, and never takes "
            "over the game unless asked."
        ),
    },
    "ui": {"host": "127.0.0.1", "port": 8765, "open_window": True, "preview_fps": 2},
    "screen": {
        "enabled": True,
        "fps": 4,                # capture rate of the continuous watcher
        "monitor": 1,            # mss monitor index (1 = primary)
        "region": None,          # [left, top, width, height] or null for full monitor
        "window_title": None,    # follow a window instead (Windows, needs pygetwindow)
        "change_threshold": 0.06,  # 0..1 fraction of changed pixels that counts as "scene change"
        "filmstrip_frames": 3,   # keyframes stitched into one image for temporal context
        "max_side": 768,         # longest side of images sent to the model
    },
    "audio": {
        "enabled": False,        # start muted; the UI mic button flips it
        "stt_model": "base.en",  # faster-whisper model size
        "energy_threshold": 0.015,
        "silence_seconds": 0.8,
        "device": None,
    },
    "camera": {"enabled": False, "index": 0, "interval_seconds": 5},
    "brain": {
        "backend": "ollama",     # ollama | openai_compat | anthropic | scripted
        "model": "qwen2.5vl:3b",
        "host": "http://127.0.0.1:11434",
        "api_key_env": None,
        "temperature": 0.6,
        "max_tokens": 400,
        "heartbeat_seconds": 20,  # think even if nothing happened
        "min_think_interval": 2.5,  # never think more often than this
        "memory_turns": 16,
        "use_vision": True,
    },
    "control": {
        "enabled": False,         # AI may press keys/move mouse (UI toggle)
        "console_enabled": False, # AI may type console commands (UI toggle)
        "backend": "auto",        # auto | pydirectinput | pynput | dryrun
        "panic_key": "f12",
        "max_actions_per_second": 12,
        "require_game_focus": True,
    },
    "game": {"profile": "generic", "adapter": None},
    "quests": {"save_file": "quests.json"},
}


def deep_merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    for k, v in (override or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def load_config(path: str | Path | None = None) -> dict[str, Any]:
    cfg = copy.deepcopy(DEFAULTS)
    if path and Path(path).exists():
        with open(path, encoding="utf-8") as f:
            cfg = deep_merge(cfg, yaml.safe_load(f) or {})
    return cfg

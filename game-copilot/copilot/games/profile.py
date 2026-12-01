"""Game profiles: everything game-specific lives in a small YAML file.

Adding a new game = dropping a YAML file in ``profiles/``. No code needed.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

PROFILE_DIR = Path(__file__).resolve().parents[2] / "profiles"

# How the companion takes part. A profile lists the modes its game supports.
MODES = {
    "advisor": "Watch and talk only. Give tips, banter, notice things the player missed. Send no actions.",
    "shared": ("You share the player's controls. Only send movement/combat actions when the player "
               "has asked you to take over or do something specific; keep plans short."),
    "companion": ("You control your OWN character/NPC through the game bridge ('adapter' actions). "
                  "Act like a co-op partner: follow, help in fights, gather, explore."),
    "director": ("You are the game master. Use console (or adapter) commands to create custom quests, "
                 "spawn encounters and rewards. Explain what you set up in a fun, in-world way."),
}


@dataclass
class GameProfile:
    name: str = "Generic game"
    window_title: str | None = None
    genre: str = "unknown"
    notes: str = ""
    modes: list[str] = field(default_factory=lambda: ["advisor", "shared"])
    bindings: dict[str, str] = field(default_factory=dict)
    console: dict[str, Any] = field(default_factory=dict)
    console_examples: list[str] = field(default_factory=list)
    adapter: dict[str, Any] | None = None

    @classmethod
    def from_dict(cls, d: dict) -> "GameProfile":
        known = {f for f in cls.__dataclass_fields__}
        return cls(**{k: v for k, v in (d or {}).items() if k in known})

    def prompt_block(self, mode: str) -> str:
        lines = [f"GAME: {self.name} ({self.genre})"]
        if self.notes:
            lines.append(f"About this game: {self.notes.strip()}")
        if self.bindings:
            lines.append("Key bindings you may use by name: " +
                         ", ".join(f"{k}={v}" for k, v in self.bindings.items()))
        if self.console and mode in ("director", "shared", "companion"):
            lines.append("This game has a console. Example commands: " +
                         "; ".join(self.console_examples[:12]))
        lines.append(f"YOUR MODE: {mode}. {MODES.get(mode, '')}")
        return "\n".join(lines)


def list_profiles(directory: Path = PROFILE_DIR) -> list[str]:
    return sorted(p.stem for p in directory.glob("*.yaml"))


def load_profile(name: str, directory: Path = PROFILE_DIR) -> GameProfile:
    path = Path(name)
    if not path.suffix:
        path = directory / f"{name}.yaml"
    if not path.exists():
        return GameProfile()
    with open(path, encoding="utf-8") as f:
        return GameProfile.from_dict(yaml.safe_load(f))

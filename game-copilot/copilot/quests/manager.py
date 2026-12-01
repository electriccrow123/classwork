"""Custom quests the companion invents and tracks.

The brain can propose a quest (title, story, objectives, optional console
setup commands and reward commands). Quests are persisted to JSON so a
campaign survives restarts, and the active quest is fed back into every
prompt so the companion remembers what you are doing together.
"""
from __future__ import annotations

import json
import time
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path


@dataclass
class Objective:
    text: str
    done: bool = False


@dataclass
class Quest:
    title: str
    story: str = ""
    objectives: list[Objective] = field(default_factory=list)
    setup_commands: list[str] = field(default_factory=list)
    reward_commands: list[str] = field(default_factory=list)
    status: str = "active"  # active | completed | abandoned
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:8])
    created: float = field(default_factory=time.time)

    @property
    def progress(self) -> str:
        done = sum(o.done for o in self.objectives)
        return f"{done}/{len(self.objectives)}"

    @classmethod
    def from_dict(cls, d: dict) -> "Quest":
        objs = [o if isinstance(o, Objective) else
                Objective(o) if isinstance(o, str) else
                Objective(str(o.get("text", "")), bool(o.get("done", False)))
                for o in d.get("objectives", [])]
        q = cls(title=str(d.get("title", "Untitled quest"))[:120], story=str(d.get("story", ""))[:1000],
                objectives=[o for o in objs if o.text][:10],
                setup_commands=[str(c) for c in d.get("setup_commands", [])][:10],
                reward_commands=[str(c) for c in d.get("reward_commands", [])][:10])
        for k in ("status", "id", "created"):
            if k in d:
                setattr(q, k, d[k])
        return q


class QuestManager:
    def __init__(self, path: str | Path | None = None):
        self.path = Path(path) if path else None
        self.quests: list[Quest] = []
        self.load()

    # ---------------------------------------------------------- persistence
    def load(self) -> None:
        if self.path and self.path.exists():
            try:
                data = json.loads(self.path.read_text(encoding="utf-8"))
                self.quests = [Quest.from_dict(q) for q in data.get("quests", [])]
            except (OSError, ValueError):
                self.quests = []

    def save(self) -> None:
        if self.path:
            self.path.write_text(json.dumps({"quests": [asdict(q) for q in self.quests]}, indent=2),
                                 encoding="utf-8")

    # ------------------------------------------------------------ mutation
    @property
    def active(self) -> Quest | None:
        return next((q for q in reversed(self.quests) if q.status == "active"), None)

    def get(self, qid: str) -> Quest | None:
        return next((q for q in self.quests if q.id == qid), None)

    def apply(self, update: dict) -> tuple[str, Quest | None]:
        """Apply a quest update from the brain.

        Supported shapes:
          {"new": {...quest...}}
          {"complete_objective": 0}            index into the active quest
          {"complete": true} / {"abandon": true}
        Returns (event_name, quest).
        """
        if not isinstance(update, dict):
            return "none", None
        if isinstance(update.get("new"), dict):
            if self.active:
                self.active.status = "abandoned"
            q = Quest.from_dict(update["new"])
            self.quests.append(q)
            self.save()
            return "created", q
        q = self.active
        if q is None:
            return "none", None
        if "complete_objective" in update:
            try:
                q.objectives[int(update["complete_objective"])].done = True
            except (ValueError, IndexError, TypeError):
                return "none", q
            if q.objectives and all(o.done for o in q.objectives):
                q.status = "completed"
                self.save()
                return "completed", q
            self.save()
            return "progress", q
        if update.get("complete"):
            q.status = "completed"
            for o in q.objectives:
                o.done = True
            self.save()
            return "completed", q
        if update.get("abandon"):
            q.status = "abandoned"
            self.save()
            return "abandoned", q
        return "none", q

    def summary(self) -> str:
        q = self.active
        done = [x.title for x in self.quests if x.status == "completed"][-3:]
        if not q:
            s = "No active quest."
        else:
            objs = "; ".join(f"[{i}] {'x' if o.done else ' '} {o.text}" for i, o in enumerate(q.objectives))
            s = f"ACTIVE QUEST '{q.title}' ({q.progress}): {q.story} Objectives: {objs}"
        if done:
            s += " Recently completed: " + ", ".join(done)
        return s

    def to_json(self) -> list[dict]:
        return [asdict(q) for q in self.quests[-20:]]

"""Tiny asyncio publish/subscribe bus that connects every subsystem.

Producers call ``bus.publish(topic, data)``; consumers either register a
callback with ``bus.subscribe`` or pull from ``bus.queue(topic)``.
Publishing never blocks: slow queue consumers just drop the oldest item.
"""
from __future__ import annotations

import asyncio
import logging
from collections import defaultdict
from typing import Any, Awaitable, Callable

log = logging.getLogger(__name__)

Handler = Callable[[str, Any], "Awaitable[None] | None"]


class EventBus:
    def __init__(self) -> None:
        self._handlers: dict[str, list[Handler]] = defaultdict(list)
        self._queues: dict[str, list[asyncio.Queue]] = defaultdict(list)

    def subscribe(self, topic: str, handler: Handler) -> None:
        """``topic`` may be ``"*"`` to receive everything."""
        self._handlers[topic].append(handler)

    def queue(self, topic: str, maxsize: int = 64) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=maxsize)
        self._queues[topic].append(q)
        return q

    def publish(self, topic: str, data: Any = None) -> None:
        for handler in self._handlers.get(topic, []) + self._handlers.get("*", []):
            try:
                result = handler(topic, data)
                if asyncio.iscoroutine(result):
                    task = asyncio.ensure_future(result)
                    task.add_done_callback(_log_task_error)
            except Exception:  # a broken subscriber must never kill a producer
                log.exception("event handler failed for %s", topic)
        for q in self._queues.get(topic, []):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            q.put_nowait(data)


def _log_task_error(task: asyncio.Task) -> None:
    if not task.cancelled() and task.exception():
        log.error("async event handler failed", exc_info=task.exception())

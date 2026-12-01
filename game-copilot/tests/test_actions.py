import asyncio

import pytest

from copilot.actions.console import ConsoleController
from copilot.actions.executor import ActionExecutor
from copilot.actions.input import DryRunBackend, InputController
from copilot.actions.schema import ActionError, parse_action, parse_actions
from copilot.events import EventBus

BIND = {"jump": "space", "forward": "w", "attack": "mouse1"}


def test_bindings_resolve_and_raw_keys_pass():
    assert parse_action({"type": "press", "key": "Jump"}, BIND).key == "space"
    assert parse_action({"type": "press", "key": "e"}, BIND).key == "e"
    assert parse_action({"type": "press", "key": "attack"}, BIND).key == "mouse1"


def test_unknown_key_rejected():
    with pytest.raises(ActionError):
        parse_action({"type": "press", "key": "rm -rf"}, BIND)


def test_values_are_clamped():
    a = parse_action({"type": "hold", "key": "forward", "seconds": 999}, BIND)
    assert a.seconds == 5.0
    m = parse_action({"type": "mouse", "dx": 99999, "dy": "x"}, BIND)
    assert m.dx == 2000 and m.dy == 0
    c = parse_action({"type": "click", "x": 3, "y": -1})
    assert (c.x, c.y) == (1.0, 0.0)


def test_parse_actions_is_lenient():
    acts, errs = parse_actions([{"type": "press", "key": "jump"}, {"type": "fly"}, "junk"], BIND)
    assert len(acts) == 1 and len(errs) == 2


def make_exec(enabled=True, console=None, console_on=False):
    bus = EventBus()
    be = DryRunBackend()
    inp = InputController({"enabled": enabled, "max_actions_per_second": 1000}, be)
    con = ConsoleController(inp, console, console_on)
    events = []
    bus.subscribe("*", lambda t, d: events.append((t, d)))
    return ActionExecutor(bus, inp, con), be, events


def test_control_off_blocks_input():
    ex, be, events = make_exec(enabled=False)
    asyncio.run(ex.run_one(parse_action({"type": "press", "key": "w"})))
    assert be.log == []
    assert events[0][0] == "action.blocked"


def test_press_and_hold_release_keys():
    ex, be, _ = make_exec()
    async def go():
        await ex.run_one(parse_action({"type": "press", "key": "space"}))
        await ex.run_one(parse_action({"type": "hold", "key": "w", "seconds": 0.05}))
    asyncio.run(go())
    assert be.log == [("down", "space"), ("up", "space"), ("down", "w"), ("up", "w")]
    assert ex.inp.held == set()


def test_cancel_releases_held_keys():
    ex, be, _ = make_exec()
    async def go():
        ex.submit(parse_actions([{"type": "hold", "key": "w", "seconds": 3}])[0])
        await asyncio.sleep(0.1)
        ex.cancel()
        await asyncio.sleep(0.05)
    asyncio.run(go())
    assert ("up", "w") in be.log and not ex.inp.held


CON = {"open_key": "`", "allow": [r"^player\.additem\b"], "block": [r"^tgm\b"]}


def test_console_safety():
    ex, be, _ = make_exec(console=CON, console_on=True)
    c = ex.console
    assert c.check("player.additem f 10")[0]
    assert not c.check("qqq")[0]                 # default block list
    assert not c.check("tgm")[0]                 # profile block list
    assert not c.check("coc riverwood")[0]       # not on allow list
    c.enabled = False
    assert not c.check("player.additem f 10")[0]


def test_console_types_command():
    ex, be, _ = make_exec(console=CON, console_on=True)
    asyncio.run(ex.run_one(parse_action({"type": "console", "command": "player.additem f 10"})))
    assert ("type", "player.additem f 10") in be.log
    assert be.log[0] == ("down", "`")

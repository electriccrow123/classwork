import asyncio
import json

from copilot.actions.console import ConsoleController
from copilot.actions.executor import ActionExecutor
from copilot.actions.input import DryRunBackend, InputController
from copilot.brain.agent import CompanionAgent, extract_json
from copilot.brain.backends import Backend
from copilot.events import EventBus
from copilot.games.profile import GameProfile, list_profiles, load_profile
from copilot.quests.manager import QuestManager


def test_extract_json_variants():
    assert extract_json('{"say":"hi"}') == {"say": "hi"}
    assert extract_json('```json\n{"say":"a {b}"}\n```') == {"say": "a {b}"}
    assert extract_json('Sure! {"say": "yo", "actions": []} thanks')["say"] == "yo"
    assert extract_json("just words") == {"say": "just words"}
    assert extract_json("") == {}


def test_all_profiles_load():
    names = list_profiles()
    assert {"generic", "bethesda", "minecraft", "demo_bridge"} <= set(names)
    for n in names:
        p = load_profile(n)
        assert p.modes and p.name


class FakeBackend(Backend):
    name = "fake"

    def __init__(self, reply):
        self.reply = reply
        self.calls = []

    async def chat(self, system, messages, images=None):
        self.calls.append((system, messages, images))
        return json.dumps(self.reply)


def build(reply, mode="shared", control=True, tmp=None):
    bus = EventBus()
    be = DryRunBackend()
    inp = InputController({"enabled": control, "max_actions_per_second": 1000}, be)
    prof = GameProfile(name="Test", modes=["shared", "advisor", "director"], bindings={"jump": "space"},
                       console={"open_key": "`"})
    con = ConsoleController(inp, prof.console, True)
    ex = ActionExecutor(bus, inp, con)
    brain = FakeBackend(reply)
    agent = CompanionAgent(bus, {"min_think_interval": 0}, {"name": "Claude"}, brain, prof,
                           QuestManager(tmp / "q.json" if tmp else None), ex)
    agent.mode = mode
    said = []
    bus.subscribe("companion.say", lambda t, d: said.append(d["text"]))
    return agent, brain, be, said, bus


def test_user_chat_triggers_think_speech_and_actions(tmp_path):
    reply = {"say": "On it!", "actions": [{"type": "press", "key": "jump"}]}
    agent, brain, be, said, bus = build(reply, tmp=tmp_path)

    async def go():
        await agent.start()
        bus.publish("user.chat", {"text": "jump!"})
        await asyncio.sleep(0.4)
        await agent.stop()

    asyncio.run(go())
    assert said == ["On it!"]
    assert ("down", "space") in be.log
    system, messages, _ = brain.calls[0]
    assert "Test" in system and 'Player typed: "jump!"' in messages[-1]["content"]


def test_advisor_mode_never_presses_keys(tmp_path):
    agent, brain, be, said, bus = build({"say": "x", "actions": [{"type": "press", "key": "jump"}]},
                                        mode="advisor", tmp=tmp_path)
    asyncio.run(agent.think([]))
    asyncio.run(asyncio.sleep(0.1))
    assert be.log == []


def test_quest_creation_runs_setup_commands(tmp_path):
    reply = {"say": "Quest time", "quest": {"new": {"title": "Q", "objectives": ["a"],
                                                    "setup_commands": ["player.additem f 1"]}}}
    agent, brain, be, said, bus = build(reply, mode="director", tmp=tmp_path)

    async def go():
        await agent.think([])
        await asyncio.sleep(1.5)

    asyncio.run(go())
    assert agent.quests.active.title == "Q"
    assert ("type", "player.additem f 1") in be.log


def test_stop_word_is_a_reflex(tmp_path):
    agent, brain, be, said, bus = build({"say": ""}, tmp=tmp_path)

    async def go():
        bus.publish("user.chat", {"text": "STOP!"})
    asyncio.run(go())
    assert said == ["Stopping!"]

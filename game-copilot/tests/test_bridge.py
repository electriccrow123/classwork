import asyncio
import sys
from pathlib import Path

from aiohttp import web

from copilot.events import EventBus
from copilot.games.adapters import WebSocketBridge

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "examples"))
import demo_bridge_game  # noqa: E402


def test_bridge_roundtrip_with_demo_game():
    async def go():
        runner = web.AppRunner(demo_bridge_game.make_app())
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        port = site._server.sockets[0].getsockname()[1]
        bus = EventBus()
        br = WebSocketBridge(bus, f"ws://127.0.0.1:{port}/bridge")
        await br.start()
        for _ in range(50):
            if br.connected and br.commands and br.state:
                break
            await asyncio.sleep(0.1)
        assert br.connected and br.supports_console
        assert "follow_player" in br.commands_help()
        assert "Sparrow" in br.state_summary()
        assert await br.send("follow_player") == "ok"
        assert "spawned 2 slime" == await br.send("console", {"command": "spawn slime 2"})
        try:
            await br.send("fly")
            raise AssertionError("should fail")
        except RuntimeError as e:
            assert "unknown command" in str(e)
        await br.stop()
        await runner.cleanup()

    asyncio.run(go())

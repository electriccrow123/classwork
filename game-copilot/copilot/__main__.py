"""Entry point:  python -m copilot [--config config.yaml] [--profile skyrim] [--browser]"""
from __future__ import annotations

import argparse
import asyncio
import logging
import signal
import threading
from pathlib import Path

from .app import CopilotApp
from .config import load_config
from .ui.window import have_webview, open_browser, run_window


def parse_args(argv=None):
    p = argparse.ArgumentParser(prog="copilot", description="AI co-player for single-player games")
    p.add_argument("--config", default="config.yaml", help="YAML config file (optional)")
    p.add_argument("--profile", help="game profile name from profiles/ (overrides config)")
    p.add_argument("--backend", help="brain backend: ollama | openai_compat | anthropic | scripted")
    p.add_argument("--model", help="model name for the backend")
    p.add_argument("--browser", action="store_true", help="open in your browser instead of a window")
    p.add_argument("--headless", action="store_true", help="do not open any window")
    p.add_argument("--dry-run", action="store_true", help="never press real keys; log them instead")
    p.add_argument("-v", "--verbose", action="store_true")
    return p.parse_args(argv)


def main(argv=None) -> None:
    args = parse_args(argv)
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    cfg = load_config(args.config)
    if args.profile:
        cfg["game"]["profile"] = args.profile
    if args.backend:
        cfg["brain"]["backend"] = args.backend
    if args.model:
        cfg["brain"]["model"] = args.model
    if args.dry_run:
        cfg["control"]["backend"] = "dryrun"

    data_dir = Path(args.config).resolve().parent
    use_window = cfg["ui"].get("open_window", True) and not args.browser and not args.headless and have_webview()

    loop = asyncio.new_event_loop()
    app = CopilotApp(cfg, data_dir)
    stop = threading.Event()

    async def runner():
        await app.start()
        if not use_window and not args.headless:
            open_browser(app.ui.url)
        print(f"\n  Game Copilot running at {app.ui.url}  (Ctrl+C to quit, "
              f"{cfg['control'].get('panic_key', 'f12').upper()} = panic stop)\n")
        while not stop.is_set():
            await asyncio.sleep(0.2)
        await app.stop()

    if use_window:
        # the native window needs the main thread; the app runs in a worker thread
        t = threading.Thread(target=lambda: loop.run_until_complete(runner()), daemon=True)
        t.start()
        run_window(app.ui.url, f"{cfg['companion'].get('name', 'Claude')} - Game Copilot")
        stop.set()
        t.join(timeout=5)
    else:
        try:
            loop.add_signal_handler(signal.SIGINT, stop.set)
        except (NotImplementedError, RuntimeError):
            pass  # Windows: KeyboardInterrupt below handles it
        try:
            loop.run_until_complete(runner())
        except KeyboardInterrupt:
            stop.set()
            loop.run_until_complete(app.stop())


if __name__ == "__main__":
    main()

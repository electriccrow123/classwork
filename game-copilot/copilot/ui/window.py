"""Open the UI as its own desktop window (pywebview) or fall back to the browser."""
from __future__ import annotations

import logging
import webbrowser

log = logging.getLogger(__name__)


def have_webview() -> bool:
    try:
        import webview  # noqa: F401
        return True
    except Exception:
        return False


def run_window(url: str, title: str = "Game Copilot") -> None:
    """Blocks until the window is closed. Must run on the main thread."""
    import webview

    webview.create_window(title, url, width=460, height=820, on_top=False, resizable=True)
    # mic/camera stay in Python, so the webview needs no media permissions
    webview.start()


def open_browser(url: str) -> None:
    try:
        webbrowser.open(url)
    except Exception as e:
        log.info("could not open browser: %s", e)

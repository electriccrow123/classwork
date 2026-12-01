from PIL import Image

from copilot.events import EventBus
from copilot.perception.screen import ScreenWatcher


def solid(color, size=(320, 180)):
    return Image.new("RGB", size, color)


def test_scene_change_detection_and_filmstrip():
    bus = EventBus()
    events = []
    bus.subscribe("screen.change", lambda t, d: events.append(d))
    w = ScreenWatcher(bus, {"change_threshold": 0.06, "filmstrip_frames": 3, "max_side": 256})
    assert w.process(solid((10, 10, 10)), 1.0)        # first frame is a keyframe
    assert not w.process(solid((12, 12, 12)), 1.25)   # tiny change ignored
    img = solid((10, 10, 10))
    img.paste((250, 250, 250), (0, 0, 160, 90))       # top-left lights up
    assert w.process(img, 1.5)
    assert events[-1]["region"] == "top-left"
    assert 0.2 < events[-1]["change"] < 0.3
    strip = w.filmstrip()
    assert strip[:2] == b"\xff\xd8"                    # JPEG
    out = Image.open(__import__("io").BytesIO(strip))
    assert max(out.size) <= 256 + 200
    assert "Screen is" in w.summary()

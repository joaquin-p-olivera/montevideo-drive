"""Exercise the actual road downloader with no sockets or real waits."""

import io
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import call, patch
from urllib.error import URLError

import road_directions_sources as sources


class SourceLoggingTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(
            patch("socket.socket.connect", side_effect=AssertionError("offline"))
        )
        self.enterContext(
            patch("socket.getaddrinfo", side_effect=AssertionError("offline"))
        )
        self.open = self.enterContext(patch.object(sources, "urlopen"))
        self.clock = self.enterContext(patch.object(sources, "time"))
        self.clock.monotonic.side_effect = [1, 2.25, 4, 6, 9, 9.125]

    def test_timeout_names_source_and_preserves_last_exception(self):
        err = URLError(TimeoutError("private detail"))
        self.open.side_effect = err
        with (
            self.assertLogs(sources.LOG, "INFO") as log,
            self.assertRaises(URLError) as caught,
        ):
            sources.download(
                "https://user:secret@im.invalid/path?key=hidden",
                self.root / "streets.json",
            )
        self.assertIs(caught.exception, err)
        self.assertEqual(self.clock.sleep.call_args_list, [call(1), call(2)])
        self.assertEqual(
            [c.kwargs["timeout"] for c in self.open.call_args_list], [120] * 3
        )
        expected = []
        for attempt, elapsed in enumerate(("1.250", "2.000", "0.125"), 1):
            label = (
                f"Road download source=streets.json host=im.invalid attempt={attempt}/3"
            )
            expected.extend(
                [
                    label + " started",
                    label + f" failed elapsed={elapsed}s error=TimeoutError",
                ]
            )
        self.assertEqual([r.getMessage() for r in log.records], expected)

    def test_partial_then_complete(self):
        short, full = io.BytesIO(b"x"), io.BytesIO(b"xy")
        short.headers = full.headers = {"Content-Length": "2"}
        self.open.side_effect = [short, full]
        path = self.root / "uy.osm.pbf"
        with self.assertLogs(sources.LOG, "INFO") as log:
            sources.download("https://osm.invalid/region", path)
        self.assertEqual(path.read_bytes(), b"xy")
        self.clock.sleep.assert_called_once_with(1)
        self.assertIn("failed elapsed=1.250s error=OSError", log.output[1])
        self.assertIn(
            "source=uy.osm.pbf host=osm.invalid attempt=2/3 complete elapsed=2.000s",
            log.output[-1],
        )

    def test_distinguish_layers_on_same_host(self):
        self.open.side_effect = TimeoutError()
        for key in sources.KEYS:
            self.clock.monotonic.side_effect = range(6)
            with (
                self.assertLogs(sources.LOG, "WARNING") as log,
                self.assertRaises(TimeoutError),
            ):
                sources.download(sources.layer_url(key), self.root / (key + ".json"))
            self.assertIn(
                f"source={key}.json host=montevideo.gub.uy attempt=3/3", log.output[-1]
            )

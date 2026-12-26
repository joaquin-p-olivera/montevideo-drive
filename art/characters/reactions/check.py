"""Check the recorded clips, timing of the horn, deformed bounds and running data."""

import gzip
import json
import math
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "docs/art/characters/reactions"
run = json.loads(gzip.decompress((HERE / "run.json.gz").read_bytes()))
assert 3 < run["stride"] / run["seconds"] < 3.2
for name, track in run["tracks"].items():
    assert len(track) == 24
    assert all(
        len(v) == 7
        and abs(math.hypot(*v[:4]) - 1) < 1e-5
        and all(map(math.isfinite, v))
        for v in track
    ), name
bounds = json.loads((OUT / "clearance.json").read_text())
assert set(bounds) == {"sedan", "pass", "bus"}
for row in bounds.values():
    assert (
        row["minGap"] > 0.1
        and max(abs(row["minHeight"]), abs(row["maxHeight"])) < 0.001
    )

draws = json.loads((OUT / "draws.json").read_text())
shots = {
    "group": 45,
    "approach": 4,
    "horn": 3,
    "brake": 4,
    "dodge": 5,
    "recovery": 5,
    "crossing": 8,
    "pass": 6,
    "bus": 12,
}
assert draws.keys() == shots.keys()
for key, seconds in shots.items():
    assert len(draws[key]) == seconds and min(draws[key]) > 0
    file = OUT / f"{key}.mp4"
    raw = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-count_frames",
            "-show_entries",
            "stream=codec_name,width,height,duration,nb_read_frames",
            "-of",
            "json",
            str(file),
        ]
    )
    streams = json.loads(raw)["streams"]
    v = streams[0]
    assert (v["codec_name"], v["width"], v["height"]) == ("h264", 800, 486)
    assert (
        float(v["duration"]) == seconds and int(v["nb_read_frames"]) == seconds * 20
    ), key
    if key in ("group", "approach", "horn"):
        assert streams[1]["codec_name"] == "aac"
        audio = subprocess.check_output(
            [
                "ffmpeg",
                "-v",
                "error",
                "-i",
                str(file),
                "-vn",
                "-ar",
                "8000",
                "-ac",
                "1",
                "-f",
                "u8",
                "-",
            ]
        )
        active = [i / 8000 for i, x in enumerate(audio) if abs(x - 128) > 4]
        expected = 0.9 if key == "horn" else 3.3
        assert (
            abs(active[0] - expected) < 0.025
            and abs(active[-1] - expected - 0.32) < 0.045
        ), key
    else:
        assert len(streams) == 1
    print(key, seconds, v["nb_read_frames"], min(draws[key]), max(draws[key]))

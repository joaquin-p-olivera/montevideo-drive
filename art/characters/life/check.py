"""Check the recorded evidence and decoded frame counts without launching the viewer."""

import gzip
import json
import math
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[2] / "docs/art/characters/life"
clips = json.loads(gzip.decompress((HERE / "upper.json.gz").read_bytes()))
assert set(clips) == {
    name.split(".")[0] for name in json.loads((HERE / "clips.json").read_text())
}
for name, clip in clips.items():
    assert clip["fps"] == 30, (name, clip["fps"])
    for bone, track in clip["tracks"].items():
        assert len(track) in (1, clip["last"] + 1)
        assert all(len(q) == 4 and abs(math.hypot(*q) - 1) < 1e-5 for q in track), (
            name,
            bone,
        )

envelopes = json.loads((OUT / "envelopes.json").read_text())
assert set(envelopes) == {"stop", "mate", "watch", "bags"}
for shot, (width, depth, top, bottom) in envelopes.items():
    assert (
        0 < width <= 1
        and 0 < depth <= (1.5 if shot == "bags" else 1)
        and 0 < top <= 2
        and abs(bottom) < 0.001
    ), shot

evidence = json.loads((OUT / "budget.json").read_text())
assert [sample[0] for sample in evidence["group"]] == list(range(30))
assert len(evidence["triangles"]) == 8
assert all(a <= 500 and b <= 150 for a, b in evidence["triangles"])
# Six independent prop meshes, each with a color and a shadow pass.
for t, off, on, triangles in evidence["group"]:
    assert 0 <= on - off <= 12 and 0 <= triangles <= sum(
        a for a, _ in evidence["triangles"]
    ), t
for shot, seconds in {
    "group": 30,
    "mate": 7,
    "phone": 4,
    "stop": 5,
    "talk": 7,
    "watch": 5,
    "pair": 5,
    "crossing": 6,
    "bags": 4,
}.items():
    raw = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-count_frames",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height,duration,nb_read_frames,codec_name",
            "-of",
            "json",
            str(OUT / f"{shot}.mp4"),
        ]
    )
    stream = json.loads(raw)["streams"][0]
    assert (stream["width"], stream["height"], stream["codec_name"]) == (
        800,
        486,
        "h264",
    )
    assert (
        float(stream["duration"]) == seconds
        and int(stream["nb_read_frames"]) == seconds * 20
    ), shot
    print(shot, seconds, stream["nb_read_frames"])

"""Check each captured stream against its per-frame game trace."""

import itertools
import json
import subprocess
from pathlib import Path

out = Path(__file__).resolve().parents[3] / "docs/art/characters/live"
for clip, seconds in [("horn", 3), ("traffic", 4), ("drive", 4)]:
    stream = json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-count_frames",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=width,height,nb_read_frames,duration,codec_name",
                "-of",
                "json",
                str(out / f"{clip}.mp4"),
            ]
        )
    )["streams"][0]
    rows = json.loads((out / f"{clip}.json").read_text())
    assert (stream["width"], stream["height"], stream["codec_name"]) == (
        640,
        360,
        "h264",
    )
    assert (
        int(stream["nb_read_frames"]) == len(rows) == seconds * 20
        and float(stream["duration"]) == seconds
    )
    assert all(r["people"] == 200 and r["cars"] == 100 and r["rigs"] > 0 for r in rows)
    assert all(
        abs(b["time"] - a["time"] - 1 / 20) < 1e-5 for a, b in itertools.pairwise(rows)
    )
    if clip == "horn":
        assert (
            max(abs(b["turn"] - a["turn"]) * 20 for a, b in itertools.pairwise(rows))
            <= 2.301
        )
        assert max(abs(a["turn"]) for a in rows) < 0.86
        assert all(r["startle"] == 0 for r in rows[:15])
        assert any(
            r.get("actor") == "player" and r["reason"] == "horn" and r["startle"] > 0.6
            for r in rows
        )
        assert rows[-1]["startle"] == 0
    if clip == "traffic":
        assert all(abs(r["v"]) < 0.05 for r in rows)
        assert any(r.get("actor") == "traffic" and r["startle"] > 0.1 for r in rows)
    if clip == "drive":
        assert any(r["braking"] for r in rows)
        assert any(
            r.get("actor") == "player" and r["reason"] == "brake" and r["startle"] > 0.5
            for r in rows
        )
    print(
        clip,
        len(rows),
        sorted({r["reason"] for r in rows}),
        max(r["startle"] for r in rows),
    )
    # Keep a decoded frame of the strongest response alongside the trace.
    peak = max(
        range(len(rows)), key=lambda i: rows[i]["startle"] + 0.1 * abs(rows[i]["turn"])
    )
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-i",
            str(out / f"{clip}.mp4"),
            "-vf",
            f"select=eq(n\\,{peak})",
            "-frames:v",
            "1",
            "-q:v",
            "2",
            str(out / f"{clip}.jpg"),
        ],
        check=True,
    )

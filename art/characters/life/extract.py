"""Extract upper body rotations from pinned Microsoft Rocketbox clips in Blender."""

import gzip
import json
import runpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
rb = runpy.run_path(str(HERE.parents[2] / "web/tools/babylon/rocketbox.py"))
folder = Path(sys.argv[sys.argv.index("--") + 1])
sources = json.loads((HERE / "clips.json").read_text())
rb["SOURCES"].update(sources)
rb["check"](folder, sources)
clips = {}
for name in sources:
    rig = rb["load"](folder / name)
    scene = rb["bpy"].context.scene
    start, end = map(int, rig.animation_data.action.frame_range)
    tracks = {
        b.name: []
        for b in rig.data.bones
        if b.parent and not any(x in b.name for x in ["Thigh", "Foot", "Toe", "Calf"])
    }
    for f in range(start, end + 1):
        scene.frame_set(f)
        for key, values in tracks.items():
            bone = rig.pose.bones[key]
            q = rb["rotation"](bone.parent.matrix.inverted() @ bone.matrix)
            values.append([round(float(n), 6) for n in q])
    for key, values in tracks.items():
        if all(
            max(abs(a - b) for a, b in zip(v, values[0], strict=True)) < 0.0001
            for v in values
        ):
            tracks[key] = values[:1]
    clips[name.split(".")[0]] = {
        "fps": scene.render.fps,
        "last": end - start,
        "tracks": tracks,
    }
(HERE / "upper.json.gz").write_bytes(
    gzip.compress(json.dumps(clips, separators=(",", ":")).encode(), mtime=0)
)

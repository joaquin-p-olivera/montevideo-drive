"""Extract a full running cycle from pinned Microsoft Rocketbox clips in Blender."""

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
rig = rb["load"](folder / next(iter(sources)))
scene = rb["bpy"].context.scene
start, end = map(int, rig.animation_data.action.frame_range)
parents = {b.name: b.parent.name if b.parent else None for b in rig.data.bones}
tracks = {k: [] for k in parents if not k.endswith("Nub")}
for frame in range(start, end + 1):
    scene.frame_set(frame)
    world = {
        k: rb["Y_UP"] @ rig.matrix_world @ rig.pose.bones[k].matrix @ rb["METRES"]
        for k in parents
    }
    delta = (
        rb["Y_UP"]
        @ rb["bpy"].data.objects["MotionExtractionHelper"].matrix_world.translation
    )
    if frame == start:
        initial = delta.copy()
    for k, m in zip(parents, rb["relative"](world, parents), strict=True):
        if k not in tracks:
            continue
        if not parents[k]:
            m.translation -= delta
        tracks[k].append(
            [round(float(x), 6) for x in [*rb["rotation"](m), *m.translation]]
        )
data = {
    "stride": (delta - initial).length,
    "seconds": (end - start) / scene.render.fps,
    "tracks": tracks,
}
(HERE / "run.json.gz").write_bytes(
    gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
)

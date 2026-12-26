"""Build six additional shared bodies with the project's pinned converter."""

import json
import runpy
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
source = Path(sys.argv[sys.argv.index("--") + 1])
rb = runpy.run_path(str(HERE.parents[2] / "web/tools/babylon/rocketbox.py"))
actor_type = rb["Actor"]
options = sys.argv[sys.argv.index("--") + 2 :]
manifest = Path(options[0]) if options else HERE / "sources.json"
output = Path(options[1]) if options else HERE
output.mkdir(parents=True, exist_ok=True)
actor_type.save.__globals__["OUT"] = output


def opaque(actor, prefix):
    """Two short-haired avatars have no opacity map or hair primitive."""

    def texture(name, size, *options):
        raw = subprocess.check_output(
            [
                "convert",
                str(source / f"{prefix}_{name}.tga"),
                "-resize",
                f"{size}x",
                *options,
                "-strip",
                "-sampling-factor",
                "4:4:4",
                "-quality",
                "92",
                "jpg:-",
            ]
        )
        i = len(actor.data["images"])
        actor.data["images"].append(
            {"name": name, "bufferView": actor.add(raw), "mimeType": "image/jpeg"}
        )
        actor.data["textures"].append({"source": i})
        return {"index": i}

    for part in ["body", "head"]:
        rough = texture(
            part + "_specular",
            512,
            "-colorspace",
            "Gray",
            "-negate",
            "-level",
            "65%,108%",
        )
        base = texture(part + "_color", 1536 if part == "body" else 1024)
        bump = texture(part + "_normal", 1024, "-channel", "G", "-negate", "+channel")
        actor.data["materials"].append(
            {
                "name": part,
                "normalTexture": bump,
                "pbrMetallicRoughness": {
                    "baseColorTexture": base,
                    "metallicFactor": 0,
                    "metallicRoughnessTexture": rough,
                },
            }
        )


for key, model in json.loads(manifest.read_text()).items():
    if options[2:] and key not in options[2:]:
        continue
    print("Converting", key, flush=True)
    clips = {label: key[0] + file[1:] for label, file in rb["CLIPS"].items()}
    rb["SOURCES"].update(model["files"])
    rb["check"](source, [*model["files"], *clips.values()])
    actor = actor_type(source / model["fbx"])
    assert len(actor.parents) == 80
    if len(actor.data["meshes"][0]["primitives"]) == 2:
        opaque(actor, model["prefix"])
    else:
        actor.materials(source, model["prefix"])
    for label, file in clips.items():
        actor.motion(label, source / file)
    actor.save(key + ".glb")

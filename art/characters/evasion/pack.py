"""Subset the existing MIT Rocketbox run for the two live rigs."""
import gzip
import json
import re
from pathlib import Path

here = Path(__file__).resolve().parent
clip = json.loads(gzip.decompress((here.parent / "reactions/run.json.gz").read_bytes()))
out = here.parents[2] / "web/src/babylon/running.json"
clip["tracks"] = {
    name: [key if name.endswith("Pelvis") else key[:4] for key in keys]
    for name, keys in clip["tracks"].items()
    if re.fullmatch(r"Bip01 (Pelvis|Spine[12]?|Neck|Head|[RL] (Clavicle|UpperArm|Forearm|Hand|Thigh|Calf|Foot|Toe0))", name)
}
out.write_text(json.dumps(clip, separators=(",", ":")) + "\n")

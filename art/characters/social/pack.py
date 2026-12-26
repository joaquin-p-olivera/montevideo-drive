"""Resample upper-body Rocketbox gestures from the MIT life archive."""
import gzip
import json
import re
from pathlib import Path

here = Path(__file__).resolve().parent
source = json.loads(gzip.decompress((here.parent / "life/upper.json.gz").read_bytes()))
clips = {}
for key, name, start in [
    ("commuter", "m_gestic_talk_relaxed_01", 135),
    ("resident", "f_gestic_talk_neutral_01", 179),
]:
    clips[key] = {
        bone: [[round(x, 4) for x in q] for q in frames[start:start + 151:5]]
        for bone, frames in source[name]["tracks"].items()
        if re.fullmatch(r"Bip01 (Spine[12]?|[RL] (Clavicle|UpperArm|Forearm|Hand))", bone)
        and len(frames) > start + 150
    }
clips["grip"] = {
    bone: frames[min(90,len(frames)-1)]
    for bone, frames in source["m_drink_drinking"]["tracks"].items()
    if re.fullmatch(r"Bip01 R Finger[0-9]+", bone)
}
(here.parents[2] / "web/src/babylon/social-clips.json").write_text(
    json.dumps(clips, separators=(",", ":")) + "\n"
)

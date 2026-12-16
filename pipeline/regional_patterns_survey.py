"""Measure openings and masonry colors without using the evaluation labels."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import logging
from pathlib import Path

import numpy as np
from PIL import Image

from regional_facade_ai_local import REFERENCE, homography, load_photo, project
from regional_facade_ai_model import Detector, MIN_SCORE, PROMPTS, REVISION
from regional_patterns_match import matches
from regional_world import digest, encoded, read, require

EXTRA = REFERENCE.with_name("montevideo_panels.json")


def panels():
    return read(REFERENCE) + read(EXTRA)


def inputs():
    # Keep targets out of the detector, including the signature used for replay.
    return [{k: v for k, v in p.items() if k != "boxes"} for p in panels()]


def detect(sample, image, checksum, detector):
    matrix = homography(sample["size"], sample["corners"])
    inverse = np.linalg.inv(matrix)
    panel = image.transform(sample["size"], Image.Transform.PERSPECTIVE, matrix.ravel()[:8],
                            Image.Resampling.BILINEAR)
    width, height = sample["size"]
    valid = np.ones((height, width), dtype=bool)
    boxes = []
    for mode, photo in (("full", image), ("crop", panel)):
        for kind, score, bounds in detector(np.asarray(photo)):
            x, y, r, b = bounds
            if mode == "full":
                # Midpoints reduce the inflation of axis-aligned boxes on oblique views.
                mid = [(x, (y+b)/2), ((x+r)/2, y), (r, (y+b)/2), ((x+r)/2, b)]
                points = project(inverse, mid)
                x, y, r, b = points[0, 0], points[1, 1], points[2, 0], points[3, 1]
            if not (x < r and y < b and 0 < x+r < 2*width and 0 < y+b < 2*height):
                continue
            left, top, right, bottom = max(0, x), max(0, y), min(r, width), min(b, height)
            if (right-left)*(bottom-top) < .7*(r-x)*(b-y):
                continue
            valid[int(top):int(np.ceil(bottom)), int(left):int(np.ceil(right))] = False
            boxes.append({"kind": kind, "score": round(float(score), 4), "view": mode,
                          "xyxy": [round(float(v), 2) for v in (left, top, right, bottom)]})
    # Reject deep shadows and clipped highlights. This is an apparent color under
    # unknown exposure, not a measured albedo or a material classification.
    rgb = np.asarray(panel)
    light = rgb @ [.2126, .7152, .0722]
    pixels = rgb[valid & (light > 50) & (light < 236)]
    color = np.median(pixels, axis=0) / 255 if len(pixels) >= 100 else None
    return {"file": sample["file"], "sha256": checksum, "size": sample["size"],
            "tintSRGB": None if color is None else color.round(3).tolist(), "detections": boxes,
            "matches": matches(rgb, boxes)}


def survey(samples, detector, fetch=load_photo):
    records = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        for sample, (photo, checksum) in zip(samples, pool.map(fetch, samples)):
            require(checksum in (sample["sha256"], sample.get("alternateSha256")), "Unexpected image")
            records.append(detect(sample, photo, checksum, detector))
            logging.info("Surveyed panel %d of %d", len(records), len(samples))
    report = {"method": "panel-survey-v1", "inputRevision": digest(encoded(samples)),
              "modelRevision": REVISION, "prompts": PROMPTS, "minScore": MIN_SCORE, "records": records}
    report["revision"] = digest(encoded(report))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = survey(inputs(), Detector(args.model))
    with args.out.open("xb") as output:
        output.write(encoded(result))

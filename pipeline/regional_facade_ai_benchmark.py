"""Offline detection benchmark on manually annotated CMP facade photographs."""
import argparse
from collections import Counter, defaultdict
from io import BytesIO
import logging
from pathlib import Path
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import numpy as np
from PIL import Image

from regional_facade_ai import iou
from regional_facade_ai_model import Detector, REVISION
from regional_world import digest, encoded, require

BASE_SHA = "5cff59b2156dad44e00777ee43960357b44c1522bd2f8701e52bc6026305a29a"
CLASSES = {"window": "window", "balcony": "balcony", "door": "door", "shop": "shopfront"}


def annotations(xml, width, height):
    """CMP provides a sequence of objects with normalized opposite corners."""
    result = defaultdict(list)
    for obj in ET.fromstring(b"<objects>" + xml + b"</objects>"):
        kind = CLASSES.get(obj.findtext("labelname").strip())
        if kind:
            # CMP x indexes rows and y indexes columns (see the companion label masks).
            x, right = sorted(float(v.text)*width for v in obj.findall("points/y"))
            y, bottom = sorted(float(v.text)*height for v in obj.findall("points/x"))
            require(right > x and bottom > y, "Degenerate label")
            result[kind].append((x, y, right-x, bottom-y))
    return result


def compare(targets, predictions, classes=tuple(CLASSES.values())):
    """Per-image, score-ordered, single-use matches at IoU >= 0.5."""
    counts = {kind: Counter(tp=0, fp=0, fn=len(targets.get(kind, []))) for kind in classes}
    remaining = {kind: list(boxes) for kind, boxes in targets.items()}
    for kind, _, (x, y, right, bottom) in sorted(predictions, key=lambda p: -p[1]):
        if kind not in counts:
            continue
        boxes = remaining.get(kind, [])
        overlaps = [iou((x, y, right-x, bottom-y), box) for box in boxes]
        if overlaps and max(overlaps) >= .5:
            boxes.pop(overlaps.index(max(overlaps)))
            counts[kind]["tp"] += 1
            counts[kind]["fn"] -= 1
        else:
            counts[kind]["fp"] += 1
    return counts


def evaluate(archive, detector, split):
    require(digest(archive.read_bytes()) == BASE_SHA, "Unexpected CMP base archive")
    # Uniform stride through the base set, separated from the development sample.
    sample = list(range(1, 379, 32) if split == "dev" else range(5, 379, 8))
    totals = defaultdict(Counter)
    with ZipFile(archive) as db:
        for index in sample:
            path = f"base/cmp_b{index:04d}"
            with Image.open(BytesIO(db.read(path+".jpg"))) as photo:
                labels = annotations(db.read(path+".xml"), *photo.size)
                predictions = detector(np.asarray(photo.convert("RGB")))
            for kind, counts in compare(labels, predictions).items():
                totals[kind].update(counts)
    return {"dataset": BASE_SHA, "modelRevision": REVISION, "split": split, "images": sample,
            "counts": dict(totals), "iou": .5}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=["dev", "test"], default="test")
    for key in ("archive", "model", "out"):
        parser.add_argument("--"+key, type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = evaluate(args.archive, Detector(args.model), args.split)
    with args.out.open("xb") as stream:
        stream.write(encoded(result))
    logging.info("CMP benchmark on %d facades %s", len(result["images"]), result["counts"])

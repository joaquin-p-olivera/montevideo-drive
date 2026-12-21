"""Evaluate coarse facade families and localized details against real Montevideo panels."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import logging
from pathlib import Path

import numpy as np
from PIL import Image

import regional_architecture_model as clip
import regional_facade_ai_model as dino
from regional_campaign import atomic, seal
from regional_facade_ai_benchmark import compare
from regional_facade_ai_local import homography, load_photo, project
from regional_patterns_survey import panels
from regional_world import digest, encoded, read, require

LABELS = Path(__file__).with_name("reference")/"architecture_labels.json"
REPLAY = LABELS.with_name("architecture_predictions.json")


def catalog():
    labels = read(LABELS)
    items = [dict(p, family=labels["development"][p["file"]], split="development") for p in panels()]
    items.extend(dict(p, split="holdout") for p in labels["holdout"])
    require(len({p["file"] for p in items}) == len({p["sha256"] for p in items}) == len(items),
            "Duplicate benchmark image")
    return items


def crop(sample, photo):
    if "rectPx" in sample:
        x, y, r, b = sample["rectPx"]
        require(0 <= x < r <= photo.width and 0 <= y < b <= photo.height, "Invalid control crop")
        return photo.crop((x,y,r,b))
    matrix = homography(sample["size"], sample["corners"])
    return photo.transform(sample["size"], Image.Transform.PERSPECTIVE, matrix.ravel()[:8],
                           Image.Resampling.BILINEAR)


def configuration():
    return dict(clip=clip.REVISION, prompts=clip.PROMPTS, model=dino.REVISION,
                detector=dino.PROMPTS, thresholds=dino.MIN_SCORE, minGap=clip.MIN_GAP)


def infer(samples, classifier, detector, fetch=load_photo):
    records = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        for sample, (image, sha) in zip(samples, pool.map(fetch, samples)):
            require(sha in (sample["sha256"], sample.get("alternateSha256")) and sha, "Unexpected image")
            pixels = np.asarray(crop(sample, image))
            result = dict(file=sample["file"], sha256=sha, classification=classifier(pixels))
            if "size" in sample:
                result["detections"] = [[kind, round(float(score), 5), [round(float(x), 3) for x in bounds]]
                                        for kind, score, bounds in detector(pixels)]
            records.append(result)
            logging.info("Scored %d/%d panels", len(records), len(samples))
    return seal(dict(kind="architecture-evaluation", inputs=digest(encoded(samples)),
                     configuration=configuration(), records=records))


def unlabeled():
    return [{k:v for k,v in p.items() if k not in ("family", "boxes", "split")} for p in catalog()]


def projected_boxes(sample, detections):
    # Compare to the existing annotations in the original pixel frame.
    matrix = homography(sample["size"], sample["corners"])
    predictions = []
    for kind, score, (x, y, r, b) in detections:
        require(kind in dino.PROMPTS and 0 <= score <= 1, "Invalid detail")
        quad = project(matrix, [(x,y), (r,y), (r,b), (x,b)])
        predictions.append((kind, score, [*quad.min(axis=0), *quad.max(axis=0)]))
    targets = {key: [(x,y,r-x,b-y) for x,y,r,b in boxes] for key, boxes in sample["boxes"].items()}
    return targets, predictions


def details(sample, detections):
    targets, predictions = projected_boxes(sample, detections)
    return compare(targets, predictions, classes=dino.PROMPTS)


def evaluate(report):
    require(report["kind"] == "architecture-evaluation"
            and report["revision"] == digest(encoded({k:v for k,v in report.items() if k != "revision"}))
            and report["inputs"] == digest(encoded(unlabeled()))
            and encoded(report["configuration"]) == encoded(configuration()), "Stale evaluation")
    totals = defaultdict(Counter)
    objects = defaultdict(Counter)
    results = []
    for sample, row in zip(catalog(), report["records"], strict=True):
        require(sample["file"] == row["file"] and row["sha256"]
                and row["sha256"] in (sample["sha256"], sample.get("alternateSha256")), "Image mismatch")
        pred = row["classification"]
        require(pred == clip.rank(pred["scores"]), "Inconsistent ranking")
        target = sample["family"]
        counts = totals[sample["split"]]
        counts["photos"] += 1
        counts["firstCorrect"] += pred["first"] == target
        counts["proposals"] += pred["family"] is not None
        counts["correctProposals"] += pred["family"] == target
        results.append(dict(file=sample["file"], split=sample["split"], expected=target,
                            first=pred["first"], proposed=pred["family"], gap=pred["gap"]))
        if "boxes" in sample:
            for kind, scores in details(sample, row["detections"]).items():
                objects[kind].update(scores)
    return dict(revision=report["revision"], labels=digest(encoded(catalog())), families=totals,
                detailIoU=.5, details=objects, panels=results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--clip", type=Path)
    parser.add_argument("--dino", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    require(bool(args.clip) == bool(args.dino) and not args.out.exists(), "Supply both models or neither and a new output")
    report = infer(unlabeled(), clip.Classifier(args.clip), dino.Detector(args.dino)) if args.clip else read(REPLAY)
    result = evaluate(report)
    atomic(args.out/"predictions.json", report)
    atomic(args.out/"metrics.json", result)
    logging.info("Image evaluation %s %s", result["families"], result["details"])

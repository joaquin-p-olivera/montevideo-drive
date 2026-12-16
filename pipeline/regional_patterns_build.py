"""Replay a pinned panel survey to detached PBR assets and score them in source pixels."""
import argparse
from collections import Counter, defaultdict
import logging
from pathlib import Path
import tempfile

from regional_facade_ai_benchmark import compare
from regional_facade_ai_local import homography, project
from regional_facade_ai_model import PROMPTS
from regional_patterns import validate
import regional_patterns_review as review
from regional_patterns_layout import layout
from regional_patterns_mesh import export
from regional_patterns_survey import inputs, panels
from regional_world import digest, encoded, read, require

SURVEY = Path(__file__).parent/"reference/montevideo_pattern_survey.json"


def projections(wall):
    scale = wall["metresPerPixel"]
    height = wall["sizeM"][1]

    def pixels(x, y, w, h):
        return [x/scale, (height-y-h)/scale, (x+w)/scale, (height-y)/scale]

    for op in wall["openings"]:
        yield op["kind"], pixels(*op["rectM"])
    for rail in wall["balconies"]:
        yield "balcony", pixels(rail["x"], rail["level"]-.15, rail["span"], 1.198)


def evaluate(records, generated, samples, cards=None, group=None):
    totals = {}
    for name in ("full", "built"):
        counts = defaultdict(Counter)
        for source, rec in zip(samples, records, strict=True):
            matrix = homography(source["size"], source["corners"])
            truth = {k: [(x, y, r-x, b-y) for x, y, r, b in boxes] for k, boxes in source["boxes"].items()}
            if name == "full":
                proposals = [(hit["kind"], hit["score"], hit["xyxy"]) for hit in rec["detections"]
                             if hit["view"] == "full"]
            else:
                wall = generated.get(rec["file"])
                proposals = [(k, 1., box) for k, box in projections(wall)] if wall else []
            predictions = []
            for kind, score, (x, y, r, b) in proposals:
                corners = project(matrix, [(x, y), (r, y), (r, b), (x, b)])
                box = [*corners.min(axis=0), *corners.max(axis=0)]
                predictions.append((kind, score, box))
            if name == "built" and cards is not None:
                cards.append(review.card(source, group, truth, predictions, len(cards)+1))
            for kind, result in compare(truth, predictions, classes=PROMPTS).items():
                counts[kind].update(result)
        totals[name] = dict(counts)
    return totals


def scores(records, walls, samples, cards):
    # The first fourteen panels were used to adjust the rules. Hold the final five apart.
    result = {}
    for name, subset in (("development", slice(14)), ("test", slice(14, None))):
        group = records[subset]
        without_templates = {r["file"]: layout(dict(r, matches=[]), "baseline") for r in group}
        totals = evaluate(group, walls, samples[subset], cards, name)
        totals["withoutTemplates"] = evaluate(group, without_templates, samples[subset])["built"]
        result[name] = {"files": [r["file"] for r in group],
                        "generated": sum(r["file"] in walls for r in group), **totals}
    return result


def build(report, out):
    validate(report, inputs())
    require(not out.exists(), "Choose a new output folder")
    walls, skipped = {}, []
    offset = 0.
    for record in report["records"]:
        key = record["file"]
        wall = layout(record, digest(key.encode())[:16])
        if not wall:
            skipped.append(key)
            continue
        wall["baseLocal"][0] = round(offset, 3)
        # Virtual studio coordinates only. Expose corners for the existing Three.js LOD check.
        x = wall["baseLocal"][0]
        w, h = wall["sizeM"]
        wall["endpoints"] = [[x, 0.], [x+w, 0.]]
        wall["architecture"]["cutLocal"] = [[x, 0., 0.], [x+w, 0., 0.], [x+w, h, 0.], [x, h, 0.]]
        offset += w + 1
        walls[key] = wall
    require(walls, "No supported layouts")
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        folder = Path(tmp)/"output"
        folder.mkdir()
        tile = export(folder, list(walls.values()))
        cards = []
        manifest = {"kind": "unplaced-facade-inspection", "surveyRevision": report["revision"],
                    "axes": ["right", "up", "out"], "scale": "estimated", "skipped": skipped,
                    "labelRevision": digest(encoded(panels())), "tiles": [tile],
                    "scores": scores(report["records"], walls, panels(), cards)}
        html = review.HEADER + "\n".join(cards) + "</main></body></html>"
        (folder/"review.html").write_text(html, encoding="utf-8")
        manifest["reviewSHA256"] = digest(html.encode())
        manifest["revision"] = digest(encoded(manifest))
        (folder/"facades.json").write_bytes(encoded(manifest))
        folder.rename(out)
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--survey", type=Path, default=SURVEY)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = build(read(args.survey), args.out)
    for group, stats in result["scores"].items():
        logging.info("%s: %d/%d panels, built %s", group, stats["generated"], len(stats["files"]), stats["built"])

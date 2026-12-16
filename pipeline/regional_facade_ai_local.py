"""Compare raw and manually rectified detections on five labeled Montevideo facades."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import logging
from pathlib import Path
from urllib.request import Request, urlopen

import numpy as np
from PIL import Image

from regional_facade_ai_benchmark import compare
from regional_facade_ai_model import Detector, REVISION
from regional_world import digest, encoded, read, require

REFERENCE = Path(__file__).parent/"reference/ciudad_vieja_facades.json"


def load_photo(sample):
    url = sample["thumbnail"]
    require(url.startswith("https://upload.wikimedia.org/wikipedia/commons/thumb/"), "Unexpected source")
    request = Request(url, headers={"User-Agent": "MontevideoDriveFacadeResearch/1.0 (github.com/joaquin-p-olivera/montevideo-drive)"})
    with urlopen(request, timeout=30) as response:
        data = response.read(2_000_000)
    checksum = digest(data)
    # Wikimedia serves two reviewed encodings of Platea Sur (692 or 693 rows).
    require(checksum in (sample["sha256"], sample.get("alternateSha256")),
            "Changed thumbnail, review reference labels")
    with Image.open(BytesIO(data)) as photo:
        return photo.convert("RGB"), checksum


def homography(size, corners):
    """Map panel coordinates to their source image using four hand-marked corners."""
    w, h = size
    rows = []
    for (x, y), (u, v) in zip([(0, 0), (w, 0), (w, h), (0, h)], corners):
        rows.extend([[x, y, 1, 0, 0, 0, -x*u, -y*u], [0, 0, 0, x, y, 1, -x*v, -y*v]])
    fit = np.linalg.solve(rows, np.ravel(corners))
    return np.append(fit, 1).reshape(3, 3)


def project(matrix, points):
    homogeneous = np.column_stack([points, np.ones(len(points))]) @ matrix.T
    return homogeneous[:, :2]/homogeneous[:, 2:]


def score(sample, predictions, rectified):
    """Score in the original pixel frame. Restrict both modes to the same panel."""
    matrix = homography(sample["size"], sample["corners"])
    inverse = np.linalg.inv(matrix)
    mapped = []
    for kind, score, (x, y, r, b) in predictions:
        if rectified:
            quad = project(matrix, [(x, y), (r, y), (r, b), (x, b)])
            x, y = quad.min(axis=0)
            r, b = quad.max(axis=0)
        center = project(inverse, [((x+r)/2, (y+b)/2)])[0]
        if (center >= 0).all() and (center <= sample["size"]).all():
            mapped.append((kind, score, (x, y, r, b)))
    targets = {k: [(x, y, r-x, b-y) for x, y, r, b in boxes] for k, boxes in sample["boxes"].items()}
    return compare(targets, mapped, classes=("window", "door", "balcony", "condenser"))


def evaluate(samples, detector):
    totals = {mode: defaultdict(Counter) for mode in ("raw", "rectified")}
    with ThreadPoolExecutor(max_workers=3) as pool:
        photos = list(pool.map(load_photo, samples))
    for sample, (photo, _) in zip(samples, photos):
        matrix = homography(sample["size"], sample["corners"])
        panel = photo.transform(sample["size"], Image.Transform.PERSPECTIVE, matrix.ravel()[:8],
                                Image.Resampling.BILINEAR)
        for mode, image in [("raw", photo), ("rectified", panel)]:
            counts = score(sample, detector(np.asarray(image)), mode == "rectified")
            for kind, row in counts.items():
                totals[mode][kind].update(row)
    return {"modelRevision": REVISION, "reference": digest(encoded(samples)), "iou": .5,
            "inputDigests": [checksum for _, checksum in photos], "counts": totals}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO)
    result = evaluate(read(REFERENCE), Detector(args.model))
    with args.out.open("xb") as stream:
        stream.write(encoded(result))
    logging.info("Ciudad Vieja benchmark %s", result["counts"])

"""Run the actual checkpoint with the fixed #83 shutter and #90 equipment renders."""
from collections import Counter
from pathlib import Path
import sys

import numpy as np
from PIL import Image

from regional_facade_ai import iou
from regional_facade_ai_model import Detector
from regional_world import require


def check(model):
    detector = Detector(model)
    for name in ("details","finish"):
        path = Path(__file__).resolve().parents[2]/f"docs/architecture/regional-pbr-{name}.jpg"
        detections = detector(np.asarray(Image.open(path).convert("RGB")))
        print(name, Counter(k for k,_,_ in detections))
        def found(label, target):
            return any(k == label and iou([x,y,X-x,Y-y],target) > .5
                       for k,_,(x,y,X,Y) in detections)
        require(found("door",[380,595,63,145]), "Missed reference entrance")
        require(not found("condenser",[1358,158,96,105]), "Shutter mistaken for a condenser")
        if name == "finish":
            require(found("condenser",[1349,288,69,49]), "Missed reference condenser")


if __name__ == "__main__":
    check(Path(sys.argv[1]))

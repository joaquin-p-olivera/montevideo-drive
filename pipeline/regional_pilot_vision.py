"""Rectify camera views, extract inspection candidates and compare matched renders."""
import math

import numpy as np
from scipy import ndimage
from PIL import Image

from regional_road_photo_match import interpolate
from regional_world import require

WIDTH, HEIGHT = 640, 384
MODEL = "facebook/mask2former-swin-large-mapillary-vistas-semantic"
REVISION = "4772b6bf101d91f2534c106dc524d906aeb3c68a"
LABELS = {"crossing": (8, 23), "curb-ramp": (9,), "signal": (48,), "sign": (49, 50)}
EXCLUDE = [0, 1, *range(19, 23), 27, *range(52, 65)]


def rectify(cam, rgb, rotation=None):
    """Resample into an ideal pinhole with optional panoramic crop axes."""
    focal = max(420., cam.f*WIDTH)
    y, x = np.indices((HEIGHT, WIDTH))
    rays = np.stack(((x+.5-WIDTH/2)/focal, (y+.5-HEIGHT/2)/focal, np.ones_like(x)), axis=-1)
    points = cam.c + rays.reshape(-1, 3) @ (cam.R if rotation is None else rotation)
    uv, valid = cam.project(points)
    uv[~valid] = 1
    pixels = interpolate(rgb, uv.reshape(HEIGHT, WIDTH, 2)-.5)
    return pixels.round().astype(np.uint8), valid.reshape(HEIGHT, WIDTH), 2*math.atan(HEIGHT/(2*focal))


def components(labels, valid):
    """Use connected image regions, never infer walk priority or accessibility."""
    observations = []
    for kind, ids in LABELS.items():
        mask = np.isin(labels, ids) & valid
        clusters, _ = ndimage.label(mask, structure=np.ones((3, 3)))
        for i, (y, x) in enumerate(ndimage.find_objects(clusters), 1):
            pixels = int(np.count_nonzero(clusters[y, x] == i))
            if pixels >= 12:
                observations.append(dict(kind=kind, pixels=pixels, status="candidate",
                                         boxXYXY=[x.start, y.start, x.stop, y.stop]))
    return observations


def segmenter(folder):
    import torch
    from transformers import Mask2FormerImageProcessor, Mask2FormerForUniversalSegmentation
    processor = Mask2FormerImageProcessor.from_pretrained(folder, local_files_only=True)
    model = Mask2FormerForUniversalSegmentation.from_pretrained(
        folder, local_files_only=True, use_safetensors=True).eval()
    require([model.config.id2label[i] for i in (8, 9, 23, 48, 49, 50)] ==
            ["Crosswalk - Plain", "Curb Cut", "Lane Marking - Crosswalk", "Traffic Light",
             "Traffic Sign (Back)", "Traffic Sign (Front)"], "Incompatible segmentation taxonomy")

    @torch.inference_mode()
    def predict(rgb):
        inputs = processor(images=Image.fromarray(rgb), return_tensors="pt", do_resize=False)
        return processor.post_process_semantic_segmentation(
            model(**inputs), target_sizes=[rgb.shape[:2]])[0].numpy()
    return predict


def metrics(photo, render, valid):
    """Expose color and structural discrepancies independently of mask coverage."""
    require(photo.shape == render.shape == (*valid.shape, 3), "Different capture dimensions")
    mask = ndimage.binary_erosion(valid, iterations=3)
    if mask.mean() < .15:
        return dict(status="insufficient-support", fraction=float(mask.mean()))
    diff = np.abs(photo.astype(float)-render)
    edges = []
    for image in (photo, render):
        luma = image @ [.2126, .7152, .0722]
        strength = ndimage.gaussian_gradient_magnitude(luma, 1)
        edges.append((strength > 12) & mask)
    counts = [int(e.sum()) for e in edges]
    hits = [int((e & ndimage.binary_dilation(other, iterations=3)).sum())
            for e, other in (edges, edges[::-1])]
    precision, recall = [n/max(1, d) for n, d in zip(hits[::-1], counts[::-1])]
    return dict(status="compared", fraction=float(mask.mean()), rgbMAE=float(diff[mask].mean()),
                edgePrecision=precision, edgeRecall=recall,
                edgeF1=2*precision*recall/(precision+recall) if precision+recall else 0.)


def compare(corrected, rendered, labels, valid):
    """Report full-view metrics and color errors on supported semantic regions."""
    visible = valid & ~np.isin(labels, EXCLUDE)
    score = metrics(corrected, rendered, visible)
    error = np.abs(corrected.astype(float)-rendered)
    regions = {}
    for name, classes in (("road", [13]), ("sidewalk", [15]), ("building", [17]), ("vegetation", [30])):
        region = visible & np.isin(labels, classes)
        count = int(region.sum())
        if count >= 256:
            regions[name] = dict(pixels=count, rgbMAE=float(error[region].mean()))
    return dict(score, regions=regions)

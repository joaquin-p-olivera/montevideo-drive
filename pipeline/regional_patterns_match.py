"""Look for repeated window appearance on the same panel, without exporting pixels."""
import numpy as np
from scipy import ndimage, signal

from regional_facade_ai import iou
from regional_patterns import candidates


def peaks(gray, rect):
    """Normalized cross-correlation with valid padding and modest scale changes."""
    x, y, w, h = map(round, rect)
    if min(w, h) < 9 or not .28 < w/h < 2.1:
        return
    margin = min(x, y, gray.shape[1]-x-w, gray.shape[0]-y-h, round(min(w, h)*.2))
    if margin < 2:
        return
    patch = gray[y-margin:y+h+margin, x-margin:x+w+margin]
    for factor in (.80, .90, 1., 1.10, 1.20):
        templ = ndimage.zoom(patch, factor, order=1)
        dy, dx = templ.shape
        if dx > gray.shape[1] or dy > gray.shape[0] or templ.std() < 12:
            continue
        templ -= templ.mean()
        top = np.s_[dy//2:gray.shape[0]-(dy-1)//2, dx//2:gray.shape[1]-(dx-1)//2]
        avg = ndimage.uniform_filter(gray, templ.shape)[top]
        variance = ndimage.uniform_filter(gray*gray, templ.shape)[top] - avg*avg
        corr = signal.fftconvolve(gray, templ[::-1, ::-1], mode="valid")
        corr /= np.linalg.norm(templ)*np.sqrt(np.maximum(variance, 12**2)*templ.size)
        maxima = ndimage.maximum_filter(corr, size=(dy, dx))
        for j, i in zip(*np.nonzero((maxima == corr) & (corr >= .72))):
            box = [i+margin*factor, j+margin*factor, w*factor, h*factor]
            yield round(float(min(corr[j, i], 1)), 4), [round(float(v), 2) for v in box]


def matches(rgb, detections):
    """Require two different window exemplars. Never chain matches into new templates."""
    gray = rgb @ [.2126, .7152, .0722]
    seeds = [hit["rect"] for hit in candidates(detections) if hit["kind"] == "window"]
    proposals = []
    for idx, seed in enumerate(seeds):
        for score, box in peaks(gray, seed):
            if not any(iou(box, s) > .20 for s in seeds):
                proposals.append((score, idx, box))
    proposals.sort(reverse=True)
    result = []
    for score, index, box in proposals:
        if any(iou(box, match["rect"]) > .20 for match in result):
            continue
        for other, j, candidate in proposals:
            if j != index and iou(seeds[index], seeds[j]) < .1 and iou(box, candidate) >= .65:
                result.append({"rect": box, "seeds": [index, j], "minCorrelation": min(score, other)})
                break
    return result

"""Screen weak views against the local 3-D scene before downloading photos."""
from itertools import combinations, islice

import numpy as np

import regional_adaptive_photometry as light
import regional_mapillary as survey
from regional_world import require


ALTERNATIVES = 4


def viable(item, terrain, scene, blockers, targets):
    """Estimate grid support with inventory heading, not final calibration or RGB."""
    pano = item.get("is_pano")
    camera = survey.Panorama if pano else survey.photos.Camera
    size = (2048, 1024) if pano else (1024, 768)
    cam = camera(item, (0, 0), terrain, survey.PROJECT, *size)
    if not np.isfinite(cam.c).all():
        return False
    distance, eligible = light.candidates(cam, scene)

    def clear(k):
        points = light.sample_points(k, cam, scene)
        if len(points) < light.photos.MIN_SAMPLES:
            return False
        _, valid = cam.project(points)
        projected = points[valid]
        if len(projected) < light.photos.MIN_SAMPLES:
            return False
        blocked = blockers.blocked(cam.c, projected)
        return len(projected)-int(blocked.sum()) >= light.minimum(len(projected))

    # All intended targets must be measurable. Other walls in the scene,
    # including neighboring buildings up to 80 m away, can supply exposure.
    if not all(eligible[k] and distance[k] <= 45 and clear(k) for k in sorted(targets)):
        return False
    count = len(targets)
    if count >= light.MIN_WALLS:
        return True
    for k in np.flatnonzero(eligible):
        if k not in targets and clear(k):
            count += 1
            if count >= light.MIN_WALLS:
                return True
    return False


class Screen:
    """Try bounded one-for-one substitutions after the ordinary pair allocation."""

    def __init__(self, images, terrain, scene, blockers):
        self.images = images
        self.context = terrain, scene, blockers
        self.swaps = {}
        self.tested = self.weak = self.alternatives = 0

    def __call__(self, control, visible, pairs, earliest, trace):
        original, _ = control
        chosen = set(original)
        reserve = visible.keys() - chosen
        if not reserve or not chosen:
            return control

        def covered(keys):
            ordered = sorted(keys, key=lambda k: (trace.positions[k], k))
            walls, recent = set(), set()
            for a, b in combinations(ordered, 2):
                shared = pairs.get((a, b), ())
                walls.update(shared)
                # Opening and material votes need a pair from the same period.
                if trace.dates[a] and trace.dates[b] and abs((trace.dates[a]-trace.dates[b]).days) <= 90:
                    recent.update(shared)
            return walls, recent

        paired, coherent = covered(chosen)
        triples = trace.coverage(earliest, earliest, chosen)
        for old in original:
            targets = visible[old]
            day = trace.dates[old]
            options = [k for k in reserve if targets <= visible[k]
                       and (not day or (trace.dates[k] and trace.dates[k] >= day))]
            if not options:
                continue
            self.tested += 1
            if viable(self.images[old], *self.context, targets):
                continue
            self.weak += 1

            def rank(key):
                date = trace.dates[key]
                return len(visible[key]), date.toordinal() if date else 0, key

            options.sort(key=rank, reverse=True)
            for new in islice(options, ALTERNATIVES):
                self.alternatives += 1
                trial = chosen - {old} | {new}
                trial_pairs, trial_coherent = covered(trial)
                if not paired <= trial_pairs or not coherent <= trial_coherent:
                    continue
                if not triples <= trace.coverage(earliest, triples, trial):
                    continue
                if not viable(self.images[new], *self.context, targets):
                    continue
                chosen, paired, coherent = trial, trial_pairs, trial_coherent
                reserve.remove(new)
                self.swaps[new] = (old, frozenset(targets))
                break
        return sorted(chosen), len(paired)

    @property
    def changed(self):
        return self.swaps.keys()

    def summary(self, analyzed, useful):
        ids = sorted(self.changed & analyzed)
        return dict(tested=self.tested, weak=self.weak, alternatives=self.alternatives,
                    replaced=len(self.changed), analyzed=len(ids), analyzedIds=ids,
                    withSamples=len(self.changed & useful))


def validate(report, limit):
    data = report["diagnostics"]["preflight"]
    photos = report["diagnostics"]["photos"]
    require(isinstance(data, dict) and data.keys() == {
        "tested", "weak", "alternatives", "replaced", "analyzed", "withSamples", "analyzedIds"
    }, "Invalid preflight fields")
    ids = data["analyzedIds"]
    require(isinstance(ids, list) and all(isinstance(k, str) for k in ids)
            and ids == sorted(set(ids)) and set(ids) <= set(report["analyzedIds"])
            and len(ids) == data["analyzed"], "Invalid preflight images")
    require(all(type(n) is int and n >= 0 for k, n in data.items() if k != "analyzedIds")
            and data["withSamples"] <= data["analyzed"] <= data["replaced"] <= data["weak"]
            <= data["tested"] <= report["selected"] <= limit
            and data["weak"] <= data["alternatives"] <= ALTERNATIVES*data["weak"]
            and data["replaced"] <= photos.get("notSelected", 0)
            and data["replaced"]-data["analyzed"] <= photos.get("skipped", 0),
            "Invalid preflight diagnostics")

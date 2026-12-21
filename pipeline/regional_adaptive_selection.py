"""Screen weak views against the local 3-D scene before downloading photos."""
from collections import defaultdict
from itertools import combinations
import math

import numpy as np

import regional_adaptive_photometry as light
from regional_adaptive_recovery import capture_day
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

    def __init__(self, images, terrain, scene, blockers, *, recovery=False):
        self.recovery = recovery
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
            # The first four often belong to the same obstructed sequence.
            # Only recovery searches may try spatially different viewpoints.
            trials = options[:ALTERNATIVES]
            if self.recovery:
                for key in options[ALTERNATIVES:]:
                    if all(math.dist(trace.positions[key], trace.positions[k]) >= 2 for k in trials):
                        trials.append(key)
                        if len(trials) == 2*ALTERNATIVES:
                            break
            for new in trials:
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


def validate(report, limit, *, recovery=False):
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
            and data["weak"] <= data["alternatives"] <= (2 if recovery else 1)*ALTERNATIVES*data["weak"]
            and data["replaced"] <= photos.get("notSelected", 0)
            and data["replaced"]-data["analyzed"] <= photos.get("skipped", 0),
            "Invalid preflight diagnostics")


MAX_PREVIEWS = 96


def rescue_pairs(screen, missed, visible, trace, selected, missing, limit):
    """Fill unused slots with independent pairs missed by the plan-view ray test."""
    chosen = set(selected)
    tested = 0
    terrain, scene, blockers = screen.context
    _, a, b, normals = scene[0]
    # Keep every primary selection and the displaced controls. An already
    # covered wall must not consume the budget for a new pair.
    covered = set()
    for u, v in combinations(chosen, 2):
        if math.dist(trace.positions[u], trace.positions[v]) >= 2:
            covered.update(visible[u] & visible[v])
    open_walls = sorted(missing - covered)
    if not open_walls or not missed or len(chosen) == limit:
        return selected, 0, tested
    centers = (a[open_walls]+b[open_walls])/2
    widths = np.linalg.norm(a[open_walls]-b[open_walls], axis=1)
    facing = normals[open_walls]
    positions = {**trace.positions, **missed}
    displaced = {key for key, _ in screen.swaps.values()}
    dates = {}
    candidates = defaultdict(list)
    for key, xy in positions.items():
        item = screen.images[key]
        day = capture_day(item.get("captured_at"))
        if not day or key in displaced:
            continue
        dates[key] = day
        delta = centers - xy
        dist = np.linalg.norm(delta, axis=1)
        direction = delta / np.maximum(.001, dist[:, None])
        angle = math.radians(item["computed_compass_angle"])
        ahead = direction @ [math.sin(angle), math.cos(angle)]
        if item.get("is_pano"):
            ahead[:] = 1
        incidence = -np.sum(direction*facing, axis=1)
        # A low obstacle can block the midpoint in plan while leaving enough
        # of the upper facade in frame. The actual 3-D preview decides.
        for i in np.flatnonzero((dist > 3) & (dist <= 45) & (ahead > .5) &
                                (incidence > math.cos(light.photos.MAX_INCIDENCE))):
            k = open_walls[i]
            if key in missed or k in visible[key]:
                score = min(1., widths[i]*incidence[i]/dist[i])*ahead[i]
                candidates[k].append((score, day, key))

    proposals = []
    for k, options in candidates.items():
        # Thin near-stationary sequences before forming pairs.
        shortlist = []
        for score, day, key in sorted(options, reverse=True):
            if all(math.dist(positions[key], positions[other]) >= 1 for _, other in shortlist):
                shortlist.append((score, key))
                if len(shortlist) == 16:
                    break
        for (s, u), (t, v) in combinations(shortlist, 2):
            if u not in missed and v not in missed:
                continue
            if math.dist(positions[u], positions[v]) >= 2 and abs((dates[u]-dates[v]).days) <= 90:
                proposals.append((u in chosen or v in chosen, min(s, t), min(dates[u], dates[v]), k, u, v))
    recovered = set()
    verified = {}
    for _, _, _, k, u, v in sorted(proposals, reverse=True):
        if k in recovered or len(chosen | {u,v}) > limit:
            continue
        for key in (u, v):
            if (key,k) not in verified:
                if tested >= MAX_PREVIEWS:
                    break
                tested += 1
                verified[key,k] = viable(screen.images[key], terrain, scene, blockers, {k})
            if not verified[key,k]:
                break
        else:
            for key in (u, v):
                if key not in trace.positions:
                    trace.visible(key, screen.images[key], positions[key], set())
                    trace.photos["noVisibleTarget"] -= 1
                    visible[key] = set()
                visible[key].add(k)
                chosen.add(key)
            recovered.add(k)
        if tested >= MAX_PREVIEWS or len(chosen) == limit:
            break
    return sorted(chosen), len(recovered), tested

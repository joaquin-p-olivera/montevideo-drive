"""Refine existing associations without recruiting new detections or moving ownership."""
import numpy as np
from scipy.optimize import least_squares

from regional_pilot_location import CENTER, evaluate, rays, solve
from world_grid import tile_at, tile_id


def residual(group, xyz):
    result = []
    for ray in group:
        x, y, z = ray.rotation @ (xyz-ray.eye)
        result.extend(CENTER + ray.focal*np.array([x, y])/max(z, .1) - ray.pixel)
    return np.array(result)


def adjust(group, initial):
    # Local coordinates avoid finite differences at large projected northings.
    fit = least_squares(lambda delta: residual(group, initial+delta), np.zeros(3),
                        bounds=(-1., 1.), max_nfev=30)
    if not fit.success or np.any(fit.active_mask):
        return None
    return initial+fit.x, fit.jac


def refine(item, group, terrain):
    """Estimate sensitivity to 2 px image noise with fixed poses, not survey accuracy."""
    start = np.asarray(item["position"])
    stats = dict(initialRmsPx=item["rmsPx"], initialPosition=item["position"], stable=False)
    result = dict(item, refinement=stats)
    candidate = adjust(group, start)
    if candidate is None:
        stats["reason"] = "fit-limit"
        return result
    xyz, jac = candidate
    score = evaluate(group, xyz, terrain)
    if (not score or score[0] > item["rmsPx"]+1e-7 or np.linalg.norm(xyz-start) > 1
            or tile_id(*tile_at(*xyz[:2])) != item["owner"]):
        stats["reason"] = "geometry"
        return result
    if np.linalg.matrix_rank(jac) < 3:
        stats["reason"] = "rank"
        return result
    rms, ground, span = score
    covariance = max(2., rms)**2 * np.linalg.inv(jac.T @ jac)
    sigma = float(np.sqrt(np.linalg.eigvalsh(covariance[:2, :2])[-1]))
    stats.update(horizontalSigmaM=sigma, shiftM=float(np.linalg.norm(xyz-start)))
    result.update(position=xyz.tolist(), rmsPx=rms, groundZ=ground, spanM=span)
    if sigma > .8:
        stats["reason"] = "depth-uncertainty"
        return result
    if len(group) >= 3:
        # Predict the omitted measurement using only the remaining cameras.
        errors = []
        for i, omitted in enumerate(group):
            others = group[:i]+group[i+1:]
            seed = solve(others)
            check = adjust(others, seed) if seed is not None else None
            if check is not None and np.isfinite(omitted.error(check[0])):
                errors.append(omitted.error(check[0]))
        stats["predictedViews"] = len(errors)
        stats["maxPredictionPx"] = max(errors, default=None)
        if len(errors) < 2 or max(errors) > 9:
            stats["reason"] = "held-out-view"
            return result
    stats.update(reason="supported", stable=True)
    return result


def improve(location, frames, origin, terrain):
    observations = {r.key: r for r in rays(frames, origin)}
    landmarks = []
    for item in location["landmarks"]:
        group = [observations[k] for k in item["support"]]
        landmarks.append(refine(item, group, terrain))
    for i, a in enumerate(landmarks):
        for b in landmarks[:i]:
            if a["kind"] == b["kind"] and np.linalg.norm(np.subtract(a["position"], b["position"])) < .8:
                for item in (a, b):
                    item["refinement"].update(stable=False, reason="overlap")
    return dict(location, landmarks=landmarks)

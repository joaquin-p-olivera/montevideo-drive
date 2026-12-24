"""Compare individual edits on the same masked frames and retain reversible decisions."""
import numpy as np

from regional_pilot_vision import metrics


def verdict(edit, frames, photos, before, after):
    comparisons = []
    for key in frames:
        a, b = before[key], after[key]
        photo, mask, _ = photos[key]
        changed = ((a != b).any(axis=2) & mask)
        if changed.sum() < 12:
            continue
        original = metrics(photo, a, mask)
        proposed = metrics(photo, b, mask)
        if original["status"] != "compared" or proposed["status"] != "compared":
            continue
        actual = photo[changed].astype(float)
        prior = float(np.abs(actual-a[changed]).mean())
        trial = float(np.abs(actual-b[changed]).mean())
        comparisons.append(dict(imageId=key, before=original, after=proposed, changed=int(changed.sum()),
                                localBefore=prior, localAfter=trial))
    validation = set(edit.get("validationImages", []))
    if edit["kind"] != "facade":
        validation = {s.split("/")[0] for s in edit["support"]}
    checked = [r for r in comparisons if r["imageId"] in validation]
    if edit["kind"] != "facade" and not edit["surface"]["compatible"]:
        reason = "surface-mismatch"
    elif len(checked) < (1 if edit["kind"] == "facade" else 2):
        reason = "insufficient-independent-support"
    elif any(r["localAfter"] > r["localBefore"]+1 or
             r["after"]["edgeF1"] < r["before"]["edgeF1"]-.002 for r in comparisons):
        reason = "view-regression"
    elif (np.mean([r["localBefore"]-r["localAfter"] for r in checked]) < 1 or
          sum(r["after"]["rgbMAE"]-r["before"]["rgbMAE"] for r in comparisons) >= 0 or
          sum(r["after"]["edgeF1"]-r["before"]["edgeF1"] for r in comparisons) < -1e-9):
        reason = "no-joint-improvement"
    else:
        reason = "accepted"
    return dict(edit, decision=reason, comparisons=comparisons)

"""Rank potential complementary photographs. Nothing here grants reuse or measures a wall."""
from fractions import Fraction
import math

from regional_adaptive_sources import LABELS
from regional_campaign import seal


def angle(value):
    try:
        heading = float(Fraction(str(value)))
    except (OverflowError, ValueError, ZeroDivisionError):
        return None
    return heading if 0 <= heading < 360 else None


def candidates(sectors, results, index):
    """Allow neighboring queries to supply a view. Bearings are approximate grid bearings."""
    cameras = {}
    for owner, providers in sorted(results.items()):
        for provider in ("commons", "panoramax"):
            for ref in providers.get(provider, {}).get("references", []):
                if ref["licenseLabel"] in LABELS and ref.get("headingDeg") is not None and "position" in ref:
                    cameras.setdefault((provider, ref["id"]), (ref, owner))
    matches = []
    for sector in sectors:
        for wall in sector["fronts"]:
            if "missing" not in wall:
                continue
            (a, b), (c, d) = wall["endpoints"]
            choices = []
            for (provider, key), (photo, origin) in cameras.items():
                x, y = photo["position"]
                dx, dy = (a+c)/2-x, (b+d)/2-y
                distance = math.hypot(dx, dy)
                if not 3 <= distance <= 65:
                    continue
                delta = abs((math.degrees(math.atan2(dx, dy))-photo["headingDeg"]+180) % 360-180)
                if delta <= 35:
                    choices.append(dict(provider=provider, id=key, queryOwner=origin, angleErrorDeg=round(delta, 2),
                                        distanceM=round(distance, 2), licenseLabel=photo["licenseLabel"]))
            if choices:
                choices.sort(key=lambda c: (c["angleErrorDeg"], c["distanceM"], c["provider"], c["id"]))
                matches.append(dict(owner=sector["id"], wallId=wall["wallId"], views=choices[:3]))
    return seal(dict(kind="regional-complementary-sightlines", schemaVersion=1, index=index,
                     reviewOnly=True, orientedCameras=len(cameras), matches=matches))

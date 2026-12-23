"""Join municipal axis fragments and look for paint cadence in arc-length windows."""
from collections import defaultdict
import math
import re

import numpy as np
import shapely as geo

from regional_road_corridor_scan import OFFSETS, frame
from regional_road_paint import STEP
from regional_world import require

WINDOW = 384  # 96 m
MINIMUM = 200  # 50 m


def chains(records):
    """Walk simple continuations only. A shared street name cannot connect different IM axes."""
    parts, ends = {}, defaultdict(list)
    for sid, tile in sorted(records.items()):
        for i, part in enumerate(tile["parts"]):
            key = (sid, i)
            pts, profiles = part["pts"], part["profiles"]
            count = max(1, round(geo.LineString(pts).length/STEP))
            require(len(profiles) == len(OFFSETS) and all(len(p) == count and re.fullmatch("[.012]+", p)
                    for p in profiles), "Invalid corridor profile")
            parts[key] = part
            for end in (0, -1):
                xy = tuple(round(v, 3) for v in pts[end])
                ends[part["axis"], xy].append((key, end))

    links = {}
    for entries in ends.values():
        if len(entries) != 2:
            continue
        (a, i), (b, j) = entries
        if a[0] == b[0]:
            continue
        directions = []
        for key, end in entries:
            p = parts[key]["pts"]
            x, y = np.subtract(p[1 if end == 0 else -2], p[end])
            directions.append(math.atan2(y, x))
        if math.cos(directions[0]-directions[1]) <= -math.cos(math.radians(12)):
            links[a, i], links[b, j] = (b, j), (a, i)

    remaining = set(parts)
    starts = [(k, end) for k in parts for end in (0, -1) if (k, end) not in links]
    # Closed components have no free endpoint. Cut them once at a deterministic key.
    for key, end in starts+[(k, 0) for k in parts]:
        chain = []
        while key in remaining:
            remaining.remove(key)
            chain.append((key, parts[key], end == -1))
            other = links.get((key, -1 if end == 0 else 0))
            if other is None:
                break
            key, end = other
        if chain:
            yield chain


def windows(size):
    if size < MINIMUM:
        return []
    if size <= WINDOW:
        return [(0, size)]
    starts = set(range(0, size-WINDOW, WINDOW//2))
    starts.add(size-WINDOW)
    return [(i, i+WINDOW) for i in sorted(starts)]


def spans(profile, code):
    """Permit two dim samples inside a pulse for scoring. Never output a dim sample."""
    return [(m.start(), m.end()) for m in re.finditer(code+"(?:0{0,2}"+code+")*", profile)
            if m.end()-m.start() >= 3]


def sequences(profile, code):
    """Require repetitive starts, pulse lengths, observed gaps and sustained contrast."""
    pulses = spans(profile, code)
    for i, (a, b) in enumerate(pulses):
        if b-a >= 60 and profile[a:b].count(code) >= .82*(b-a):
            yield "solid", [(a, b)]
        if i+2 >= len(pulses):
            continue
        group, lengths, periods = [], [], []
        for start, end in pulses[i:]:
            width = end-start
            if not 4 <= width <= 22 or profile[start:end].count(code) < .65*width:
                break
            if group:
                gap = profile[group[-1][1]:start]
                if not 3 <= len(gap) <= 32 or gap.count("0") < .8*len(gap) or "." in gap:
                    break
                periods.append(start-group[-1][0])
                if max(periods)-min(periods) > 4:
                    break
            lengths.append(width)
            if max(lengths)-min(lengths) > 5:
                break
            group.append((start, end))
        if len(group) >= 3 and group[-1][1]-a >= 48:
            yield "dashed", group


def tracks(chain):
    centers, normals, profiles, owners = [], [], [], []
    for key, part, reverse in chain:
        traces = part["profiles"]
        count = len(traces[0])
        center, normal, _ = frame(part["pts"], count)
        if reverse:
            center, normal = center[::-1], -normal[::-1]
            traces = [s[::-1] for s in traces[::-1]]
        centers.append(center)
        normals.append(normal)
        profiles.append(traces)
        owners.extend([key]*count)
    return np.vstack(centers), np.vstack(normals), ["".join(p) for p in zip(*profiles)], owners


def consolidate(choices):
    """Retain supported tails beyond window boundaries without duplicating common pulses."""
    groups = []
    for kind, pulses in sorted(choices, key=lambda r: (r[0], r[1][0][0], -r[1][-1][1])):
        if groups and groups[-1][0] == kind:
            prior = groups[-1][1]
            if pulses[-1][1] <= prior[-1][1]:
                continue
            if kind == "solid" and pulses[0][0] < prior[-1][1]:
                groups[-1] = (kind, ((prior[0][0], pulses[-1][1]),))
                continue
            if kind == "dashed" and len(set(prior).intersection(pulses)) >= 2:
                # Use the complete lengths observed in the second window at its far end.
                first = next(i for i, pulse in enumerate(prior) if pulse in pulses)
                merged = prior[:first]+pulses[pulses.index(prior[first]):]
                periods = [b[0]-a[0] for a, b in zip(merged, merged[1:])]
                widths = [b-a for a, b in merged]
                if max(periods)-min(periods) <= 4 and max(widths)-min(widths) <= 5:
                    groups[-1] = (kind, merged)
                    continue
        groups.append((kind, pulses))
    return groups


def detect(chain, counts):
    size = sum(len(part["profiles"][0]) for _, part, _ in chain)
    bounds = windows(size)
    if not bounds:
        return
    counts["corridors"] += 1
    counts["windows"] += len(bounds)
    counts["crossSectorCorridors"] += len(chain) > 1
    center, normal, profiles, owners = tracks(chain)
    for offset, profile in zip(OFFSETS.tolist(), profiles):
        for code, color in (("1", "white"), ("2", "yellow")):
            if code not in profile:
                continue
            # Overlapping windows can see the same pulse train. Keep the longest first.
            choices = set()
            for left, right in bounds:
                for kind, pulses in sequences(profile[left:right], code):
                    choices.add((kind, tuple((a+left, b+left) for a, b in pulses)))
            used = set()
            for kind, pulses in sorted(consolidate(choices), key=lambda r: (-len(r[1]), r[1][0][0]-r[1][-1][1], r)):
                start, end = pulses[0][0], pulses[-1][1]
                if used.intersection(range(start, end)):
                    continue
                coords = center+normal*offset
                # Never extrapolate across a sharp bend or a discontinuous offset at a seam.
                steps = np.linalg.norm(np.diff(coords[start:end], axis=0), axis=1)
                if steps.max() > .55 or steps.min() < .04:
                    continue
                paths, support = [], []
                for a, b in pulses:
                    length = 0.
                    for run in re.finditer(code+"{2,}", profile[a:b]):
                        segment = coords[a+run.start():a+run.end()].round(3)
                        paths.append(segment.tolist())
                        length += geo.LineString(segment).length
                    support.append(length)
                if min(support) < .5:
                    continue
                used.update(range(start, end))
                keys = list(dict.fromkeys(owners[start:end]))
                item = dict(kind=kind, color=color, axis=chain[0][1]["axis"], offsetM=offset,
                            parts=[list(k) for k in keys], pathsXY=paths, pulseCount=len(pulses),
                            measuredM=round(sum(support), 3), spanM=round(float(steps.sum()), 3),
                            confidence="strong" if len(pulses) >= 5 or sum(support) >= 25 else "moderate")
                if kind == "dashed":
                    item["periodM"] = round(STEP*(pulses[-1][0]-start)/(len(pulses)-1), 3)
                yield owners[start][0], item

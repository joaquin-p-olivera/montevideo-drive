"""Bounded exchanges of camera groups before any images are downloaded."""
from collections import Counter, defaultdict
from itertools import combinations, islice
from math import comb

import numpy as np

import regional_adaptive_recovery as recovery
from regional_world import require


MAX_GROUPS = 16
MAX_ROUNDS = 3
FIELDS = ('images', 'pairs', 'triples', 'priority')


def score(images, pairs, triples, priority):
    return dict(images=images, pairs=pairs, triples=triples, priority=priority)


def decision(candidate, current):
    if candidate["pairs"] < current["pairs"]:
        return "pairLoss"
    if candidate["triples"] < current["triples"]:
        return "tripleLoss"
    if candidate["priority"] <= current["priority"]:
        return "noPriorityGain"
    return "accepted"


def rank(row):
    return row["priority"], row["pairs"], row["triples"]


def proposals(trace, earliest, pending, selected, witnesses):
    """Prefer shared additions and give each missed wall a turn before repeating."""
    by_addition = defaultdict(set)
    for k in pending:
        groups = ([witnesses[k]] if k in witnesses else
                  recovery.triples(trace.candidates[k], trace.positions, trace.dates, earliest[k], inventory=True))
        for group in groups:
            added = tuple(sorted(set(group)-selected))
            if added:
                by_addition[added].add(k)
    ordered = sorted(by_addition, key=lambda a: (-len(by_addition[a])/len(a), len(a), a))
    seen, extra = set(), []
    for added in ordered:
        walls = by_addition[added]
        if walls - seen:
            seen.update(walls)
            yield added
        else:
            extra.append(added)
    yield from extra


def coverage(groups, bits, masks):
    """One bit per camera, one array entry per possible removal set."""
    covered = np.zeros(len(masks), dtype=bool)
    for group in groups:
        required = sum(bits[k] for k in group)
        covered |= (masks & required) == required
        if covered.all():
            break
    return covered


def alternatives(selected, added, pairs, trace, earliest, preferred):
    """Replace exactly as many views as we add, even below the photo cap."""
    keys = sorted(selected) + list(added)
    bits = {key:1 << i for i,key in enumerate(keys)}
    drop = len(added)
    removed = list(combinations(sorted(selected), drop))
    full = (1 << len(keys))-1  # At most 48 selected plus 3 new cameras.
    masks = np.array([full-sum(bits[k] for k in group) for group in removed], dtype=np.uint64)
    counts = np.zeros((len(masks), 3), dtype=np.int32)
    support = defaultdict(list)
    for pair in combinations(sorted(keys, key=lambda k: (trace.positions[k], k)), 2):
        for wall in pairs.get(pair, ()):
            support[wall].append(pair)
    for groups in support.values():
        counts[:,0] += coverage(groups, bits, masks)
    for k, since in earliest.items():
        visible = bits.keys() & trace.candidates[k]
        if len(visible) < 3:
            continue
        groups = recovery.triples(visible, trace.positions, trace.dates, since)
        covered = coverage(groups, bits, masks)
        counts[:,1] += covered
        if k in preferred:
            counts[:,2] += covered
    # Keep only a representative selection for each distinct coverage outcome.
    values, first, sizes = np.unique(counts, axis=0, return_index=True, return_counts=True)
    for row, i, size in zip(values, first, sizes):
        yield (len(keys)-drop, *map(int, row)), int(size), set(keys)-set(removed[i])


def classify(counts, current):
    """Group equivalent outcomes. Exactly one instance of the top score can win."""
    rows = []
    for values, count in sorted(counts.items()):
        candidate = score(*values)
        rows.append(dict(candidate, count=count, decision=decision(candidate, current)))
    winner = max((r for r in rows if r["decision"] == "accepted"), key=rank, default=None)
    for row in rows:
        if row["decision"] == "accepted" and row is not winner:
            row["decision"] = "lowerRank"
    return rows, winner


def optimize(baseline, allocate, pairs, trace, earliest, preferred):
    """Keep the prior selector as the control and search only for remaining misses."""
    inventory = trace.coverage(earliest, preferred, inventory=True)

    witnesses = {}

    def measure(selection):
        keys, paired = selection
        covered = trace.coverage(earliest, earliest, keys)
        # A final selection can reveal a triple lost to inventory thinning.
        # Keep one witness in memory so later swaps can still recover it.
        for k in (covered & preferred) - inventory:
            visible = set(keys).intersection(trace.candidates[k])
            witnesses[k] = next(recovery.triples(visible, trace.positions, trace.dates, earliest[k]))
        return score(len(keys), paired, len(covered), len(covered & preferred)), covered

    current, covered = measure(baseline)
    log = {"baseline":current, "rounds":[]}
    selected = set(baseline[0])
    available = inventory | witnesses.keys()
    if inventory - covered:
        candidate = allocate(inventory)
        stats, hits = measure(candidate)
        reason = "sameSelection" if candidate[0] == baseline[0] else decision(stats, current)
        log["preferred"] = dict(stats, decision=reason)
        if reason == "accepted":
            selected, current, covered = set(candidate[0]), stats, hits
    else:
        log["preferred"] = {"decision":"alreadyCovered" if available else "unavailable"}

    available.update(witnesses)
    winner = None
    while available - covered and len(log["rounds"]) < MAX_ROUNDS:
        counts, choices, additions = Counter(), {}, Counter()
        groups = proposals(trace, earliest, available-covered, selected, witnesses)
        for added in islice(groups, MAX_GROUPS):
            additions[str(len(added))] += 1
            for values, n, keys in alternatives(selected, added, pairs, trace, earliest, preferred):
                counts[values] += n
                choices.setdefault(values, keys)
        rows, winner = classify(counts, current)
        log["rounds"].append({"additions":dict(additions), "outcomes":rows})
        if not winner:
            break
        selected = choices[tuple(winner[k] for k in FIELDS)]
        current, covered = measure((selected, winner["pairs"]))
        available.update(witnesses)

    if available <= covered:
        log["stop"] = "covered" if available else "unavailable"
    elif winner is None:
        log["stop"] = "noImprovement"
    else:
        log["stop"] = "roundLimit"
    trace.allocation = log
    trace.priority = dict(available=len(available), baseline=log["baseline"]["priority"],
                          selected=current["priority"])
    return sorted(selected), current["pairs"]


def validate(report, missing, planned, limit):
    """Replay decisions and check the number of removal sets without camera data."""
    data = report["diagnostics"]
    log, stats = data["allocation"], data["priority"]

    def checked(row):
        require(all(type(row.get(k)) is int for k in FIELDS)
                and 0 <= row["images"] <= limit
                and 0 <= row["pairs"] <= (missing if row["images"] >= 2 else 0)
                and 0 <= row["priority"] <= planned
                and row["priority"] <= row["triples"] <= (report["limitedTargets"] if row["images"] >= 3 else 0),
                "Invalid allocation score")
        return tuple(row[k] for k in FIELDS)

    current = log["baseline"]
    checked(current)
    require(current["priority"] == stats["baseline"], "Wrong allocation baseline")
    trial = log["preferred"]
    if trial["decision"] in ("unavailable", "alreadyCovered"):
        require(not log["rounds"] and stats["baseline"] == stats["available"]
                and (trial["decision"] == "unavailable") == (stats["available"] == 0),
                "Invalid skipped allocation")
    else:
        values = checked(trial)
        valid = (values == checked(current) if trial["decision"] == "sameSelection"
                 else decision(trial, current) == trial["decision"])
        require(valid and stats["baseline"] < stats["available"],
                "Invalid preferred allocation")
        if trial["decision"] == "accepted":
            current = trial
    require(len(log["rounds"]) <= MAX_ROUNDS, "Too many exchange rounds")
    failed = False
    for step in log["rounds"]:
        additions = step["additions"]
        require(not failed and current["priority"] < stats["available"]
                and current["images"] >= 3 and additions.keys() <= {"1","2","3"}
                and all(type(n) is int and n > 0 for n in additions.values())
                and 1 <= sum(additions.values()) <= MAX_GROUPS, "Invalid exchange proposals")
        expected = sum(n*comb(current["images"], int(size)) for size,n in additions.items())
        counts = Counter()
        for row in step["outcomes"]:
            require(type(row.get("count")) is int and row["count"] > 0, "Invalid exchange count")
            counts[checked(row)] += row["count"]
            require(row["images"] == current["images"], "Exchange changed the photo count")
        rows, winner = classify(counts, current)
        require(sum(counts.values()) == expected and rows == step["outcomes"], "Inconsistent exchange decisions")
        failed = winner is None
        current = winner or current
    if failed:
        stop = "noImprovement"
    elif current["priority"] < stats["available"] and len(log["rounds"]) == MAX_ROUNDS:
        stop = "roundLimit"
    else:
        stop = "covered" if stats["available"] else "unavailable"
        require(current["priority"] == stats["available"], "Incomplete allocation search")
    require(log["stop"] == stop and current["priority"] == stats["selected"]
            and current["images"] == report["selected"] and current["pairs"] == report["pairedTargets"],
            "Wrong final allocation")


def summarize(totals, log):
    trial = log["preferred"]
    totals.setdefault("preferred", Counter())[trial["decision"]] += 1
    totals.setdefault("stop", Counter())[log["stop"]] += 1
    current = trial if trial["decision"] == "accepted" else log["baseline"]
    totals.setdefault("beforeExchange", Counter()).update({k:current[k] for k in FIELDS})
    decisions = totals.setdefault("exchanges", Counter())
    for step in log["rounds"]:
        for row in step["outcomes"]:
            if row["decision"] == "accepted":
                current = row
                decisions["accepted"] += 1
                if row["count"] > 1:
                    decisions["tied"] += row["count"]-1
            else:
                decisions[row["decision"]] += row["count"]
    totals.setdefault("afterExchange", Counter()).update({k:current[k] for k in FIELDS})

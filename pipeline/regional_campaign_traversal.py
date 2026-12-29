"""Reuse only settled single-owner Chromium observations within one invocation."""
from regional_world import digest, encoded, require


def signatures(world, runtime):
    tiles = {t["id"]: t for t in world["tiles"]}
    cells = {tuple(t["index"]): t["id"] for t in tiles.values()}
    fingerprints = {sid: digest(encoded(t)) for sid, t in tiles.items()}
    frame = [world[k] for k in ("schemaVersion", "axes", "verticalReference", "grid")]
    keys = {}
    for sid, tile in tiles.items():
        x, y = tile["index"]
        context = {cells.get((x+i, y+j)) for i in (-1, 0, 1) for j in (-1, 0, 1)} - {None}
        context.update(dep["tile"] for dep in tile["buildingDependencies"])
        keys[sid] = digest(encoded([runtime, frame, sorted(fingerprints[k] for k in context)]))
    return keys


class Traversal:
    """Never deserialize smoke results from a checkpoint, a failed batch or another process."""
    def __init__(self):
        self.revision = None
        self.keys = {}
        self.samples = {}

    def select(self, previous, world, runtime):
        keys = signatures(world, runtime)
        retained = {}
        if self.revision == previous:
            for tile in world["tiles"][2:]:
                sid = tile["id"]
                if keys[sid] == self.keys.get(sid):
                    retained[sid] = self.samples[sid]
        return keys, retained

    def verify(self, world, keys, retained, report, check):
        # Every route, transition, retry, outside test and changed core must be fresh.
        require(retained.keys().isdisjoint(report), "Unexpected duplicate browser sample")
        combined = {**report, **retained}
        samples = {}
        for i, tile in enumerate(world["tiles"]):
            sid = tile["id"]
            sample = combined[("first", "second")[i] if i < 2 else sid]
            require(sample["owner"] == sid and sample["active"] == [sid], "Wrong browser sample")
            samples[sid] = sample
        result = check(combined)
        result["browserCoverage"] = dict(visited=len(keys)-len(retained), reused=sorted(retained),
                                         source=self.revision if retained else None)
        self.revision, self.keys, self.samples = world["revision"], keys, samples
        return result

"""Measure changes against the last verified photo inventory for an expansion."""
from regional_campaign import seal
from regional_world import digest, read, require


def inventory(folder, scope):
    index = read(folder/"index.json")
    result = {}
    for entry in index["tiles"]:
        sid = entry["id"]
        if sid not in scope:
            continue
        path = folder/(sid+".json")
        require(digest(path.read_bytes()) == entry["sha256"], "Damaged recovery index")
        tile = read(path)
        require(tile["id"] == sid, "Unexpected recovery sector")
        walls = {}
        for building in tile["buildings"]:
            for front in building["fronts"]:
                key = front["wallId"]
                require(key not in walls, "Duplicate recovery wall")
                walls[key] = dict(building=building["id"], endpoints=front["endpoints"],
                                  appearance=front.get("appearance"))
        require(len(walls) == entry["fronts"] and
                sum(not w["appearance"] for w in walls.values()) == entry["missingPhotos"],
                "Inconsistent recovery counts")
        result[sid] = walls
    require(scope == result.keys(), "Incomplete recovery scope")
    return result


def changes(before, after, camera):
    require(before.keys() == after.keys(), "Changed sector coverage")
    sectors = []
    for sid in sorted(before):
        old, new = before[sid], after[sid]
        require(old.keys() == new.keys(), "Changed wall coverage")
        pending, recovered = [], []
        for key, wall in sorted(new.items()):
            prior = old[key]
            require(prior == dict(wall, appearance=prior["appearance"]), "Changed wall geometry")
            if prior["appearance"]:
                require(prior == wall, "Prior measurement changed")
            elif wall["appearance"]:
                recovered.append(dict(wallId=key, **wall))
            else:
                pending.append(key)
        sectors.append(dict(id=sid, missingBefore=len(pending)+len(recovered),
                            recovered=recovered, pending=pending))
    return seal(dict(kind="regional-photo-recovery", schemaVersion=1, sectors=sectors,
                     worldRevision=camera["worldRevision"], analyzed=camera["analyzed"],
                     selected=camera["selected"], priorRevision=camera["priorRevision"]))

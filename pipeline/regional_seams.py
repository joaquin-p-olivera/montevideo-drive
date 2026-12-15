"""Validate seams from the *emitted GLBs*, not just each batch's own report.

Only the simple untransformed primitives emitted by the regional terrain/urban
exporters are accepted. Never repair cracks by translating or scaling assets.
"""
import math
import struct

import numpy as np

from regional_world import GRID, glb_json, require, digest
from world_grid import tile_at, tile_id

SIZE = GRID["tileSizeMeters"]
HEIGHT_TOL = .005  # identical to regional_area.SEAM_TOLERANCE
POSITION_TOL = .00005  # float32 quantization of tile-local coordinates
LENGTH_TOL = .01


def primitives(data):
    doc = glb_json(data)
    n = struct.unpack_from("<I", data, 12)[0]
    at = 20+n
    length, chunk = struct.unpack_from("<I4s", data, at)
    require(chunk == b"BIN\0" and at+8+length == len(data), "Invalid GLB binary chunk")
    blob = memoryview(data)[at+8:]
    def array(i, component, kind, width, dtype):
        a = doc["accessors"][i]
        v = doc["bufferViews"][a["bufferView"]]
        require(a["componentType"] == component and a["type"] == kind and v["buffer"] == 0
                and "sparse" not in a and "byteStride" not in v, "Unsupported GLB accessor")
        start = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        count = a["count"]*width
        end = start + count*4
        require(start >= v.get("byteOffset",0) and end <= v.get("byteOffset",0)+v["byteLength"]
                and end <= len(blob), "Out-of-bounds GLB accessor")
        return np.frombuffer(blob[start:end], dtype=dtype).reshape(-1,width)
    result = {}
    for node in doc["nodes"]:
        require(not any(k in node for k in ("matrix","translation","rotation","scale","children")),
                "Transformed seam mesh")
        name = node.get("name", "terrain")
        require(name not in result, "Duplicate surface")
        mesh = doc["meshes"][node["mesh"]]["primitives"]
        require(len(mesh) == 1 and mesh[0].get("mode",4) == 4, "Unsupported seam primitive")
        p = mesh[0]
        v = array(p["attributes"]["POSITION"],5126,"VEC3",3,"<f4")
        f = array(p["indices"],5125,"SCALAR",1,"<u4").reshape(-1,3)
        require(len(f) and np.isfinite(v).all() and int(f.max()) < len(v), "Invalid seam geometry")
        result[name] = (v,f)
    return result


def edges(vertices, faces, axis, side):
    k, along = (0,2) if axis == "x" else (2,0)
    line = SIZE if side == "east" else -SIZE if side == "north" else 0
    mask = np.isclose(vertices[:,k],line,rtol=0,atol=POSITION_TOL)
    pairs = np.concatenate([faces[:,[0,1]],faces[:,[1,2]],faces[:,[2,0]]])
    pairs = pairs[mask[pairs].all(axis=1)]
    segments = []
    for p,q in vertices[pairs]:
        t0,t1 = float(p[along]),float(q[along])
        if abs(t1-t0) < POSITION_TOL: continue
        if t0 > t1: t0,t1,p,q = t1,t0,q,p
        segments.append((t0,t1,float(p[1]),float(q[1])))
    return segments


def compare(left,right):
    """Compare piecewise linear interval coverage and heights (T-junction safe)."""
    points = sorted(set(t for data in (left,right) for s in data for t in s[:2]))
    unmatched = total_left = total_right = 0.
    residuals = []
    for a,b in zip(points, points[1:]):
        mid = (a+b)/2
        x = [s for s in left if s[0]<=mid<=s[1]]
        y = [s for s in right if s[0]<=mid<=s[1]]
        total_left += (b-a) if x else 0
        total_right += (b-a) if y else 0
        if bool(x) != bool(y):
            unmatched += b-a
        if x and y:
            for t in (a,b):
                def z(s): return s[2]+(s[3]-s[2])*(t-s[0])/(s[1]-s[0])
                residuals.extend(abs(z(i)-z(j)) for i in x for j in y)
    max_z = max(residuals, default=0.)
    return {"leftLengthM":total_left,"rightLengthM":total_right,"unmatchedLengthM":unmatched,
            "maxHeightDifferenceM":max_z,"comparedEndpoints":len(residuals),
            "passed":unmatched<=LENGTH_TOL and max_z<=HEIGHT_TOL}


def terrain_samples(vertices, axis, side):
    k, along = (0,2) if axis == "x" else (2,0)
    line = SIZE if side == "east" else -SIZE if side == "north" else 0
    rows = vertices[np.isclose(vertices[:,k],line,rtol=0,atol=POSITION_TOL)]
    vals = {round(float(row[along]),4):float(row[1]) for row in rows}
    require(len(vals)==len(rows), "Duplicate terrain seam samples")
    return vals


def audit_geometry(root, tiles, owners):
    by_index = {tuple(t["index"]):t for t in tiles}
    cache = {}
    def mesh(t, layer):
        key = t["id"],layer
        if key not in cache:
            cache[key]=primitives((root/t["assets"][layer]["path"]).read_bytes())
        return cache[key]
    reports, corners = [], []
    for a in tiles:
        ix,iy=a["index"]
        for dx,dy,axis,left,right in ((1,0,"x","east","west"),(0,1,"y","north","south")):
            b=by_index.get((ix+dx,iy+dy))
            if not b or owners[a["id"]]==owners[b["id"]]: continue
            for layer,kind in (("terrain","terrain"),("streets","road"),("streets","sidewalk")):
                av,af=mesh(a,layer)[kind]; bv,bf=mesh(b,layer)[kind]
                report=compare(edges(av,af,axis,left),edges(bv,bf,axis,right))
                if kind=="terrain":
                    x,y=terrain_samples(av,axis,left),terrain_samples(bv,axis,right)
                    shared=x.keys()&y.keys(); mismatch=len(x.keys()^y.keys())
                    delta=max((abs(x[i]-y[i]) for i in shared),default=math.inf)
                    report.update(samplesCompared=len(shared),missingMismatch=mismatch,
                                  maxSampleDifferenceM=delta if shared else None)
                    report["passed"] &= bool(shared and not mismatch and delta<=HEIGHT_TOL
                                              and report["leftLengthM"]>0)
                reports.append({"tiles":[a["id"],b["id"]],"surface":kind,**report})
        for dx,dy in ((1,1),(1,-1)):
            b=by_index.get((ix+dx,iy+dy))
            if not b or owners[a["id"]]==owners[b["id"]]: continue
            a_v=mesh(a,"terrain")["terrain"][0]; b_v=mesh(b,"terrain")["terrain"][0]
            def z(v,x,n):
                rows=v[(np.abs(v[:,0]-x)<=POSITION_TOL)&(np.abs(v[:,2]+n)<=POSITION_TOL)]
                require(len(rows)<=1,"Multiple terrain corner vertices")
                return float(rows[0,1]) if len(rows) else None
            x=z(a_v,SIZE,SIZE if dy==1 else 0); y=z(b_v,0,0 if dy==1 else SIZE)
            delta=abs(x-y) if x is not None and y is not None else None
            corners.append({"tiles":[a["id"],b["id"]],"differenceM":delta,
                            "passed":x is None and y is None or delta is not None and delta<=HEIGHT_TOL})
    return reports,corners


def reconcile(tiles, owners, urban, props, evidence):
    """Certify exact geometry-derived identities; promote references only when proven.

    The original GLBs and manifests are immutable. The combined catalog may
    resolve external references, or explicitly keep a failed reconstruction.
    """
    import shapely
    from shapely.geometry import shape,box
    by_id={t["id"]:t for t in tiles}
    actual={}; observed={}; errors=[]
    for name, collection in evidence.items():
        require(collection.get("type")=="FeatureCollection" and
                collection.get("crs",{}).get("properties",{}).get("name")==GRID["crs"],
                "Missing canonical footprint evidence")
        seen=set()
        for f in collection["features"]:
            p=f["properties"]; bid=f["id"]; g=shape(f["geometry"])
            require(bid not in seen and p["id"]==bid and g.is_valid and not g.is_empty,
                    "Invalid footprint evidence")
            seen.add(bid)
            norm=shapely.normalize(shapely.set_precision(g,.01))
            # Stable ID from the exact same quantized normalized geometry as exporter.
            require(bid=="mvd-"+digest(norm.wkb)[:24], "Footprint identity differs from geometry")
            rep=norm.representative_point()
            require(p["owner"]==tile_id(*tile_at(rep.x,rep.y)), "Noncanonical footprint owner")
            observed[(name,bid)]=(p,g)
            if owners.get(p["owner"])==name:
                require(bid not in actual,"Duplicate owned footprint")
                actual[bid]=(p,g)
    records={}
    for t in tiles:
        for b in urban[t["id"]]["ownedBuildings"]:
            require(b["id"] not in records and b["owner"]==t["id"], "Duplicate/misowned record")
            records[b["id"]]=b
    require(set(actual)==set(records),"Owned manifests differ from footprint evidence")
    # Compare polygon intersections using the spatial index, including differing
    # IDs that would otherwise bypass the duplicate-ID guard.
    items=list(actual.items()); geoms=[v[1][1] for v in items]; tree=shapely.STRtree(geoms)
    overlap=0.
    for i,(bid,(p,g)) in enumerate(items):
        for j in tree.query(g,predicate="intersects"):
            if j<=i or owners[p["owner"]]==owners[items[j][1][0]["owner"]]: continue
            area=g.intersection(geoms[j]).area
            overlap+=area
            if area>.01: errors.append({"type":"cross-owner-footprint-overlap","ids":[bid,items[j][0]],"areaM2":area})
    boxes=[box(*t["bounds"]) for t in tiles]; tile_tree=shapely.STRtree(boxes)
    expected={t["id"]:set() for t in tiles}
    for bid,(p,g) in actual.items():
        for i in tile_tree.query(g,predicate="intersects"):
            t=tiles[i]; sid=t["id"]
            if sid==p["owner"] or g.intersection(boxes[i]).area<=.01: continue
            expected[sid].add((bid,p["owner"]))
            if owners[sid]!=owners[p["owner"]] and (owners[sid],bid) not in observed:
                errors.append({"type":"missing-cross-batch-footprint-evidence","id":bid,"tile":sid})
    promoted=0; unresolved=0
    for t in tiles:
        sid=t["id"]; refs=urban[sid]["buildingReferences"]
        active={(r["id"],r["owner"]) for r in refs if r["owner"] in by_id}
        if active!=expected[sid]:
            errors.append({"type":"cross-batch-reference-disagreement","tile":sid,
                           "missing":sorted(expected[sid]-active),"unexpected":sorted(active-expected[sid])})
        deps={d["tile"]:set(d["ids"]) for d in t["buildingDependencies"]}
        missing=[]
        for ref in t["missingBuildingReferences"]:
            owner,bid=ref["owner"],ref["id"]
            if owner in by_id and owners[owner]!=owners[sid] and (bid,owner) in expected[sid]:
                if records[bid]["status"]=="mesh":
                    deps.setdefault(owner,set()).add(bid); promoted+=1
                    continue
                ref={**ref,"status":records[bid]["status"]}; unresolved+=1
            missing.append(ref)
        t["buildingDependencies"]=[{"tile":k,"ids":sorted(v)} for k,v in sorted(deps.items())]
        t["missingBuildingReferences"]=missing
    # Cross-boundary near-duplicates, using exactly the existing prop allocator
    # distances (trunks 0.95 m, same-kind furniture 0.35 m).
    placed=[(t["id"],p) for t in tiles for p in props[t["id"]]["instances"]]
    from shapely.geometry import Point
    points=[Point(*p["worldPosition"][:2]) for _,p in placed]
    prop_tree=shapely.STRtree(points)
    for i,(sid,p) in enumerate(placed):
        for j in prop_tree.query(points[i].buffer(.95),predicate="intersects"):
            if j<=i: continue
            other,q=placed[j]
            if owners[sid]==owners[other]: continue
            veg=p["kind"] in ("tree","palm") and q["kind"] in ("tree","palm")
            if not veg and p["kind"]!=q["kind"]: continue
            distance=points[i].distance(points[j])
            if distance<(.95 if veg else .35):
                errors.append({"type":"cross-batch-prop-duplicate","ids":[p["id"],q["id"]],"distanceM":distance})
    return {"promotedReferences":promoted,"rejectedOwnerReferences":unresolved,
            "crossOwnerOverlapM2":overlap,"errors":errors,"passed":not errors and overlap<=.1}

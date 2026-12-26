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
# The footprint exporter quantizes each boundary at 0.01 m before hashing.
# An overlap is a proven quantization sliver only if its entire area lies
# within this boundary band on BOTH authoritative polygons.
FOOTPRINT_GRID_M = .01
FOOTPRINT_EDGE_CLEARANCE_M = 1.5
TOPOLOGY_EPS_M2 = 1e-8


def primitives(data):
    doc = glb_json(data)
    n = struct.unpack_from("<I", data, 12)[0]
    at = 20+n
    if not doc.get("nodes"):
        require(at==len(data) and not doc.get("meshes") and not doc.get("buffers"),"Invalid empty GLB")
        return {}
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
                def surface(t):
                    data=mesh(t,layer)
                    if kind in data: return data[kind]
                    require(layer=="streets" and t["coverage"]["surfaces"][kind]["triangles"]==0
                            and t["coverage"]["surfaces"][kind]["sourceAreaM2"]<=.01,
                            "Missing nonempty surface")
                    return np.empty((0,3)),np.empty((0,3),dtype=np.uint32)
                av,af=surface(a); bv,bf=surface(b)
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


def boundary_sliver(a,b,intersection):
    """Do not confuse accumulated millimeter-wide rounding slivers with overlapping interiors."""
    return (intersection.difference(a.boundary.buffer(FOOTPRINT_GRID_M)).area <= TOPOLOGY_EPS_M2
            and intersection.difference(b.boundary.buffer(FOOTPRINT_GRID_M)).area <= TOPOLOGY_EPS_M2)


def equivalent_external(a,b):
    """One-centimeter geometry equivalence, not a fuzzy nearest-building lookup."""
    delta=a.symmetric_difference(b)
    return (a.hausdorff_distance(b)<=FOOTPRINT_GRID_M+1e-9
            and boundary_sliver(a,b,delta))


def canonical_footprint(g,bid):
    """Check the exact geometry emitted by the exporter, without snapping twice.

    Applying set_precision again after reading GeoJSON can change the ring or
    coordinate order even though every coordinate is already on the cm grid.
    Validate the grid directly, then hash the normalized *original* geometry.
    """
    import shapely
    coords=shapely.get_coordinates(g)
    require(g.is_valid and not g.is_empty and len(coords) and np.isfinite(coords).all()
            and np.max(np.abs(coords-np.round(coords/FOOTPRINT_GRID_M)*FOOTPRINT_GRID_M))<=1e-7,
            "Footprint is not on the canonical centimeter grid")
    norm=shapely.normalize(g)
    require(bid=="mvd-"+digest(norm.wkb)[:24], "Footprint identity differs from exact geometry: "+bid)
    return norm


def reconcile(tiles, owners, urban, props, evidence):
    """Certify exact geometry-derived identities; promote references only when proven.

    The original GLBs and manifests are immutable. The combined catalog may
    resolve external references, or explicitly keep a failed reconstruction.
    """
    import shapely
    from shapely.geometry import shape,box
    by_id={t["id"]:t for t in tiles}
    actual={}; observed={}; errors=[]
    slivers=[]; repairs=[]
    contexts={}
    halo=GRID["processingHaloMeters"]
    for name in set(owners.values()):
        bounds=[t["bounds"] for t in tiles if owners[t["id"]]==name]
        contexts[name]=box(min(b[0] for b in bounds)-halo,min(b[1] for b in bounds)-halo,
                           max(b[2] for b in bounds)+halo,max(b[3] for b in bounds)+halo)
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
            norm=canonical_footprint(g,bid)
            rep=norm.representative_point()
            expected_owner=tile_id(*tile_at(rep.x,rep.y))
            require(p["owner"]==expected_owner,
                    f"Noncanonical footprint owner for {name}/{bid}: {p['owner']} vs {expected_owner}")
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
    overlap=0.; residual=0.
    for i,(bid,(p,g)) in enumerate(items):
        for j in tree.query(g,predicate="intersects"):
            if j<=i or owners[p["owner"]]==owners[items[j][1][0]["owner"]]: continue
            intersection=g.intersection(geoms[j]); area=intersection.area
            overlap+=area
            if area>TOPOLOGY_EPS_M2 and boundary_sliver(g,geoms[j],intersection):
                slivers.append({"ids":sorted([bid,items[j][0]]),"areaM2":area})
            else:
                residual+=area
                if area>.01: errors.append({"type":"cross-owner-footprint-overlap","ids":[bid,items[j][0]],"areaM2":area})
    boxes=[box(*t["bounds"]) for t in tiles]; tile_tree=shapely.STRtree(boxes)
    expected={t["id"]:set() for t in tiles}
    for bid,(p,g) in actual.items():
        for i in tile_tree.query(g,predicate="intersects"):
            t=tiles[i]; sid=t["id"]
            if sid==p["owner"] or g.intersection(boxes[i]).area<=.01: continue
            expected[sid].add((bid,p["owner"]))
    promoted=0; unresolved=0
    for t in tiles:
        sid=t["id"]; name=owners[sid]; refs=urban[sid]["buildingReferences"]
        active={(r["id"],r["owner"]) for r in refs if r["owner"] in by_id}
        for bid,owner in sorted(active&expected[sid]):
            if owners[owner]!=name and (name,bid) not in observed:
                errors.append({"type":"missing-cross-batch-footprint-evidence","id":bid,"tile":sid})
        # A validated whole footprint belongs to exactly one owner. A receiving
        # batch is only contextual evidence; it may clip a long building at
        # its halo or quantize a near-identical boundary to a different hash.
        # Repair only cases proven from the authoritative geometry and the
        # usable batch processing extent or a unique centimeter-equivalent
        # external polygon of the same parcel. Unrelated disagreements fail.
        for bid,owner in sorted(expected[sid]-active):
            if owners[owner]==name: continue
            p,g=actual[bid]
            if (name,bid) in observed: continue  # manifest/evidence mismatch must fail
            aliases=[]
            for external,external_owner in sorted(active-expected[sid]):
                if external_owner!=owner or external in actual: continue
                other=observed.get((name,external))
                if other and other[0]["parcel"]==p["parcel"] and equivalent_external(g,other[1]):
                    aliases.append(external)
            if len(aliases)==1:
                old=aliases[0]
                active.remove((old,owner));active.add((bid,owner))
                repairs.append({"type":"centimeter-equivalent-reference","tile":sid,
                                "owner":owner,"previousId":old,"id":bid,
                                "hausdorffM":g.hausdorff_distance(observed[(name,old)][1])})
            elif not aliases and not contexts[name].covers(g):
                # Whole owner polygon extends outside this batch's processing
                # bounds. Absence of an external reconstruction is expected.
                # Do not use this to hide unexpected/contradictory references.
                active.add((bid,owner))
                repairs.append({"type":"owner-footprint-outside-neighbor-halo","tile":sid,
                                "owner":owner,"id":bid,"outsideContextM2":g.difference(contexts[name]).area})
            elif not aliases and records[bid]["status"] == "mesh":
                # build_footprints discards even fully contained shapes inside
                # the edge strip. Only use the verified owner's exact geometry.
                clearance = round(g.distance(contexts[name].boundary), 8)
                if clearance < FOOTPRINT_EDGE_CLEARANCE_M:
                    active.add((bid, owner))
                    repairs.append(dict(type="owner-footprint-in-neighbor-edge-strip",
                                        tile=sid, owner=owner, id=bid, clearanceM=clearance))
        if active!=expected[sid]:
            errors.append({"type":"cross-batch-reference-disagreement","tile":sid,
                           "missing":sorted(expected[sid]-active),"unexpected":sorted(active-expected[sid])})
        # The owner's footprint intersects the actual core, regardless of
        # whether the contextual reference was originally available. Rebuild
        # only combined dependency descriptors, never the source GLB/catalog.
        deps={d["tile"]:set(d["ids"]) for d in t["buildingDependencies"]
              if owners[d["tile"]]==name}
        missing=[r for r in t["missingBuildingReferences"]
                 if r["owner"] not in by_id or owners[r["owner"]]==name]
        for bid,owner in sorted(expected[sid]):
            if owners[owner]==name: continue
            if (bid,owner) not in active: continue
            if records[bid]["status"]=="mesh":
                deps.setdefault(owner,set()).add(bid);promoted+=1
            else:
                missing.append({"id":bid,"owner":owner,"status":records[bid]["status"]})
                unresolved+=1
        t["buildingDependencies"]=[{"tile":k,"ids":sorted(v)} for k,v in sorted(deps.items())]
        t["missingBuildingReferences"]=missing
    # Preserve the historical duplicate gate for untouched packages. Check
    # full ground clearance when either side has been rebuilt with radii.
    from regional_props_spatial import MAX_RADIUS, VEGETATION, radius, separation
    from shapely.geometry import Point
    placed=[(t["id"],p) for t in tiles for p in props[t["id"]]["instances"]]
    points=[Point(*p["worldPosition"][:2]) for _,p in placed]
    prop_tree=shapely.STRtree(points)
    checked={owners[sid] for sid,p in placed if "placementRadiusM" in p}
    for i,(sid,p) in enumerate(placed):
        if checked:
            for j in tree.query(points[i],predicate="dwithin",distance=max(.15,radius(p))-1e-6):
                bid,(record,_)=items[j]
                neighbor=owners[record["owner"]]
                if neighbor!=owners[sid] and (owners[sid] in checked or neighbor in checked):
                    errors.append({"type":"cross-batch-prop-building","ids":[p["id"],bid]})
        for j in prop_tree.query(points[i],predicate="dwithin",distance=2*MAX_RADIUS):
            if j<=i: continue
            other,q=placed[j]
            if owners[sid]==owners[other]: continue
            veg=p["kind"] in VEGETATION and q["kind"] in VEGETATION
            distance=points[i].distance(points[j])
            if (veg or p["kind"]==q["kind"]) and distance<(.95 if veg else .35):
                errors.append({"type":"cross-batch-prop-duplicate","ids":[p["id"],q["id"]],"distanceM":distance})
            elif ("placementRadiusM" in p or "placementRadiusM" in q) and distance<separation(p,q):
                errors.append({"type":"cross-batch-prop-overlap","ids":[p["id"],q["id"]],"distanceM":distance})
    return {"promotedReferences":promoted,"rejectedOwnerReferences":unresolved,
            "crossOwnerOverlapM2":overlap,"unreconciledOverlapM2":residual,
            "footprintQuantizationM":FOOTPRINT_GRID_M,
            "quantizationSlivers":sorted(slivers,key=lambda s:s["ids"]),
            "referenceRepairs":repairs,
            "errors":errors,"passed":not errors and residual<=.1}

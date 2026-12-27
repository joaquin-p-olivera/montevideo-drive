"""Reconstruct buildings and drape municipal streets for a small regional batch.

Input: validated regional_area outputs (with contextual LAZ). Output: whole
owned buildings and core-only road/sidewalk meshes per tile; no legacy assets.
"""
import argparse
from copy import deepcopy
import hashlib
import json
import logging
from pathlib import Path
import struct
import subprocess
import tempfile

import geopandas as gpd
import laspy
import mapbox_earcut as earcut
import numpy as np
from rasterio import features
from rasterio.transform import from_origin
from scipy import ndimage
import shapely
from shapely.geometry import Polygon, box, shape, mapping, LineString

import config
import lidar_catalog as lc
import regional_area as ra
import regional_wfs as rw
from regional_seams import boundary_sliver, FOOTPRINT_EDGE_CLEARANCE_M, TOPOLOGY_EPS_M2
import world_grid as grid

LOG = logging.getLogger(__name__)
CELL=.5
STEP=ra.STEP
ROAD_Z=.02
WALK_Z=.15
MIN_FOOTPRINT=10.
ROOFER_REVIEW_RMSE_M=2.0  # provisional diagnostic, not a survey accuracy claim
COLOR={"road":[.27,.29,.31,1.],"sidewalk":[.68,.66,.60,1.],
       "WallSurface":[.74,.71,.65,1.],"RoofSurface":[.47,.36,.30,1.],
       "GroundSurface":[.5,.48,.44,1.],"building":[.69,.69,.65,1.]}


def polygon_parts(g):
    if g.is_empty:
        return
    if g.geom_type=="Polygon":
        yield g
    elif hasattr(g,"geoms"):
        for p in g.geoms:
            yield from polygon_parts(p)


def line_parts(g):
    if g.is_empty:
        return
    if g.geom_type in ("LineString","LinearRing"):
        yield g
    elif hasattr(g,"geoms"):
        for p in g.geoms:
            yield from line_parts(p)


def clean(g):
    return shapely.make_valid(g) if not g.is_valid else g


def load_areas(path):
    areas={}
    for p in sorted(path.glob("*/area.json")):
        data=json.loads(p.read_text())
        if data["kind"]!="regional-area" or data["grid"]!=grid.GRID:
            raise ValueError("Incompatible regional area")
        sid=data["id"]
        ix,iy=map(int,sid[1:].split("_y"))
        if list(data["bounds"])!=grid.tile_bounds(ix,iy) or data["origin"]!=[*data["bounds"][:2],0.]:
            raise ValueError(f"Unexpected origin for {sid}")
        if data["status"]!="terrain-prepared":
            raise ValueError(f"No terrain for {sid}")
        if not data["contextCloud"]:
            raise ValueError(f"No contextual LAZ for {sid}")
        with np.load(p.parent/"area.npz") as arrays:
            h=arrays["height"].copy()
        if h.shape!=(129,129):
            raise ValueError("Unexpected terrain dimensions")
        areas[sid]={"meta":data,"h":h,"index":(ix,iy),"path":p.parent}
    if not areas or len(areas)>16:
        raise ValueError("This experimental batch requires 1–16 game sectors")
    ix=[a["index"][0] for a in areas.values()]; iy=[a["index"][1] for a in areas.values()]
    if len(areas)!=(max(ix)-min(ix)+1)*(max(iy)-min(iy)+1):
        raise ValueError("Select a contiguous rectangular batch")
    w,s,_,_=grid.tile_bounds(min(ix),min(iy))
    _,_,e,n=grid.tile_bounds(max(ix),max(iy))
    return areas,(w,s,e,n),(w-grid.HALO,s-grid.HALO,e+grid.HALO,n+grid.HALO)


def merge_context(areas,bounds,dest):
    """Read contextual clouds and assign overlap to the first containing core context."""
    w,s,e,n=bounds
    nx,ny=round((e-w)/CELL),round((n-s)/CELL)
    ground=np.full((ny,nx),np.inf)
    roof=np.full((ny,nx),-np.inf)
    prev=[]
    count=0
    writer=None
    try:
        for a in areas.values():
            m=a["meta"]
            with laspy.open(a["path"]/m["contextCloud"]) as reader:
                if writer is None:
                    header=deepcopy(reader.header)
                    header.offsets=np.array([w,s,0.])
                    header.scales=np.array([.001,.001,.001])
                    writer=laspy.open(dest,mode="w",header=header)
                if reader.header.point_format!=header.point_format:
                    raise ValueError("Incompatible context point layouts")
                for points in reader.chunk_iterator(ra.CHUNK_POINTS):
                    x,y,z=map(np.asarray,(points.x,points.y,points.z))
                    mask=(x>=w)&(x<e)&(y>=s)&(y<n)
                    for pw,ps,pe,pn in prev:
                        mask &= ~((x>=pw)&(x<pe)&(y>=ps)&(y<pn))
                    if not mask.any(): continue
                    selected=points[mask]
                    x,y,z=x[mask],y[mask],z[mask]
                    cls=np.asarray(selected.classification)
                    col=np.floor((x-w)/CELL).astype(int)
                    row=np.floor((n-y)/CELL).astype(int).clip(0,ny-1)
                    g,b=cls==2,cls==6
                    np.minimum.at(ground,(row[g],col[g]),z[g])
                    np.maximum.at(roof,(row[b],col[b]),z[b])
                    copied=laspy.ScaleAwarePointRecord.zeros(len(selected),header=header)
                    copied.copy_fields_from(selected)
                    copied.x,copied.y,copied.z=x,y,z
                    writer.write_points(copied)
                    count+=len(selected)
            prev.append(m["processingBounds"])
    finally:
        if writer is not None: writer.close()
    if not count: raise ValueError("No contextual points")
    LOG.info("Context batch: %d non-overlapping point records",count)
    return ground,roof,from_origin(w,n,CELL,CELL),count


def geoms(wfs,key):
    return [clean(shape(f["geometry"])) for f in rw.read_layer(wfs,key)["features"] if f.get("geometry")]


def union_polygons(items):
    return shapely.union_all([p for g in items for p in polygon_parts(clean(g))])


def fill_roof_piece(p):
    closed=p.buffer(.75,join_style=2).buffer(-.75,join_style=2)
    parts=[Polygon(g.exterior,[h for h in g.interiors if Polygon(h).area>=60.])
           for g in polygon_parts(closed)]
    return shapely.union_all(parts).simplify(.3,preserve_topology=True)


def footprint_record(p,parcel_key,areas):
    """One stable, geometry-derived ID; ownership is not the processing tile."""
    p=shapely.normalize(shapely.set_precision(p,.01))
    if p.is_empty or p.area<MIN_FOOTPRINT: return None
    # GeoJSON drops the fixed precision model. Compute the interior point
    # on the same coordinates the seam auditor reads, without rounding
    # the point itself across a half-open sector boundary.
    geometry_bytes=p.wkb
    point=shapely.from_wkb(geometry_bytes).representative_point()
    owner=grid.tile_id(*grid.tile_at(point.x,point.y))
    references=sorted(sid for sid,a in areas.items()
                      if p.intersection(box(*a["meta"]["bounds"])).area>.01)
    if not references: return None
    digest=hashlib.sha256(geometry_bytes).hexdigest()[:24]
    return {"id":"mvd-"+digest,"parcel":str(parcel_key),"owner":owner,
            "references":references,"geometry":p}


def pin_boundary(found, boundary, areas):
    """Use the exact neighboring parcel observation only for a unique overlapping owner."""
    changes = []
    for bid, feature in sorted(boundary.items()):
        if bid in found:
            continue
        props = feature["properties"]
        g = shape(feature["geometry"])
        matches = [r for r in found.values() if r["owner"] == props["owner"]
                   and r["parcel"] == props["parcel"] and r["id"] not in boundary
                   and g.intersection(r["geometry"]).area >= .80 * g.union(r["geometry"]).area]
        if len(matches) != 1:
            raise ValueError(f"Ambiguous or missing boundary evidence for {bid}")
        old = matches[0]
        from regional_seams import canonical_footprint
        canonical_footprint(g, bid)
        refs = sorted(sid for sid, a in areas.items() if g.intersection(box(*a["meta"]["bounds"])).area > .01)
        changes.append(dict(previous=old["id"], id=bid, differenceM2=g.symmetric_difference(old["geometry"]).area))
        del found[old["id"]]
        found[bid] = dict(old, id=bid, geometry=g, references=refs)
    return changes


def build_footprints(wfs,ground,roof,tr,bounds,areas,out,boundary=None):
    mask=ndimage.binary_opening(ndimage.binary_closing(np.isfinite(roof),iterations=1),iterations=1)
    blobs=[clean(shape(g)) for g,v in features.shapes(mask.astype("uint8"),mask=mask,transform=tr) if v==1]
    blobs=[p for g in blobs for p in polygon_parts(g) if p.area>=MIN_FOOTPRINT]
    blob_tree=shapely.STRtree(blobs)
    edge=box(*bounds).boundary
    distance,nearest=ndimage.distance_transform_edt(~np.isfinite(ground),return_indices=True)
    ground_near=ground[tuple(nearest)]
    roof_height=np.full(roof.shape,np.nan)
    valid=np.isfinite(roof)&np.isfinite(ground_near)&(distance*CELL<=40.)
    roof_height[valid]=roof[valid]-ground_near[valid]
    found={}
    edge_rejections=0
    low_rejections=0
    records=rw.read_layer(wfs,"parcels")["features"]
    # Stable ordering when a cadastral view has duplicate PH representations.
    for f in sorted(records,key=lambda x:x["id"]):
        if not f.get("geometry"): continue
        parcel=clean(shape(f["geometry"]))
        ids=blob_tree.query(parcel,predicate="intersects")
        if not len(ids): continue
        for j in ids:
            blob=blobs[j]
            for part in polygon_parts(clean(blob.intersection(parcel))):
                if part.area<MIN_FOOTPRINT: continue
                for p in polygon_parts(clean(fill_roof_piece(part).intersection(parcel))):
                    if p.area<MIN_FOOTPRINT: continue
                    if p.distance(edge) < FOOTPRINT_EDGE_CLEARANCE_M:
                        edge_rejections+=1
                        continue
                    rec=footprint_record(p,f["properties"].get("padron",f["id"]),areas)
                    if rec is None or rec["id"] in found: continue
                    pix=features.geometry_mask([rec["geometry"]],out_shape=roof.shape,transform=tr,invert=True)
                    hh=roof_height[pix & np.isfinite(roof_height)]
                    if len(hh) and np.median(hh)<=2.:
                        low_rejections+=1
                        continue
                    rec["medianHeightM"]=float(np.median(hh)) if len(hh) else None
                    found[rec["id"]]=rec
    # A cadastral view can expose overlapping parcels (e.g. PH). Resolve
    # overlaps once, in deterministic largest-first order, before ownership.
    disjoint={}
    ordered=sorted(found.values(),key=lambda r:(-r["geometry"].area,r["id"]))
    tree=shapely.STRtree([r["geometry"] for r in ordered])
    accepted={}
    overlap_resolved=0
    for i,r in enumerate(ordered):
        g=r["geometry"]
        # Earlier pieces can only occupy the original parcel envelope.
        nearby=[p for j in sorted(tree.query(g)) if j<i for p in accepted[j]]
        accepted[i]=[]
        occupied=shapely.union_all(nearby) if nearby else None
        if nearby and g.intersection(occupied).area>1e-5:
            overlap_resolved+=1
            g=clean(g.difference(occupied))
        for p in polygon_parts(g):
            q=footprint_record(p,r["parcel"],areas)
            if q is None: continue
            q["medianHeightM"]=r["medianHeightM"]
            disjoint[q["id"]]=q
            accepted[i].append(q["geometry"])
    found=disjoint
    replacements=pin_boundary(found,boundary or {},areas)
    owned=[v for v in found.values() if v["owner"] in areas]
    external=[v for v in found.values() if v["owner"] not in areas]
    rows=[{"mvd_id":r["id"],"padron":r["parcel"],"owner":r["owner"],"geometry":r["geometry"]} for r in owned]
    if rows:
        gpd.GeoDataFrame(rows,crs=config.CRS).to_file(out/"footprints.gpkg",layer="footprints",driver="GPKG")
    lc.write_json(out/"footprints.geojson",{"type":"FeatureCollection",
        "crs":{"type":"name","properties":{"name":config.CRS}},
        "features":[{"type":"Feature","id":r["id"],"geometry":mapping(r["geometry"]),
                     "properties":{k:v for k,v in r.items() if k!="geometry"}} for r in found.values()]})
    return {r["id"]:r for r in owned},external,{"boundaryReplacements":replacements,"lidarBlobs":len(blobs),"edgeRejected":edge_rejections,
                                                "lowRejected":low_rejections,"overlapResolved":overlap_resolved,"externalFootprints":len(external)}


def sample_height(a,xy):
    w,s,_,_=a["meta"]["bounds"]
    uv=(xy-np.array([w,s]))/STEP
    # Bilinear interpolation with strict missing-value support. A sample on a
    # shared boundary uses that boundary only, not the neighboring interior.
    uv=np.clip(uv,0,grid.SIZE/STEP)
    ij=np.floor(uv).astype(int)
    ij=np.minimum(ij,a["h"].shape[0]-2)
    t=uv-ij
    x,y=ij[:,0],ij[:,1]
    z=np.stack((a["h"][y,x],a["h"][y,x+1],a["h"][y+1,x],a["h"][y+1,x+1]),axis=1)
    u,v=t[:,0],t[:,1]
    weights=np.stack(((1-u)*(1-v),u*(1-v),(1-u)*v,u*v),axis=1)
    ok=(np.isfinite(z)|(weights<1e-10)).all(axis=1)
    result=(np.where(np.isfinite(z),z,0)*weights).sum(axis=1)
    result[~ok]=np.nan
    return result


def street_polygons(wfs,bounds):
    blocks=union_polygons(geoms(wfs,"blocks"))
    walks=union_polygons(geoms(wfs,"sidewalks")+geoms(wfs,"rambla_sidewalks"))
    walks=clean(walks.difference(blocks))
    green=union_polygons(geoms(wfs,"green"))
    lines=shapely.union_all(geoms(wfs,"streets"))
    # Same documented geometric approximation as the legacy Buceo pipeline.
    road=lines.buffer(9.).difference(shapely.union_all([blocks,walks,green]))
    road=shapely.union_all([road,lines.buffer(3.5).difference(shapely.union_all([blocks,walks]))])
    road=clean(road.difference(walks))
    return road.intersection(box(*bounds)),walks.intersection(box(*bounds))


def rings2d(p):
    rings=[np.asarray(p.exterior.coords)[:-1,:2]]+[np.asarray(h.coords)[:-1,:2] for h in p.interiors]
    return np.vstack(rings),np.cumsum([len(r) for r in rings]).astype(np.uint32)


def drape(a,geom,offset):
    """Intersect with the shared 2 m lattice before triangulating.

    This preserves a common, piecewise-linear elevation on the tile seam.
    Unknown terrain drops whole triangles rather than inventing heights.
    """
    w,s,e,n=a["meta"]["bounds"]
    geom=clean(geom.intersection(box(w,s,e,n)))
    if geom.is_empty: return np.empty((0,3)),np.empty((0,3),dtype=np.uint32),0,0.
    gx,gy=np.meshgrid(np.arange(w,e,STEP),np.arange(s,n,STEP))
    cells=shapely.box(gx.ravel(),gy.ravel(),gx.ravel()+STEP,gy.ravel()+STEP)
    shapely.prepare(geom)
    hits=cells[shapely.intersects(geom,cells)]
    clipped=shapely.intersection(hits,geom)
    vertices,triangles=[],[]
    dropped=0; area=0.; base=0
    for part in clipped:
        for p in polygon_parts(part):
            if p.area<1e-7: continue
            xy,ends=rings2d(p)
            f=earcut.triangulate_float64(xy,ends).reshape(-1,3)
            if not len(f): continue
            z=sample_height(a,xy)+offset
            valid=np.isfinite(z)
            ok=valid[f].all(axis=1)
            dropped+=int((~ok).sum())
            f=f[ok]
            if not len(f): continue
            # Compact away missing vertices (no NaN exported).
            used,inv=np.unique(f,return_inverse=True)
            v=np.column_stack([xy[used,0]-w,z[used],-(xy[used,1]-s)])
            f=inv.reshape(-1,3)
            cross=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])
            flip=cross[:,1]<0
            f[flip]=f[flip][:,::-1]
            area+=np.abs(cross[:,1]).sum()*.5
            vertices.append(v); triangles.append(f+base); base+=len(v)
    return (np.vstack(vertices) if vertices else np.empty((0,3)),
            np.vstack(triangles).astype(np.uint32) if triangles else np.empty((0,3),np.uint32),
            dropped,float(area))


def boundary_segments(a,v,f,axis,side):
    """Extract actual emitted triangle edges on a core boundary."""
    k=0 if axis=="x" else 2
    along=2 if axis=="x" else 0
    edge=(grid.SIZE if side=="east" else 0.) if axis=="x" else (-grid.SIZE if side=="north" else 0.)
    mask=np.isclose(v[:,k],edge,rtol=0,atol=1e-6)
    segments=[]
    for pair in np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]):
        if mask[pair].all():
            p,q=v[pair]
            t0,t1=p[along],q[along]
            if abs(t0-t1)<1e-7: continue
            if t0>t1: t0,t1,p,q=t1,t0,q,p
            segments.append([float(t0),float(t1),float(p[1]),float(q[1])])
    return segments


def compare_edges(left,right):
    """Compare the union of emitted edge intervals and heights, including T-junctions."""
    a=shapely.union_all([LineString([(t0,0),(t1,0)]) for t0,t1,_,_ in left])
    b=shapely.union_all([LineString([(t0,0),(t1,0)]) for t0,t1,_,_ in right])
    # Round endpoints to micrometres to suppress intersection representation noise.
    a=shapely.set_precision(a,1e-5); b=shapely.set_precision(b,1e-5)
    mismatch=float(a.symmetric_difference(b).length)
    endpoints=sorted(set(round(t,6) for seg in left+right for t in seg[:2]))
    def heights(segs,t):
        return [z0+(z1-z0)*(t-t0)/(t1-t0) for t0,t1,z0,z1 in segs if t0-1e-5<=t<=t1+1e-5]
    differences=[]
    for t in endpoints:
        x,y=heights(left,t),heights(right,t)
        if x and y: differences.append(max(abs(i-j) for i in x for j in y))
    maxz=max(differences,default=0.)
    return {"leftLengthM":float(a.length),"rightLengthM":float(b.length),
            "unmatchedLengthM":mismatch,"maxHeightDifferenceM":maxz,
            "comparedEndpoints":len(differences),"passed":mismatch<=.01 and maxz<=ra.SEAM_TOLERANCE}


def faces_of(g):
    b=g["boundaries"]; kind=g["type"]
    if kind in ("MultiSurface","CompositeSurface"):
        yield from b
    elif kind=="Solid":
        for shell in b: yield from shell
    elif kind in ("MultiSolid","CompositeSolid"):
        for solid in b:
            for shell in solid: yield from shell
    else:
        raise ValueError(f"Unsupported Roofer geometry: {kind}")


def triangulate_face(rings):
    if not rings or len(rings[0])<3: return None
    outer=rings[0]
    centered=outer-outer[0]
    normal=np.cross(centered,np.roll(centered,-1,axis=0)).sum(axis=0)
    if np.linalg.norm(normal)<1e-9: return None
    v=np.vstack(rings)
    p=np.delete(v,int(np.argmax(np.abs(normal))),axis=1)
    ends=np.cumsum([len(r) for r in rings]).astype(np.uint32)
    f=earcut.triangulate_float64(p,ends).reshape(-1,3)
    if not len(f): return None
    n=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])
    valid=np.linalg.norm(n,axis=1)>1e-8
    f,n=f[valid],n[valid]
    flip=n@normal<0
    f[flip]=f[flip][:,::-1]
    return v,f


def read_roofer(out,footprints,areas):
    """Select the highest admissible LoD per feature; retain rejected evidence.

    A geometrically unusable individual reconstruction is a coverage gap,
    not an excuse to fabricate a height or abandon all other buildings.
    Malformed CityJSON, unexpected identities and invalid coordinates remain
    hard failures. The original coverage and successful-model requirements
    still apply to the whole regional batch.
    """
    meshes={sid:[] for sid in areas}
    seen={}; missing=[]; empty=[]
    files=sorted(out.rglob("*.city.jsonl")) or sorted(out.rglob("*.jsonl"))
    if not files: raise ValueError("Roofer produced no CityJSONSeq")
    for file in files:
        with file.open() as fh:
            header=json.loads(fh.readline())
            transform=header["transform"]
            scale,translate=np.array(transform["scale"]),np.array(transform["translate"])
            if scale.shape!=(3,) or translate.shape!=(3,) or not np.isfinite(scale).all() or not np.isfinite(translate).all() or np.any(scale<=0):
                raise ValueError("Invalid CityJSON transform")
            for line in fh:
                feature=json.loads(line)
                bid=str(feature["id"])
                if bid not in footprints or bid in seen:
                    raise ValueError(f"Unexpected/duplicate Roofer output ID {bid}")
                rec=footprints[bid]
                common={"id":bid,"parcel":rec["parcel"],"owner":rec["owner"],"references":rec["references"]}
                vertices=np.asarray(feature["vertices"],dtype=float).reshape(-1,3)*scale+translate
                if not np.isfinite(vertices).all(): raise ValueError(f"Invalid CityJSON coordinates {bid}")
                geometries=[g for obj in feature["CityObjects"].values() for g in obj.get("geometry",[])
                            if g.get("lod") is not None]
                lods=sorted({str(g["lod"]) for g in geometries},key=float,reverse=True)
                building=next((obj for obj in feature["CityObjects"].values()
                               if obj.get("type")=="Building"),{})
                attrs=building.get("attributes",{})
                failures=[]
                accepted=None
                for lod in lods:
                    vv,ff=[],[]; base=0
                    for g in geometries:
                        if str(g["lod"])!=lod: continue
                        for face in faces_of(g):
                            if any(type(i) is not int or i<0 or i>=len(vertices) for ring in face for i in ring):
                                raise ValueError(f"Invalid Roofer vertex index {bid}")
                            result=triangulate_face([vertices[r] for r in face])
                            if result is None: continue
                            v,f=result
                            if len(f):
                                vv.append(v); ff.append(f+base); base+=len(v)
                    if not vv or not ff:
                        failures.append({"lod":lod,"reason":"no-mesh"}); continue
                    v=np.vstack(vv); f=np.vstack(ff).astype(np.uint32)
                    if not np.isfinite(v).all() or not len(f):
                        raise ValueError(f"Invalid building mesh {bid}")
                    height=float(np.ptp(v[:,2]))
                    if not .2<height<300.:
                        failures.append({"lod":lod,"reason":"implausible-height","heightM":height}); continue
                    w,s,e,n=rec["geometry"].bounds
                    if v[:,0].min()<w-2 or v[:,0].max()>e+2 or v[:,1].min()<s-2 or v[:,1].max()>n+2:
                        failures.append({"lod":lod,"reason":"outside-footprint-tolerance"}); continue
                    if attrs.get("rf_success") is not True:
                        failures.append({"lod":lod,"reason":"roofer-unsuccessful"}); continue
                    accepted=(lod,v,f,height); break
                if accepted is None:
                    failures=failures or [{"lod":None,"reason":"no-lod"}]
                    seen[bid]={**common,"lod":None,"status":"rejected","lodRejections":failures,
                               "rooferSuccess":attrs.get("rf_success")}
                    empty.append(bid)
                    LOG.warning("Rejected reconstruction %s: %s",bid,failures)
                    continue
                lod,v,f,height=accepted
                if failures: LOG.warning("Lower LoD selected for %s: %s",bid,failures)
                a=areas[rec["owner"]]
                ox,oy=a["meta"]["bounds"][:2]
                local=np.column_stack([v[:,0]-ox,v[:,2],-(v[:,1]-oy)])
                mesh={"id":bid,"v":local,"f":f,"color":COLOR["building"]}
                meshes[rec["owner"]].append(mesh)
                rmse=attrs.get("rf_rmse_lod"+lod.replace(".",""))
                rmse=float(rmse) if rmse is not None and np.isfinite(float(rmse)) else None
                quality={"rooferSuccess":attrs.get("rf_success"),"extrusionMode":attrs.get("rf_extrusion_mode"),
                         "forceLod11":attrs.get("rf_force_lod11"),"pointcloudUnusable":attrs.get("rf_pointcloud_unusable"),
                         "fitRmseM":rmse,"lodRejections":failures,"reviewRequired":bool(failures or lod!="2.2" or attrs.get("rf_success") is not True
                             or attrs.get("rf_force_lod11") or attrs.get("rf_pointcloud_unusable") or
                             rmse is None or rmse>ROOFER_REVIEW_RMSE_M)}
                seen[bid]={**common,"lod":lod,"heightM":height,"triangles":len(f),
                           "quality":quality,"status":"mesh"}
    missing=sorted(set(footprints)-set(seen))
    return meshes,seen,missing,empty


def summarize_quality(seen):
    models=[m for m in seen.values() if m["status"]=="mesh"]
    rmse=[m["quality"]["fitRmseM"] for m in models if m["quality"]["fitRmseM"] is not None]
    return {"reviewThresholdM":ROOFER_REVIEW_RMSE_M,
            "rooferSuccessCount":sum(m["quality"]["rooferSuccess"] is True for m in models),
            "fitRmseMedianM":float(np.median(rmse)) if rmse else None,
            "fitRmseP95M":float(np.percentile(rmse,95)) if rmse else None,
            "fitRmseMaxM":max(rmse,default=None),
            "reviewRequired":[{"id":m["id"],"owner":m["owner"],"parcel":m["parcel"],**m["quality"]}
                              for m in models if m["quality"]["reviewRequired"]],
            "fitMetricIsAdvisory":True}


def write_glb(path,parts):
    """One named glTF node per building or surface, with independent indices."""
    doc={"asset":{"version":"2.0","generator":"Montevideo Drive regional urban"},
         "scene":0,"scenes":[{"nodes":[]}],"nodes":[],"meshes":[],"materials":[],
         "buffers":[{"byteLength":0}],"bufferViews":[],"accessors":[]}
    chunks=[]; offset=0
    def add(array,component,kind,target,minmax=False):
        nonlocal offset
        ar=np.ascontiguousarray(array)
        view=len(doc["bufferViews"])
        doc["bufferViews"].append({"buffer":0,"byteOffset":offset,"byteLength":ar.nbytes,"target":target})
        chunks.append(ar.tobytes()); offset+=ar.nbytes
        ac={"bufferView":view,"componentType":component,"count":len(ar),"type":kind}
        if minmax: ac.update(min=ar.min(0).tolist(),max=ar.max(0).tolist())
        doc["accessors"].append(ac)
        return len(doc["accessors"])-1
    for part in parts:
        v=np.asarray(part["v"],dtype="<f4"); f=np.asarray(part["f"],dtype="<u4")
        if not len(f): continue
        if not np.isfinite(v).all() or f.max()>=len(v): raise ValueError("Invalid GLB geometry")
        normals=np.zeros_like(v)
        fn=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])
        for i in range(3): np.add.at(normals,f[:,i],fn)
        length=np.linalg.norm(normals,axis=1); good=length>1e-9
        normals[good]/=length[good,None]; normals[~good]=[0,1,0]
        pos=add(v,5126,"VEC3",34962,True); norm=add(normals,5126,"VEC3",34962)
        idx=add(f.ravel(),5125,"SCALAR",34963)
        mat=len(doc["materials"])
        doc["materials"].append({"pbrMetallicRoughness":{"baseColorFactor":part["color"],"metallicFactor":0.,"roughnessFactor":.9},"doubleSided":True})
        doc["meshes"].append({"primitives":[{"attributes":{"POSITION":pos,"NORMAL":norm},"indices":idx,"material":mat}]})
        doc["nodes"].append({"name":part["id"],"mesh":len(doc["meshes"])-1})
        doc["scenes"][0]["nodes"].append(len(doc["nodes"])-1)
    if not chunks:
        # A valid empty scene, never synthetic geometry or a missing asset.
        data=json.dumps({"asset":doc["asset"],"scene":0,"scenes":[{}]},separators=(",",":")).encode()
        data+=b" "*(-len(data)%4)
        path.write_bytes(struct.pack("<4sII",b"glTF",2,20+len(data))+struct.pack("<I4s",len(data),b"JSON")+data)
        return False
    doc["buffers"][0]["byteLength"]=offset
    encoded=json.dumps(doc,separators=(",",":")).encode(); encoded+=b" "*(-len(encoded)%4)
    blob=b"".join(chunks)
    path.write_bytes(struct.pack("<4sII",b"glTF",2,12+8+len(encoded)+8+len(blob))
                     +struct.pack("<I4s",len(encoded),b"JSON")+encoded
                     +struct.pack("<I4s",len(blob),b"BIN\0")+blob)
    return True


def footprint_overlaps(footprint_geoms):
    """Report rounding-only overlaps separately; never accept interior overlaps."""
    tree=shapely.STRtree(footprint_geoms)
    total=residual=rounding=0.
    interior_pairs=0
    for i,g in enumerate(footprint_geoms):
        for j in tree.query(g,predicate="intersects"):
            if j<=i: continue
            intersection=g.intersection(footprint_geoms[j]); area=intersection.area
            total+=area
            if area>TOPOLOGY_EPS_M2 and boundary_sliver(g,footprint_geoms[j],intersection):
                rounding+=area
            else:
                residual+=area
                interior_pairs+=area>.01
    return {"totalM2":total,"quantizationSliversM2":rounding,
            "residualM2":residual,"interiorOverlapPairs":interior_pairs}


def core_layers_valid(report):
    evidence=report["emptyBuildingEvidence"]
    # A core with candidate buildings must reconstruct at least one of them;
    # otherwise require negligible unexplained classified roof area.
    buildings_ok=(report["buildings"]>0 if report["footprints"] else
                  report["buildings"]==0 and evidence["unaccountedRoofPixels"]*evidence["pixelAreaM2"]<MIN_FOOTPRINT)
    return buildings_ok and all(
        (v["triangles"]>0 if v["sourceAreaM2"]>.01 else
         v["triangles"]==0 and v["droppedTrianglesMissingTerrain"]==0)
        for v in report["surfaces"].values())


def run(area_path,out,roofer,jobs, *, acquire=None, boundary=None):
    areas,core,bounds=load_areas(area_path)
    if out.exists(): raise FileExistsError("Choose a fresh output directory")
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=out.name+".",dir=out.parent) as tmp:
        batch=Path(tmp)/"batch"; batch.mkdir()
        wfs=batch/"wfs"
        sources=(acquire or rw.acquire)(bounds,wfs)
        ground,roof,tr,points=merge_context(areas,bounds,batch/"context.laz")
        footprints,external,fp_stats=build_footprints(wfs,ground,roof,tr,bounds,areas,batch,boundary)
        roofer_out=batch/"roofer"
        roofer_out.mkdir()
        cmd=[roofer,"--lod12","--lod22","--id-attribute","mvd_id","-j",str(jobs),
             str(batch/"context.laz"),str(batch/"footprints.gpkg"),str(roofer_out)]
        LOG.info("Roofer: %d owned footprints",len(footprints))
        if footprints:
            subprocess.run(cmd,check=True)
            models,seen,missing,empty=read_roofer(roofer_out,footprints,areas)
        else:
            models,seen,missing,empty={sid:[] for sid in areas},{},[],[]
        for bid in missing:
            r=footprints[bid]
            seen[bid]={"id":bid,"owner":r["owner"],"parcel":r["parcel"],"references":r["references"],
                       "lod":None,"status":"no-output","lodRejections":[{"lod":None,"reason":"roofer-output-missing"}]}
        road,walks=street_polygons(wfs,bounds)
        surface={"road":road,"sidewalk":walks}
        overlap=float(road.intersection(walks).area)
        edges={}; reports=[]
        for sid,a in areas.items():
            target=batch/sid; target.mkdir()
            mesh_models=models[sid]
            write_glb(target/"buildings.glb",mesh_models)
            # Owned building geometry is not clipped at the sector boundary.
            # Other sectors carry references; external owners remain explicit.
            owned_info=[m for m in seen.values() if m.get("owner")==sid]
            model_info=[m for m in owned_info if m["status"]=="mesh"]
            ref_info=[{"id":r["id"],"owner":r["owner"],"status":seen.get(r["id"],{}).get("status","external-or-missing")}
                      for r in list(footprints.values())+external if sid in r["references"] and r["owner"]!=sid]
            sm={}; parts=[]; edges[sid]={}
            for kind,g in surface.items():
                v,f,dropped,area=drape(a,g,ROAD_Z if kind=="road" else WALK_Z)
                if len(f): parts.append({"id":kind,"v":v,"f":f,"color":COLOR[kind]})
                expected=float(g.intersection(box(*a["meta"]["bounds"])).area)
                sm[kind]={"triangles":len(f),"meshAreaM2":area,"sourceAreaM2":expected,
                          "droppedTrianglesMissingTerrain":dropped,
                          "coverage":area/expected if expected else None}
                edges[sid][kind]={
                    side:boundary_segments(a,v,f,axis,side)
                    for side,axis in [("east","x"),("west","x"),("north","y"),("south","y")]}
            write_glb(target/"streets.glb",parts)
            # Distinguish an observed empty core from reconstruction failure.
            # Roof pixels explained by buildings owned in neighbouring cores
            # are not evidence for an additional building in this one.
            core_mask=features.geometry_mask([box(*a["meta"]["bounds"])],out_shape=roof.shape,transform=tr,invert=True)
            other=[r["geometry"] for r in list(footprints.values())+external
                   if r["owner"]!=sid and sid in r["references"]]
            explained=features.geometry_mask(other,out_shape=roof.shape,transform=tr,invert=True) if other else np.zeros(roof.shape,bool)
            unaccounted=int(np.count_nonzero(core_mask & np.isfinite(roof) & ~explained))
            empty_building_evidence={"classifiedRoofPixels":int(np.count_nonzero(core_mask & np.isfinite(roof))),
                                     "unaccountedRoofPixels":unaccounted,
                                     "pixelAreaM2":CELL*CELL}
            manifest={"kind":"regional-urban","schemaVersion":1,"grid":grid.GRID,
                      "id":sid,"bounds":a["meta"]["bounds"],"origin":a["meta"]["origin"],
                      "verticalReference":a["meta"]["verticalReference"],
                      "buildingFile":"buildings.glb",
                      "streetFile":"streets.glb",
                      "emptyBuildingEvidence":empty_building_evidence,
                      "ownedBuildings":owned_info,"buildingReferences":ref_info,"surfaces":sm}
            lc.write_json(target/"urban.json",manifest)
            reports.append({"id":sid,"footprints":sum(r["owner"]==sid for r in footprints.values()),
                            "buildings":len(model_info),"buildingTriangles":sum(m["triangles"] for m in model_info),
                            "buildingReferences":len(ref_info),"surfaces":sm,"emptyBuildingEvidence":empty_building_evidence})
        seams=[]
        for sid,a in areas.items():
            ix,iy=a["index"]
            for dx,dy,left,right in [(1,0,"east","west"),(0,1,"north","south")]:
                other=grid.tile_id(ix+dx,iy+dy)
                if other not in areas: continue
                for kind in surface:
                    checked=compare_edges(edges[sid][kind][left],edges[other][kind][right])
                    seams.append({"tiles":[sid,other],"surface":kind,**checked})
        # No duplicate building ownership: each model has exactly one node in
        # the owner tile, with references rather than duplicate meshes.
        owned_ids=[p["id"] for group in models.values() for p in group]
        duplicate_count=len(owned_ids)-len(set(owned_ids))
        crossing=[r for r in footprints.values() if len(r["references"])>1]
        lod_counts={}
        for m in seen.values():
            if m["status"]=="mesh": lod_counts[m["lod"]]=lod_counts.get(m["lod"],0)+1
        footprint_geoms=[r["geometry"] for r in footprints.values()]
        fp_overlap=footprint_overlaps(footprint_geoms)
        report={"kind":"regional-urban-validation","schemaVersion":1,
                "sources":sources,"contextPoints":points,"footprints":len(footprints),
                "footprintStats":fp_stats,"footprintOverlapM2":fp_overlap["totalM2"],"footprintOverlapEvidence":fp_overlap,
                "reconstructedBuildings":len(owned_ids),"lodCounts":lod_counts,
                "buildingQuality":summarize_quality(seen),
                "missingModels":missing,"emptyModels":empty,
                "rejectedModels":[m for m in seen.values() if m["status"]!="mesh"],
                "lowerLodFallbacks":[{"id":m["id"],"lod":m["lod"],"rejections":m["quality"]["lodRejections"]}
                                     for m in seen.values() if m["status"]=="mesh" and m["quality"]["lodRejections"]],
                "duplicateBuildingIds":duplicate_count,
                "crossSectorOwnedBuildings":len(crossing),"externalOwnerFootprints":[{"id":r["id"],"owner":r["owner"],"references":r["references"]} for r in external],
                "roadSidewalkOverlapM2":overlap,"sectors":reports,"seams":seams}
        report["passed"]=bool((len(areas)==1 or seams) and all(x["passed"] for x in seams)
            and duplicate_count==0 and overlap<=.01 and fp_overlap["residualM2"]<=.1
            and fp_overlap["interiorOverlapPairs"]==0
            and len(owned_ids)>=.8*len(footprints) and (not footprints or lod_counts.get("2.2",0)>0)
            and report["buildingQuality"]["rooferSuccessCount"]==len(owned_ids)
            and all(core_layers_valid(r) for r in reports))
        lc.write_json(batch/"report.json",report)
        batch.rename(out)
    return report


def main():
    logging.basicConfig(level=logging.INFO,format="%(levelname)s %(message)s")
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--boundary",type=Path)
    p.add_argument("--area",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--roofer",default=config.ROOFER_BIN)
    p.add_argument("--jobs",type=int,default=2)
    p.add_argument("--require-validation",action="store_true")
    args=p.parse_args()
    report=run(args.area,args.out,args.roofer,args.jobs,boundary=json.loads(args.boundary.read_text()) if args.boundary else None)
    print(json.dumps(report,indent=2))
    if args.require_validation and not report["passed"]: raise SystemExit("Urban validation failed; inspect report")


if __name__=="__main__":
    main()

"""Position municipal street furniture and LiDAR vegetation on regional terrain.

Real source positions and evidence are retained. Preview GLBs use shared
illustrative models; the production renderer may instantiate richer models
for the same instance descriptors later.
"""
import argparse
from collections import Counter
from functools import cached_property
import hashlib
import json
import logging
import math
from pathlib import Path
import tempfile

import laspy
import numpy as np
from scipy import ndimage
import shapely
from shapely.geometry import Point, box, shape
from shapely.ops import nearest_points

import lidar_catalog as lc
import regional_area as ra
import regional_urban as u
import regional_wfs as rw
import regional_props_mesh as mesh
import regional_props_spatial as spatial
import regional_props_pedestrian as pedestrian
import regional_props_navigation as navigation
import world_grid as grid

LOG=logging.getLogger(__name__)
CELL=.5
LAYERS={"trees":"tree","palms":"palm","lamps":"lamp","containers":"container",
        "bus_stops":"bus_stop","bike_racks":"bike_rack"}
MAX_MOVE=spatial.MAX_MOVE
REF=Path(__file__).parent/"reference"
MAX_CANOPY_HEIGHT=30.
MIN_CANOPY_HEIGHT=2.5


def stable_id(source,fid):
    return "prop-"+hashlib.sha256(f"{source}:{fid}".encode()).hexdigest()[:24]


def parse_height(value, minimum=1., maximum=30.):
    try:
        v=float(str(value).replace(",","."))
        return v if math.isfinite(v) and minimum<=v<=maximum else None
    except (TypeError,ValueError):
        return None


def points_of(feature):
    g=feature.get("geometry")
    if not g: return []
    if g["type"]=="Point":
        return [g["coordinates"][:2]]
    if g["type"]=="MultiPoint":
        return sorted(p[:2] for p in g["coordinates"])
    return []


def canopy_raster(cloud,bounds):
    w,s,e,n=bounds
    nx,ny=round((e-w)/CELL),round((n-s)/CELL)
    ground=np.full((ny,nx),np.inf)
    top=np.full((ny,nx),-np.inf)
    with laspy.open(cloud) as reader:
        for pts in reader.chunk_iterator(ra.CHUNK_POINTS):
            x,y,z=map(np.asarray,(pts.x,pts.y,pts.z))
            cls=np.asarray(pts.classification)
            keep=(x>=w)&(x<e)&(y>=s)&(y<n)&np.isfinite(z)
            x,y,z,cls=x[keep],y[keep],z[keep],cls[keep]
            i=np.floor((x-w)/CELL).astype(np.intp).clip(0,nx-1)
            j=np.floor((y-s)/CELL).astype(np.intp).clip(0,ny-1)
            g=cls==2; veg=np.isin(cls,[3,4,5])
            np.minimum.at(ground,(j[g],i[g]),z[g])
            np.maximum.at(top,(j[veg],i[veg]),z[veg])
    valid_ground=np.isfinite(ground)
    if not valid_ground.any(): raise ValueError("No class-2 ground in vegetation context")
    dist,idx=ndimage.distance_transform_edt(~valid_ground,return_indices=True)
    near=ground[tuple(idx)]
    valid=np.isfinite(top)&(dist*CELL<=32)
    chm=np.zeros(ground.shape,np.float32)
    chm[valid]=np.clip(top[valid]-near[valid],0,100)
    chm=ndimage.grey_closing(chm,size=3)
    return chm,{"groundCells":int(valid_ground.sum()),"vegetationCells":int(valid.sum()),
                "canopyCells":int((chm>=MIN_CANOPY_HEIGHT).sum())}


def crown_at(chm,bounds,x,y,search=2.5):
    w,s,_,_=bounds
    col=int(math.floor((x-w)/CELL));row=int(math.floor((y-s)/CELL))
    radius=math.ceil(search/CELL)
    r0,r1=max(0,row-radius),min(chm.shape[0],row+radius+1)
    c0,c1=max(0,col-radius),min(chm.shape[1],col+radius+1)
    if r0>=r1 or c0>=c1: return None
    window=chm[r0:r1,c0:c1]
    iy,ix=np.indices(window.shape)
    xx=w+(c0+ix+.5)*CELL; yy=s+(r0+iy+.5)*CELL
    # Circle instead of treating diagonal cells as within the search distance.
    vals=np.where((xx-x)**2+(yy-y)**2<=search**2,window,0)
    ir,ic=np.unravel_index(np.argmax(vals),vals.shape)
    h=float(vals[ir,ic]); rr,cc=ir+r0,ic+c0
    if not MIN_CANOPY_HEIGHT<=h<=MAX_CANOPY_HEIGHT: return None
    k=round(8/CELL)
    rs,re=max(0,rr-k),min(chm.shape[0],rr+k+1)
    cs,ce=max(0,cc-k),min(chm.shape[1],cc+k+1)
    labels,_=ndimage.label(chm[rs:re,cs:ce]>.45*h)
    lab=labels[rr-rs,cc-cs]
    if not lab: return None
    area=float((labels==lab).sum())*CELL**2
    rad=float(np.clip(math.sqrt(area/math.pi),.7,min(7.,.45*h+.8)))
    return {"height":h,"radius":rad,"peak":[w+(cc+.5)*CELL,s+(rr+.5)*CELL]}


def canopy_peaks(chm,bounds):
    """Deterministic local maxima; these are inferred crowns, not surveyed trunks."""
    w,s,_,_=bounds
    high=(chm>=4.)&(chm<=MAX_CANOPY_HEIGHT)
    peak=high&(chm==ndimage.maximum_filter(chm,size=9))
    labels,n=ndimage.label(peak)
    result=[]
    for lab,sl in enumerate(ndimage.find_objects(labels),start=1):
        if sl is None: continue
        ii,jj=np.nonzero(labels[sl]==lab)
        row=ii+sl[0].start;col=jj+sl[1].start
        h=chm[row,col]
        k=int(np.argmax(h))
        x=w+(col[k]+.5)*CELL;y=s+(row[k]+.5)*CELL
        crown=crown_at(chm,bounds,x,y,search=.51)
        if crown is not None: result.append((float(x),float(y),crown))
    return sorted(result,key=lambda p:(-p[2]["height"],p[0],p[1]))


def source_candidates(wfs,bounds,chm):
    items=[]; rejected=[]; layer_stats={}
    for layer,kind in LAYERS.items():
        data=rw.read_layer(wfs,layer);source=data["source"];total=0
        for feature in sorted(data["features"],key=lambda f:f["id"]):
            properties=feature.get("properties") or {}
            positions=points_of(feature)
            if not positions:
                rejected.append({"source":source,"sourceId":feature["id"],"reason":"unsupported-or-missing-point"})
            for k,xy in enumerate(positions):
                x,y=map(float,xy)
                if not math.isfinite(x) or not math.isfinite(y): continue
                if not box(*bounds).covers(Point(x,y)): continue
                total+=1
                native_id=str(feature["id"])
                # Some GeoServer views emit per-request fid-- identifiers.
                # Fall back to source XY at centimetre resolution for such IDs.
                key=(f"{x:.2f},{y:.2f}" if native_id.startswith("fid--") else native_id)+f":{k}"
                candidate={"id":stable_id(source,key),"kind":kind,"sourceId":native_id,"source":source,
                           "sourcePosition":[x,y],"positionXY":[x,y],"evidence":"municipal-inventory",
                           "nativeIdStable":not native_id.startswith("fid--")}
                if kind=="palm":
                    status=str(properties.get("Sintomas_M") or "").casefold()
                    if status in ("muerta","retirada"):
                        rejected.append({**candidate,"reason":"municipal-palm-not-alive"});continue
                    candidate["species"]=properties.get("Especie_d")
                elif kind=="tree":
                    candidate["species"]=properties.get("nom_comun")
                if kind in ("tree","palm"):
                    crown=crown_at(chm,bounds,x,y,search=1.75 if kind=="palm" else 2.5)
                    candidate["inventoryHeightM"]=parse_height(properties.get("altura"))
                    if crown:
                        candidate.update(heightM=crown["height"],radiusM=crown["radius"],
                                         heightSource="lidar-2024-canopy",canopyPeak=crown["peak"],
                                         evidence="municipal-and-lidar")
                    else:
                        h=candidate["inventoryHeightM"] or (8. if kind=="palm" else 7.5)
                        candidate.update(heightM=h,radiusM=min(3.5,max(1.1,h*.25)),
                                         heightSource="municipal-height" if candidate["inventoryHeightM"] else "generic-estimate")
                        # Inventory is newer than the 2024 LiDAR in some cases;
                        # retain inventory-only records as provisional not measured.
                        candidate["reviewReason"]="no-matching-2024-canopy"
                elif kind=="lamp":
                    h=parse_height(properties.get("altura"),minimum=2.,maximum=20.)
                    candidate.update(heightM=h or 7.5,heightSource="municipal-height" if h else "generic-estimate")
                elif kind=="bus_stop":
                    ref=properties.get("refugio")
                    value=str(ref or "").strip().casefold()
                    candidate["shelter"]=value in ("bueno","regular","malo","si","sí","1","true")
                    candidate["shelterEvidence"]=ref
                    candidate["shelterStatus"]="reported-present" if candidate["shelter"] else (
                        "reported-absent" if value in ("no","0","sin refugio","false") else "not-confirmed")
                items.append(candidate)
        layer_stats[layer]={"source":source,"features":data["numberReturned"],"pointsInContext":total,
                            "availability":data.get("availability","available")}
        # Do not replace a successfully returned empty catalog. The fallback
        # is an explicit immutable legacy municipal-derived Buceo snapshot.
        if data.get("availability")=="unavailable" and layer=="containers":
            snapshot=json.loads((REF/"regional_containers.json").read_text())
            if snapshot["crs"]!=grid.GRID["crs"]: raise ValueError("Legacy container CRS mismatch")
            count=0
            for record in snapshot["points"]:
                x,y=record["x"],record["y"]
                if not box(*bounds).covers(Point(x,y)): continue
                count+=1
                items.append({"id":stable_id("legacy-buceo-container",f"{x:.2f},{y:.2f}"),
                              "kind":"container","sourceId":None,
                              "source":snapshot["source"],"sourceRevision":snapshot["sourceRevision"],
                              "sourcePosition":[x,y],"positionXY":[x,y],
                              "legacyHeadingRad":record["legacyHeadingRad"],
                              "evidence":"legacy-municipal-derived",
                              "reviewReason":"live-container-inventory-unavailable"})
            layer_stats[layer]["legacyFallbackPointsInContext"]=count
    return items,rejected,layer_stats


def vegetation_order(items,chm,bounds):
    """Separate municipal inventory positions from inferred canopy-only points."""
    veg=[p for p in items if p["kind"] in ("tree","palm")]
    others=[p for p in items if p["kind"] not in ("tree","palm")]
    # Prefer the dedicated palm inventory when it overlaps a tree record.
    veg.sort(key=lambda p:(p["kind"]!="palm",p["evidence"]!="municipal-and-lidar",p["id"]))
    keep=[];suppressed=[]
    for p in veg:
        duplicate=next((q for q in keep if math.dist(p["positionXY"],q["positionXY"])
                        <(2.5 if "palm" in (p["kind"],q["kind"]) and p["kind"]!=q["kind"] else 1.25)),None)
        if duplicate:
            suppressed.append({**p,"reason":"nearby-municipal-vegetation","duplicateOf":duplicate["id"]})
        else: keep.append(p)
    infer=[]
    for x,y,crown in canopy_peaks(chm,bounds):
        if any(math.dist([x,y],q["positionXY"])<max(2.5,min(5.,q.get("radiusM",2.)*.8+1.))
               for q in keep+infer):
            continue
        infer.append({"id":stable_id("lidar2024-canopy",f"{x:.2f},{y:.2f}"),"kind":"tree",
                      "source":"IM LiDAR 2024 class 3/4/5","sourceId":None,
                      "sourcePosition":[x,y],"positionXY":[x,y],"heightM":crown["height"],
                      "radiusM":crown["radius"],"heightSource":"lidar-2024-canopy",
                      "canopyPeak":crown["peak"],"evidence":"inferred-lidar-canopy",
                      "reviewReason":"canopy-peak-not-surveyed-trunk"})
    return others+keep+infer,suppressed


def polygonal_surface(geometry):
    """Discard zero-area clipping fragments before measuring a curb boundary.

    GEOS returns no boundary for mixed GeometryCollections. Urban triangle
    export already ignores non-polygonal fragments; use that same area here.
    """
    if geometry.is_empty or geometry.geom_type in ("Polygon","MultiPolygon"): return geometry
    return u.union_polygons([geometry])


class PlacementGeometry:
    """Reuse invariant batch geometry; all placement tolerances stay unchanged."""
    def __init__(self,road,walks,buildings):
        self.road,self.walks=polygonal_surface(road),polygonal_surface(walks)
        self.buildings=buildings
        self.building_clearance=buildings.buffer(.15)
        # Prepared GEOS predicates retain contains/covers boundary semantics.
        for geometry in (self.road,self.walks,self.buildings,self.building_clearance):
            shapely.prepare(geometry)

    @cached_property
    def walk_boundary(self):
        return self.walks.boundary

    @cached_property
    def road_boundary(self):
        return self.road.boundary

    @cached_property
    def safe_walk(self):
        # The costly constructive operations only need to run once, and
        # only if an inventory point actually requires a sidewalk snap.
        return self.walks.buffer(-.20).difference(self.buildings.buffer(.2)).difference(self.road.buffer(.10))


def position_candidate(item,road,walks,buildings,*,geometry=None):
    """Return retained position or a reason. Never silently move a source far."""
    g=geometry if geometry is not None else PlacementGeometry(road,walks,buildings)
    p=Point(*item["positionXY"]); q=p; kind=item["kind"]
    inferred=item["evidence"]=="inferred-lidar-canopy"
    if g.building_clearance.covers(p): return None,"building-overlap"
    if not g.road.is_empty and g.road.contains(p):
        if kind=="container":
            if g.road_boundary.distance(p)>3.: return None,"container-deep-in-road"
        elif inferred:
            return None,"inferred-canopy-on-road"
        elif kind in MAX_MOVE:
            safe=g.safe_walk
            if safe.is_empty: return None,"no-safe-sidewalk"
            q=nearest_points(p,safe)[1]
            if p.distance(q)>MAX_MOVE[kind]: return None,"road-conflict-outside-snap-limit"
        else:
            return None,"road-conflict"
    if g.building_clearance.covers(q): return None,"building-overlap-after-placement"
    if kind!="container" and g.road.contains(q): return None,"road-conflict-after-placement"
    return q,None


def heading_to_street(p,lines):
    if lines.is_empty: return 0.,"not-available"
    q=nearest_points(p,lines)[1]
    if p.distance(q)<.1: return 0.,"not-available"
    return math.atan2(q.y-p.y,q.x-p.x),"inferred-nearest-road"


def owned_position(p,areas):
    owner=grid.tile_id(*grid.tile_at(p.x,p.y))
    return owner if owner in areas else None


def prototype_for(item):
    kind=item["kind"]
    if kind in ("tree","palm"):
        return kind,[item["radiusM"],item["heightM"],item["radiusM"]]
    if kind=="lamp": return kind,[1.,item["heightM"],1.]
    if kind=="bus_stop":
        shelter=item["shelter"] and not item.get("shelterWithheld")
        return ("bus_shelter" if shelter else "bus_stop"),[1.,1.,1.]
    return kind,[1.,1.,1.]


def placed_instance(item,q,owner,areas,geometry,lines,correction):
    road,walks=geometry.road,geometry.walks
    a=areas[owner]
    origin=a["meta"]["origin"]
    z=float(u.sample_height(a,np.array([[q.x,q.y]]))[0])
    if not math.isfinite(z):
        return None
    surface="sidewalk" if walks.covers(q) else "road" if road.covers(q) else "ground"
    z+=u.WALK_Z if surface=="sidewalk" else u.ROAD_Z if surface=="road" else 0.
    heading,heading_src=heading_to_street(q,lines)
    if item["kind"] in spatial.VEGETATION:
        # Deterministic decorative yaw, not an observed orientation.
        heading=int(item["id"][-8:],16)/2**32*2*math.pi
        heading_src="deterministic-preview-yaw"
    proto,scale=prototype_for(item)
    shift=float(Point(item["sourcePosition"]).distance(q))
    instance={**item,"owner":owner,"worldPosition":[q.x,q.y,z],
              "localPosition":[q.x-origin[0],q.y-origin[1],z-origin[2]],
              "surface":surface,"sourceShiftM":shift,"placement":"sidewalk-adjusted" if shift>1e-6 else "source-position",
              "headingRad":heading,"headingSource":heading_src,"prototype":proto,"previewScale":scale,
              "placementRadiusM":spatial.radius(item)}
    if correction:
        instance["spatialCorrection"]=correction
        if item["kind"]=="container":
            instance["reviewReason"]="verify-pedestrian-clearance"
    return instance


def placement_order(item):
    return (item["evidence"]=="inferred-lidar-canopy",item["kind"]!="palm",item["id"])


def valid_correction(item, owner, areas, geometry):
    """Use the stored position and complete obstacles for every proposed inventory move."""
    if item["kind"] not in spatial.RADII:
        return True
    src = Point(item["sourcePosition"])
    target = Point(*item["worldPosition"][:2])
    return (src.distance(target) <= 1e-6 or
            bool(item.get("spatialCorrection") and owned_position(src, areas) == owner
                 and spatial.clear_sidewalk(geometry, item, target)
                 and spatial.unobstructed(src, target, geometry.buildings, geometry.road)))


def allocate(items,areas,road,walks,buildings,lines,*,geometry=None,halo=None):
    g=geometry if geometry is not None else PlacementGeometry(road,walks,buildings)
    road,walks=g.road,g.walks
    instances={sid:[] for sid in areas}
    unplaced=[]
    outside=0
    seen=set()
    occupied=spatial.Occupancy()
    repairs=[]
    inferred=[]

    def reject(item,reason,**details):
        nonlocal outside
        if owned_position(Point(item["sourcePosition"]),areas):
            unplaced.append({**item,"reason":reason,**details})
        else:
            outside+=1

    def place(item,q,correction=None):
        nonlocal outside
        owner=owned_position(q,areas)
        if owner is None:
            if halo is not None:
                halo.append((item,q))
            occupied.add(item,q)
            outside+=1
            return
        instance=placed_instance(item,q,owner,areas,g,lines,correction)
        if instance is None:
            reject(item,"missing-native-terrain",spatialCorrection=correction)
            return
        if not valid_correction(instance,owner,areas,g):
            reject(item,"unsafe-spatial-correction",spatialCorrection=correction)
            return
        instances[owner].append(instance)
        occupied.add(item,q)

    # Reserve valid inventory first. A correction must not displace another
    # surveyed object. Inferred crowns have the lowest evidence priority.
    for item in sorted(items,key=lambda i: (i["kind"] not in spatial.VEGETATION,placement_order(i))):
        if item["id"] in seen:
            reject(item,"duplicate-source-identity")
            continue
        seen.add(item["id"])
        if item["evidence"]=="inferred-lidar-canopy":
            inferred.append(item)
            continue
        q,reason=position_candidate(item,road,walks,buildings,geometry=g)
        src=Point(item["sourcePosition"])
        movable=item["kind"] in spatial.RADII and item["evidence"]=="municipal-inventory"
        if q is not None and spatial.building_conflict(g,item,q):
            reason="building-overlap"
        if q is not None and movable and not q.equals(src):
            reason="road-conflict"
        other=occupied.conflict(item,q) if reason is None else None
        details={}
        if other:
            same_source=(item["kind"]==other["kind"]
                         and math.dist(item["sourcePosition"],other["sourcePosition"])<.35)
            if same_source or (item["kind"] in spatial.VEGETATION and other["kind"] in spatial.VEGETATION):
                reject(item,"duplicate-after-placement",duplicateOf=other["id"])
                continue
            reason="prop-overlap"
            details["obstacleId"]=other["id"]
        if not reason:
            place(item,q)
        elif movable and reason in ("building-overlap","prop-overlap","road-conflict"):
            repairs.append((item,src,reason,details))
        else:
            reject(item,reason,**details)

    for item,src,reason,details in repairs:
        q,failure=spatial.repair(item,src,g,occupied)
        if failure and item["kind"]=="bus_stop" and item.get("shelter"):
            # Retain the inventory evidence even if only a stop marker fits.
            marker=dict(item,shelterWithheld=failure,reviewReason="verify-shelter-footprint")
            if spatial.clear_sidewalk(g,marker,src) and not occupied.conflict(marker,src):
                place(marker,src)
                continue
            q,failure=spatial.repair(marker,src,g,occupied)
            if not failure:
                item=marker
        if failure:
            reject(item,reason,repairFailure=failure,**details)
        else:
            place(item,q,dict(reason=reason,method="nearest-clear-sidewalk",**details))

    for item in inferred:
        q,reason=position_candidate(item,road,walks,buildings,geometry=g)
        if reason:
            reject(item,reason)
        elif spatial.building_conflict(g,item,q):
            reject(item,"building-overlap")
        elif other:=occupied.conflict(item,q):
            reject(item,"prop-overlap",obstacleId=other["id"])
        else:
            place(item,q)
    for rows in instances.values():
        rows.sort(key=placement_order)
    return instances,unplaced,outside


def reference_evidence(areas,reference=REF):
    """Carry absolute, reviewed crossing sites; do not render invented poles."""
    out={sid:[] for sid in areas}
    path=reference/"signals.json"
    if path.exists():
        for item in json.loads(path.read_text())["signals"]:
            point=Point(item["x"],item["y"]); owner=owned_position(point,areas)
            if owner:
                evidence={"id":stable_id("reviewed-signals",f"{point.x:.2f},{point.y:.2f}:{item['kind']}"),
                          "kind":"traffic-signal-site","renderable":False,"owner":owner,
                          "worldXY":[point.x,point.y],"name":item["name"],"siteType":item["kind"],
                          "osmNodes":item.get("osm_nodes",[]),"mapillaryFeatures":item.get("mapillary_features",[]),
                          "reason":"site-confirmed; exact pole coordinates, approach headings and hardware pending"}
                out[owner].append(evidence)
    path=reference/"crosswalks.json"
    if path.exists():
        for x,y,ax,ay,length,depth in json.loads(path.read_text())["zebras"]:
            owner=owned_position(Point(x,y),areas)
            if owner:
                out[owner].append({"id":stable_id("reviewed-zebra",f"{x:.2f},{y:.2f}"),
                                   "kind":"crosswalk-evidence","renderable":False,"owner":owner,
                                   "worldXY":[x,y],"axis":[ax,ay],"lengthM":length,"depthM":depth,
                                   "source":"reviewed IM 2024 orthophoto",
                                   "reason":"paint geometry/materials pending regional exporter"})
    return out


def validate(instances,areas,road,walks,buildings,candidate_counts=None,*,geometry=None):
    g=geometry if geometry is not None else PlacementGeometry(road,walks,buildings)
    road,walks=g.road,g.walks
    ids=[]; failures=[]; shifts=[]; heights=[]
    occupied=spatial.Occupancy()
    for owner,items in instances.items():
        a=areas[owner];origin=a["meta"]["origin"]
        for i in items:
            ids.append(i["id"])
            pos=np.asarray(i["worldPosition"]);p=Point(*pos[:2]);local=np.asarray(i["localPosition"])
            if not np.isfinite(pos).all() or not np.isfinite(local).all():
                failures.append([i["id"],"non-finite"]);continue
            if owned_position(p,areas)!=owner: failures.append([i["id"],"incorrect-owner"])
            if i.get("placementRadiusM")!=spatial.radius(i) or i["prototype"]!=prototype_for(i)[0]:
                failures.append([i["id"],"incorrect-footprint"])
            if spatial.building_conflict(g,i,p): failures.append([i["id"],"building-overlap"])
            if occupied.conflict(i,p): failures.append([i["id"],"prop-overlap"])
            occupied.add(i,p)
            src=Point(i["sourcePosition"])
            shift=p.distance(src)
            if not math.isfinite(i["sourceShiftM"]) or abs(shift-i["sourceShiftM"])>1e-6:
                failures.append([i["id"],"incorrect-source-shift"])
            if not valid_correction(i,owner,areas,g):
                failures.append([i["id"],"unsafe-spatial-correction"])
            if road.contains(p) and i["kind"]!="container": failures.append([i["id"],"road-overlap"])
            if i["kind"]=="container" and road.contains(p) and g.road_boundary.distance(p)>3.:
                failures.append([i["id"],"container-deep-in-road"])
            if not np.allclose(local,pos-origin,rtol=0,atol=1e-6): failures.append([i["id"],"incorrect-local-position"])
            z=float(u.sample_height(a,np.array([pos[:2]]))[0])
            z+=u.WALK_Z if walks.covers(p) else u.ROAD_Z if road.covers(p) else 0.
            dz=abs(z-pos[2])
            if not math.isfinite(dz) or dz>1e-6: failures.append([i["id"],"incorrect-height"])
            heights.append(dz);shifts.append(i["sourceShiftM"])
            if shift>MAX_MOVE.get(i["kind"],0.)+1e-6:
                failures.append([i["id"],"excessive-source-shift"])
            if not all(math.isfinite(x) and x>0 for x in i["previewScale"]):
                failures.append([i["id"],"invalid-scale"])
    duplicate_count=len(ids)-len(set(ids))
    return {"instances":len(ids),"duplicateIds":duplicate_count,"failures":failures,
            "maxHeightErrorM":max(heights,default=None),"maxSourceShiftM":max(shifts,default=0.),
            "passed":bool(not duplicate_count and not failures
                          and all(instances[sid] or candidate_counts is not None and candidate_counts[sid]==0
                                  for sid in areas))}


def placement_buildings(found, neighbors):
    # The same obstacles must constrain initial placement, relocation and navigation.
    from regional_seams import canonical_footprint
    polygons = [u.clean(shape(f["geometry"])) for f in found]
    for bid, geometry in sorted(neighbors.items()):
        polygons.append(canonical_footprint(shape(geometry), bid))
    return u.union_polygons(polygons)


def run(area_path,urban,out, *, neighbors=None):
    areas,core,bounds=u.load_areas(area_path)
    urb=json.loads((urban/"report.json").read_text())
    if not urb.get("passed") or {x["id"] for x in urb["sectors"]}!=set(areas):
        raise ValueError("Need validated matching regional urban inputs")
    for sid,a in areas.items():
        m=json.loads((urban/sid/"urban.json").read_text())
        if m["grid"]!=grid.GRID or m["origin"]!=a["meta"]["origin"]:
            raise ValueError(f"Urban/terrain origin differs for {sid}")
    wfs=urban/"wfs"
    road,walks=u.street_polygons(wfs,bounds)
    found=json.loads((urban/"footprints.geojson").read_text())["features"]
    buildings=placement_buildings(found, neighbors or {})
    lines=shapely.union_all(u.geoms(wfs,"streets"))
    chm,canopy_stats=canopy_raster(urban/"context.laz",bounds)
    candidates,rejected,sources=source_candidates(wfs,bounds,chm)
    ordered,suppressed=vegetation_order(candidates,chm,bounds)
    geometry=PlacementGeometry(road,walks,buildings)
    halo=[]
    instances,unplaced,outside=allocate(ordered,areas,road,walks,buildings,lines,geometry=geometry,halo=halo)
    evidence=reference_evidence(areas)

    def relocate(item,q):
        correction=dict(reason="pedestrian-clearance",method="clear-sidewalk-margin")
        if item.get("spatialCorrection"):
            correction["previous"]=item["spatialCorrection"]
        updated=placed_instance(item,q,item["owner"],areas,geometry,lines,correction)
        if updated is None:
            raise ValueError("Missing terrain for pedestrian repair")
        if not valid_correction(updated,item["owner"],areas,geometry):
            return False
        item.update(updated)

    free,access,decisions,withheld=pedestrian.rearrange(
        instances,halo,geometry,areas,navigation.approaches(REF),relocate)
    unplaced.extend(withheld)
    routes=navigation.export(free,areas,evidence,geometry.walks,wfs)
    navigation.verify_clearance(routes,areas,geometry,instances,halo)
    access["triangles"]=sum(len(nav["triangles"]) for nav in routes.values())
    access["portals"]=sum(len(nav["portals"]) for nav in routes.values())//2
    access["surveySectors"]=dict(Counter(nav["surveyStatus"] for nav in routes.values()))
    access["surveySegments"]=len({row["sourceId"] for nav in routes.values() for row in nav["rampSegments"]})
    access["junctions"]=sum(len(nav["junctions"]) for nav in routes.values())
    candidate_counts=Counter(owned_position(Point(*i["sourcePosition"]),areas)
                             for i in candidates+ordered if "sourcePosition" in i)
    validation=validate(instances,areas,road,walks,buildings,candidate_counts,geometry=geometry)
    if out.exists(): raise FileExistsError("Choose a new prop output directory")
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent,prefix=out.name+".") as td:
        batch=Path(td)/"batch";batch.mkdir()
        reports=[]
        for sid,a in areas.items():
            p=batch/sid;p.mkdir()
            items=instances[sid]
            preview=mesh.write_preview(p/"props.glb",items)
            manifest={"kind":"regional-props","schemaVersion":1,"grid":grid.GRID,"id":sid,
                      "bounds":a["meta"]["bounds"],"origin":a["meta"]["origin"],
                      "verticalReference":a["meta"]["verticalReference"],
                      "instances":items,"evidenceSites":evidence[sid],"preview":preview,
                      "pedestrianNavigation":routes[sid],
                      "previewFile":"props.glb",
                      "sourceCandidatesInCore":candidate_counts[sid],
                      "previewNote":"generic reusable proxies; exact model appearance/orientation not verified"}
            lc.write_json(p/"props.json",manifest)
            reports.append({"id":sid,"instances":len(items),"byKind":dict(Counter(i["kind"] for i in items)),
                            "byEvidence":dict(Counter(i["evidence"] for i in items)),
                            "adjusted":sum(i["sourceShiftM"]>1e-6 for i in items),
                            "sites":len(evidence[sid]),"preview":preview,"sourceCandidatesInCore":candidate_counts[sid]})
        rejected_core=[i for i in rejected+suppressed if "sourcePosition" in i and owned_position(Point(*i["sourcePosition"]),areas)]
        unresolved=rejected_core+unplaced
        corrected=[i for items in instances.values() for i in items if i.get("spatialCorrection")]
        lc.write_json(batch/"review.json",{"unplaced":unresolved,
                     "spatialCorrections":corrected,"pedestrianDecisions":decisions,
                     "placedRequiringReview":[i for items in instances.values() for i in items if i.get("reviewReason")],
                     "evidenceSites":[i for items in evidence.values() for i in items]})
        report={"kind":"regional-props-validation","schemaVersion":1,"sources":sources,
                "pedestrian":access,"canopy":canopy_stats,"municipalCandidatesInContext":len(candidates),
                "inferredCanopyCandidatesInContext":sum(i["evidence"]=="inferred-lidar-canopy" for i in ordered),
                "outsideCore":outside,"unsupportedGeometryOrMissing":sum(i["reason"]=="unsupported-or-missing-point" for i in rejected),
                "spatialCorrections":dict(Counter(i["spatialCorrection"]["reason"] for i in corrected)),
                "repairFailures":dict(Counter(i["repairFailure"] for i in unresolved if i.get("repairFailure"))),
                "unplacedInCore":dict(Counter(i["reason"] for i in unresolved)),
                "placedRequiringReview":sum(bool(i.get("reviewReason")) for items in instances.values() for i in items),
                "sectors":reports,"validation":validation,"passed":validation["passed"]}
        if neighbors:
            report["neighborBuildings"] = sorted(neighbors)
        lc.write_json(batch/"report.json",report)
        batch.rename(out)
    return report


def main():
    logging.basicConfig(level=logging.INFO,format="%(levelname)s %(message)s")
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--area",type=Path,required=True)
    p.add_argument("--urban",type=Path,required=True)
    p.add_argument("--neighbors",type=Path)
    p.add_argument("--out",type=Path,required=True)
    p.add_argument("--require-validation",action="store_true")
    args=p.parse_args()
    report=run(args.area,args.urban,args.out, neighbors=json.loads(args.neighbors.read_text()) if args.neighbors else None)
    print(json.dumps(report,indent=2))
    if args.require_validation and not report["passed"]: raise SystemExit("Regional props validation failed")


if __name__=="__main__":
    main()

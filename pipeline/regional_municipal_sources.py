"""Read complete IM datasets and discard raw attributes before publication."""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import hashlib
from http.client import IncompleteRead
import json
import logging
import re
import struct
import time
from urllib.error import URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

import numpy as np
import shapely as geo
from shapely.geometry import shape

import lidar_catalog as lidar
import regional_pbr_context as context
import regional_wfs as wfs
import world_grid as grid
from regional_world import digest, encoded, index_of, require

VECTORS = dict(wfs.LAYERS, accesses=context.LAYERS[0], permits=context.LAYERS[1])
# Same extent and public views as regional_territory_sources and regional_neighborhood_map.
EXTENT = (500000, 6100000, 650000, 6200000)
PLANNING = {
    "boundary": ("mapstore-base", "cb_v_sig_departamentos"),
    "zoning": ("citim", "ot_citim_v_categorias_suelo"),
    "neighborhoods": ("mapstore-tematicas", "zon_v_sig_barrios"),
    "areas": ("mapstore-tematicas", "ot_v_pat_lim_areas"),
}
SOURCES = {key: ":".join(value) for key, value in (VECTORS | PLANNING).items()}
SOURCES["lidar"] = f"{lidar.WORKSPACE}:{lidar.LAYER}"
# Only physical and contextual properties. Exclude operator, tax, audit and address fields.
FIELDS = {
    "boundary": "nom_depto",
    "zoning": "categoria",
    "neighborhoods": "nrobarrio barrio",
    "areas": "planesp nombre",
    "parcels": "padron ph",
    "blocks": "estado coincide_cc",
    "green": "nombre_espacio tipo_espacio_sig tipo_espacio_dto",
    "streets": "nom_calle cod_nombre_via tipo",
    "pedestrian_streets": "nom_calle cod_nombre_via tipo",
    "sidewalks": "estado cordon pavimento cuneta nivel",
    "rambla_sidewalks": "",
    "road_inventory": "firme estado_gral_calzada ancho_calzada senda_peatonal doble_via ancho_cant_central tipo_via",
    "trees": "altura cap troncos nom_comun id_especie",
    "palms": "Sintomas_M Especie_d",
    "lamps": "altura tipo_lampara potencia_luminica tipo_luminaria fecha_baja",
    "bus_stops": "refugio tipo_refugio marca_horizontal marca_vertical situacion",
    "containers": "FECHA_HASTA ULTIMA_POSICION",
    "bike_racks": "activo cantidad",
    "accessibility": "ID_VEREDA RAMPAS NUM_RAM",
    "crossings": "cruce cod_nombre_via_ini cod_nombre_via_fin",
    "accesses": "padron gid_tramo_via",
    "permits": "padron dsc_destino dsc_tipo_obra dsc_categoria area_edif fecha_aprob",
}
KEYLESS = {"containers": "GID", "permits": "gid"}


def checked(page):
    total = page.get("numberMatched", page.get("totalFeatures"))
    require(total not in (None, "unknown") and int(total) >= 0 and
            int(page.get("totalFeatures", total)) == int(total), "Missing or conflicting WFS totals")
    return page


def retry(call, *args):
    for attempt in range(4):
        try:
            return call(*args)
        except (URLError, TimeoutError, ConnectionError, IncompleteRead):
            if attempt == 3:
                raise
            time.sleep(2**attempt)


class SplitWindow(Exception):
    pass


def fetch(key, bounds):
    def page(workspace, name, bbox, start):
        if key not in KEYLESS:
            return checked(wfs.get_page(workspace, name, bbox, start))
        # Synthetic IDs change on every request. Never page across ties in these views.
        url = wfs.url_for(workspace, name, bbox, start) + "&sortBy=" + KEYLESS[key]
        with urlopen(url, timeout=45) as response:
            data = checked(json.load(response))
        if int(data.get("numberMatched", data.get("totalFeatures"))) > wfs.PAGE_SIZE:
            raise SplitWindow
        require(start == 0, f"{key}: truncated keyless view")
        return data

    source = PLANNING[key] if key in PLANNING else VECTORS[key]
    return wfs.fetch_layer(*source, bounds, page)["features"]


class Coverage:
    def __init__(self, ids):
        self.ids = ids
        self.cores = [geo.box(*grid.tile_bounds(*index_of(t))) for t in ids]
        self.halos = [geo.box(x-grid.HALO, y-grid.HALO, X+grid.HALO, Y+grid.HALO)
                      for x, y, X, Y in (g.bounds for g in self.cores)]
        self.tree = geo.STRtree(self.halos)

    def hits(self, geom):
        direct, context = [], []
        owner = grid.tile_id(*grid.tile_at(geom.x, geom.y)) if geom.geom_type == "Point" else None
        for i in sorted(self.tree.query(geom, predicate="intersects")):
            core = self.ids[i] == owner if owner else self.cores[i].intersects(geom)
            (direct if core else context).append(self.ids[i])
        return {"direct": direct, "context": context}

    def windows(self):
        groups = defaultdict(list)
        for tile, halo in zip(self.ids, self.halos):
            x, y = index_of(tile)
            groups[x//4, y//4].append(halo)
        for group in groups.values():
            yield group


def planning_layer(key, coverage, download=fetch):
    """Compare only the clipped part of each planning polygon inside each monitored core."""
    features = download(key, EXTENT)
    require(features, f"{key}: empty planning dataset")
    pieces = defaultdict(list)
    for row in features:
        geom = shape(row["geometry"])
        require(geom.geom_type in ("Polygon", "MultiPolygon") and geom.area > 0,
                f"{key}: invalid planning geometry")
        attrs = [row["properties"][k] for k in FIELDS[key].split()]
        for i in coverage.tree.query(geom):
            # Clip first. Large zoning polygons include a collapsed ring elsewhere.
            part = geo.clip_by_rect(geom, *coverage.cores[i].bounds)
            if part.area > 0:
                geometry = digest(geo.to_wkb(geo.normalize(part), byte_order=1))
                pieces[coverage.ids[i]].append((geometry, digest(encoded(attrs))))
    return {tile: dict(direct=[tile], context=[],
                       geometry=digest(encoded(sorted(g for g, _ in parts))),
                       assignment=digest(encoded(sorted(parts))))
            for tile, parts in pieces.items()}


def records(key, features, coverage):
    groups = defaultdict(list)
    for row in features:
        props = row["properties"]
        require(isinstance(props, dict) and row["geometry"], f"{key}: missing data")
        geom = shape(row["geometry"])
        require(not geom.is_empty and np.isfinite(geo.get_coordinates(geom)).all()
                and geom.geom_type != "GeometryCollection",
                f"{key}: malformed geometry")
        x, y, X, Y = geom.bounds
        require(100000 <= x <= X <= 1000000 and 5000000 <= y <= Y <= 8000000,
                f"{key}: coordinates outside the expected UTM region")
        hits = coverage.hits(geom)
        if not hits["direct"] and not hits["context"]:
            continue
        identity = props[KEYLESS[key]] if key in KEYLESS else row["id"]
        require(identity is not None, f"{key}: missing identifier")
        if key == "permits":
            # One parcel can carry multiple permits and even identical units.
            identity = [identity, props["padron"]]
        fid = digest(encoded(identity))
        # Keep line direction for routing. Polygon winding and ring start are immaterial.
        if geom.geom_type in ("Polygon", "MultiPolygon"):
            geom = geo.normalize(geom)
        geometry = digest(geo.to_wkb(geom, byte_order=1))
        attrs = digest(encoded({k: props.get(k) for k in FIELDS[key].split()}))
        groups[fid].append(dict(geometry=geometry, attributes=attrs, **hits))

    for fid, rows in groups.items():
        if key != "permits":
            require(len(rows) == 1, f"{key}: duplicate municipal ID")
            yield fid, rows[0]
            continue
        direct = {t for r in rows for t in r["direct"]}
        context = {t for r in rows for t in r["context"]}
        yield fid, dict(geometry=digest(encoded(sorted({r["geometry"] for r in rows}))),
                        assignment=digest(encoded(sorted((r["geometry"], r["attributes"]) for r in rows))),
                        direct=sorted(direct), context=sorted(context-direct))


def vector_layer(key, coverage, download=fetch):
    result = {}
    pending = list(coverage.windows())
    while pending:
        group = pending.pop()
        bounds = list(map(int, geo.total_bounds(group)))
        try:
            features = retry(download, key, bounds) if key in KEYLESS else download(key, bounds)
        except SplitWindow:
            require(len(group) > 1, f"{key}: cannot safely page one sector")
            middle = len(group)//2
            pending.extend([group[:middle], group[middle:]])
            continue
        for fid, record in records(key, features, coverage):
            require(result.setdefault(fid, record) == record, f"{key}: inconsistent overlapping windows")
    logging.info("%s: %d records", key, len(result))
    return result


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def probe(url, mode, opener=None):
    """Check the same URL again, even when a local LAZ cache already exists."""
    require(re.fullmatch(r"https://imnube\.montevideo\.gub\.uy/share/s/[A-Za-z0-9_-]+/content/[A-Za-z0-9_.-]+\.laz", url),
            "Unexpected municipal download location")
    headers = {"Range": "bytes=0-374"} if mode == "header" else {}
    opener = opener or build_opener(NoRedirect()).open
    with opener(Request(url, headers=headers), timeout=180) as response:
        if mode == "header":
            match = re.fullmatch(r"bytes 0-374/(\d+)", response.headers.get("Content-Range", ""))
            require(response.status == 206 and match, "Invalid LAZ range response")
            size = int(match[1])
        else:
            require(mode == "full" and response.status == 200, "Expected a complete LAZ response")
            size = int(response.headers["Content-Length"])
        header = response.read(375)
        require(len(header) == 375 and header[:4] == b"LASF", "Truncated LAS header")
        length, offset = struct.unpack_from("<HI", header, 94)
        require(227 <= length <= offset < size, "Invalid LAS offsets")
        checksum = hashlib.sha256(header)
        if mode == "full":
            count = len(header)
            while chunk := response.read(1024*1024):
                checksum.update(chunk)
                count += len(chunk)
            require(count == size, "Truncated LAZ file")
        return {"bytes": size, "sha256": checksum.hexdigest()}


def lidar_layer(coverage, mode, catalog, inspect=probe):
    plan = lidar.source_plan(catalog, indices=map(index_of, coverage.ids))
    require(all(t["status"] == "sources-planned" for t in plan["tiles"]), "Missing LiDAR coverage or link")

    def sheet(source):
        bounds = source["bounds"]
        hits = coverage.hits(geo.box(*bounds))
        signature = retry(inspect, source["url"], mode)
        return source["id"], dict(geometry=digest(encoded(bounds)), link=digest(encoded(source["url"])),
                                  **signature, **hits)

    with ThreadPoolExecutor(max_workers=2) as pool:
        return dict(pool.map(sheet, plan["sources"]))


def capture(ids, mode):
    coverage = Coverage(ids)
    with ThreadPoolExecutor(max_workers=3) as pool:
        layers = dict(zip(VECTORS, pool.map(lambda k: vector_layer(k, coverage), VECTORS)))
        layers.update(zip(PLANNING, pool.map(lambda k: planning_layer(k, coverage), PLANNING)))
    catalog = lidar.fetch_catalog(lambda start: checked(retry(lidar.fetch_page, start)))
    layers["lidar"] = lidar_layer(coverage, mode, catalog)
    return layers

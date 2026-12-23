"""Fetch municipal vector context, independently of legacy Buceo WFS files."""
from concurrent.futures import ThreadPoolExecutor
import json
import logging
import time
from pathlib import Path
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

import config
import lidar_catalog as lc

LOG = logging.getLogger(__name__)
LAYERS = {
    "parcels": ("mapstore-base", "cb_v_mdg_parcelas_citim"),
    "sidewalks": ("mapstore-base", "cb_v_sig_aceras"),
    "streets": ("mapstore-base", "cb_v_sig_vias"),
    "blocks": ("mapstore-base", "cb_v_sig_manzanas_materializadas"),
    "green": ("mapstore-base", "cb_v_sig_espacios_publicos"),
    "rambla_sidewalks": ("mapstore-base", "cb_AceraRambla"),
    "pedestrian_streets": ("mapstore-base", "cb_v_sig_vias_peatonales"),
    "road_inventory": ("mapstore-tematicas", "vyt_v_sig_inventario_vial"),
    "trees": ("mapstore-tematicas", "ssmm_v_sig_arboles"),
    "lamps": ("mapstore-tematicas", "ssmm_v_utap_luminaria"),
    "bus_stops": ("mapstore-tematicas", "vyt_v_uptu_ubic_paradas_con_horarios"),
    "palms": ("mapstore-tematicas", "ssmm_palmeras_mvd_Publico"),
    "containers": ("mapstore-tematicas", "ssmm_contenedores_domiciliarios"),
    "bike_racks": ("mapstore-tematicas", "vyt_bi_bicicletarios"),
    "accessibility": ("mapstore-tematicas", "acc_veredas_accesibles"),
    "crossings": ("mapstore-base", "cb_v_sig_cruces_montevideo"),
}
PAGE_SIZE = 1000
OPTIONAL_LAYERS = {'palms','containers','bike_racks','crossings','accessibility'}


def url_for(workspace, layer, bbox, start):
    return config.WFS_URL.format(workspace=workspace) + "?" + urlencode({
        "service": "WFS", "version": "2.0.0", "request": "GetFeature",
        "typeNames": f"{workspace}:{layer}", "outputFormat": "application/json",
        "srsName": lc.CRS, "bbox": ",".join(map(str, bbox))+","+lc.CRS,
        "startIndex": start, "count": PAGE_SIZE,
    })


def get_page(workspace, layer, bbox, start):
    url=url_for(workspace,layer,bbox,start)
    for attempt in range(4):
        try:
            with urlopen(url,timeout=45) as res:
                return json.load(res)
        except HTTPError as exc:
            if exc.code not in (408,429,500,502,503,504) or attempt==3:
                raise
            LOG.warning("WFS %s page %d: HTTP %s; retry %d/3",layer,start,exc.code,attempt+1)
        except (URLError,TimeoutError,ConnectionError) as exc:
            if attempt==3: raise
            LOG.warning("WFS %s page %d: %s; retry %d/3",layer,start,exc,attempt+1)
        time.sleep(2**attempt)


def fetch_layer(workspace,layer,bbox,fetch=get_page):
    features, seen, expected = [],set(),None
    for _ in range(1000):
        reply=fetch(workspace,layer,bbox,len(features))
        if reply.get("type")!="FeatureCollection":
            raise ValueError(f"{layer}: not a FeatureCollection")
        batch=reply["features"]
        if batch or reply.get("crs"):
            lc.check_response_crs(reply)
        total=reply.get("numberMatched",reply.get("totalFeatures"))
        if total not in (None,"unknown"):
            total=int(total)
            if total<0 or expected is not None and total!=expected:
                raise ValueError(f"{layer}: inconsistent total")
            expected=total
        if "numberReturned" in reply and int(reply["numberReturned"])!=len(batch):
            raise ValueError(f"{layer}: page count mismatch")
        for f in batch:
            fid=f.get("id")
            if not isinstance(fid,str) or fid in seen:
                raise ValueError(f"{layer}: missing/duplicate feature ID; refusing ambiguous pagination")
            seen.add(fid)
            features.append(f)
        if expected is not None and len(features)>expected:
            raise ValueError(f"{layer}: more features than reported")
        if not batch or len(features)==expected:
            break
    else:
        raise ValueError(f"{layer}: pagination limit exceeded")
    if expected is not None and len(features)!=expected:
        raise ValueError(f"{layer}: incomplete WFS response")
    return {"type":"FeatureCollection","crs":{"type":"name","properties":{"name":lc.CRS}},
            "source":f"{workspace}:{layer}","requestedBounds":list(bbox),
            "numberReturned":len(features),"features":features}


def acquire(bbox,out):
    out.mkdir(parents=True,exist_ok=False)
    def one(item):
        key,(workspace,layer)=item
        try:
            data=fetch_layer(workspace,layer,bbox)
            data["availability"]="available"
        except (HTTPError,URLError,TimeoutError,ConnectionError) as exc:
            if key not in OPTIONAL_LAYERS: raise
            # Absence of a response is not absence of physical objects.
            detail=str(exc)
            if isinstance(exc,HTTPError):
                try: detail+=" "+exc.read(400).decode("utf-8",errors="replace")
                except OSError: pass
            LOG.warning("Optional WFS %s unavailable: %s",key,detail)
            data={"type":"FeatureCollection","crs":{"type":"name","properties":{"name":lc.CRS}},
                  "source":f"{workspace}:{layer}","requestedBounds":list(bbox),
                  "numberReturned":0,"features":[],"availability":"unavailable","error":detail}
        lc.write_json(out/f"{key}.geojson",data)
        LOG.info("WFS %s: %d features (%s)",key,data["numberReturned"],data["availability"])
        return key,{"source":data["source"],"features":data["numberReturned"],"availability":data["availability"]}
    with ThreadPoolExecutor(max_workers=3) as pool:
        return dict(pool.map(one,LAYERS.items()))


def read_layer(out,key):
    data=json.loads((out/f"{key}.geojson").read_text())
    lc.check_response_crs(data)
    return data

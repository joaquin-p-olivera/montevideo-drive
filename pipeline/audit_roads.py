"""Refresh public street references without rebuilding LiDAR or the city."""
import json
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import config
from fetch_wfs import fetch_layer


def osm_roads():
    from pyproj import Transformer
    project = Transformer.from_crs(4326, 5382, always_xy=True)
    x0,y0,x1,y1 = config.BBOX
    bounds = project.transform_bounds(x0,y0,x1,y1,direction="INVERSE")
    w,s,e,n = bounds
    query = f'[out:json][timeout:60];way[highway][name]({s},{w},{n},{e});out geom;'
    for host in ['overpass-api.de','overpass.kumi.systems','overpass.private.coffee']:
        try:
            request = Request(f'https://{host}/api/interpreter', data=urlencode({'data':query}).encode(),
                              headers={'User-Agent':'MontevideoDrive/1.0'})
            with urlopen(request, timeout=90) as res:
                ways = json.load(res)['elements']
            break
        except (OSError, ValueError, KeyError) as exc:
            print(host, exc)
    else:
        raise RuntimeError('OSM road survey unavailable')
    rows = []
    for way in ways:
        tags = way['tags']
        if tags['highway'] not in ('residential','unclassified','primary','secondary','tertiary','living_street','trunk'):
            continue
        line = []
        for point in way['geometry']:
            x,y = project.transform(point['lon'],point['lat'])
            line.append([round(x-(x0+x1)/2,1),round(y-(y0+y1)/2,1)])
        rows.append([way['id'],tags['name'],tags.get('oneway'),tags.get('lanes'),tags.get('junction'),line])
    print('© OpenStreetMap contributors, ODbL https://www.openstreetmap.org/copyright')
    for row in rows:
        print('ViaOSM', json.dumps(row,separators=(',',':')))
    (config.WFS_DIR / 'osm.json').write_text(json.dumps(rows))


def main():
    config.WFS_DIR.mkdir(parents=True, exist_ok=True)
    for workspace, layer in [('mapstore-base','cb_v_sig_vias'),
                             ('mapstore-tematicas','vyt_v_sig_inventario_vial')]:
        fetch_layer(workspace, layer, config.BBOX)
    osm_roads()


if __name__ == '__main__':
    main()

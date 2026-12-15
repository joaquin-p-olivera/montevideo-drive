"""Collect public IM street centerlines and inventory for checking the web export."""
import json
import config
from fetch_wfs import fetch_layer


def main():
    config.WFS_DIR.mkdir(parents=True, exist_ok=True)
    x0, y0, x1, y1 = config.BBOX
    ox, oy = (x0+x1)/2, (y0+y1)/2
    for workspace, layer in [('mapstore-base', 'cb_v_sig_vias'),
                             ('mapstore-tematicas', 'vyt_v_sig_inventario_vial')]:
        fetch_layer(workspace, layer, config.BBOX)
        rows = json.loads((config.WFS_DIR / f'{layer}.geojson').read_text())['features']
        print(layer, list(rows[0]['properties']))
        for row in rows:
            p, g = row['properties'], row['geometry']
            parts = [g['coordinates']] if g['type']=='LineString' else g['coordinates']
            for part in parts:
                line = [[round(x-ox, 2), round(y-oy, 2)] for x,y,*_ in part]
                print('ViaIM', json.dumps([p.get('nom_calle'),p.get('doble_via'),line],separators=(',',':')))


if __name__ == '__main__':
    main()

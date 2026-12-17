"""Package the 8 x 2 S16 window from a DE catalog and its hashed GLB directory."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), sort_keys=True).encode()


def pack(source, destination):
    catalog = json.loads((source/'world.json').read_bytes())
    keys = ('axes', 'grid', 'kind', 'schemaVersion', 'verticalReference')
    out = {k: catalog[k] for k in keys}
    out.update(sourceRevision=catalog['revision'], compression='gzip', tiles=[])
    window = {f'x{x}_y{y}' for x in range(-28, -20) for y in range(2)}
    tiles = {t['id']: t for t in catalog['tiles']}
    assets = destination/'assets'
    assets.mkdir(exist_ok=True, parents=True)
    for key in sorted(window):
        t = tiles[key]
        # Include only metadata used by the runtime, with explicit external
        # dependencies. Never direct the browser to an unpublished asset.
        t.pop('metadata', None)
        t.pop('coverage', None)
        for dep in t['buildingDependencies']:
            if dep['tile'] not in window:
                t['missingBuildingReferences'].extend(
                    dict(id=i, owner=dep['tile'], status='outside-corridor') for i in dep['ids'])
        t['buildingDependencies'] = [d for d in t['buildingDependencies'] if d['tile'] in window]
        for a in t['assets'].values():
            path = a['path']
            if path != 'assets/' + a['sha256'] + '.glb' or len(a['sha256']) != 64 or '..' in path:
                raise ValueError('Invalid path')
            data = (source/path).read_bytes()
            if len(data) != a['bytes'] or hashlib.sha256(data).hexdigest() != a['sha256']:
                raise ValueError('Corrupt ' + path)
            with (destination/(path+'.gz')).open('wb') as f:
                with gzip.GzipFile(filename='', mode='wb', fileobj=f, mtime=0, compresslevel=6) as z:
                    z.write(data)
        out['tiles'].append(t)
    out['revision'] = hashlib.sha256(encoded(out)).hexdigest()
    (destination/'world.json').write_bytes(encoded(out)+b'\n')
    print(out['revision'], len(out['tiles']), 'sectors,',
          sum(len(t['buildingIds']) for t in out['tiles']), 'building IDs,',
          sum(len(t['missingBuildingReferences']) for t in out['tiles']), 'missing references')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    pack(args.source, args.destination)

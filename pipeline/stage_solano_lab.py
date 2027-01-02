"""Stage a 2D lab sidecar beside a canonical world.json (Python + Node 22.12+).

Use a writable lab copy and a separately trusted --revision. This binds the
reference to one catalog, without authenticating its age, assets or elevation.
The lab consumer reports verticalSupport: null. The export contains no Z.
"""

import argparse
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from config import REPO_ROOT
from place_reference import export_beach_access
from regional_world import digest, encoded, read, require

REFERENCE = REPO_ROOT / "pipeline/reference/places/buceo-solano-beach-access.json"
# Review the historical fit and its source together before renewing this pin.
REFERENCE_SHA256 = "99cd413b6ea286c85724a67863907a639dc5ca0a0558a4e214d7e615f0518307"

# Use the actual lab contracts, including grid/halo, unique tiles, layer
# descriptors and exact packet shape. Never execute code from the lab folder.
CHECK = """
import { readFileSync } from 'node:fs';
import { validateCatalog } from './web/src/world/streaming.mjs';
import { solanoLookup } from './web/src/world/regional-solano.mjs';
const world = JSON.parse(readFileSync(0, 'utf8'));
validateCatalog(world);
solanoLookup(world, JSON.parse(process.argv[1]));
"""


def stage(folder: Path, revision: str) -> Path:
    catalog = folder / "world.json"
    destination = folder / "solano.json"
    require(not catalog.is_symlink(), "Refusing a symlink catalog")
    raw = catalog.read_bytes()
    world = json.loads(raw)
    require(isinstance(world, dict) and encoded(world) == raw, "Noncanonical world")
    content = {k: v for k, v in world.items() if k != "revision"}
    require(
        world.get("revision") == revision == digest(encoded(content)), "Wrong revision"
    )
    record = read(REFERENCE)
    require(digest(encoded(record)) == REFERENCE_SHA256, "Changed historical reference")
    require(not destination.is_symlink(), "Refusing a symlink destination")
    with TemporaryDirectory(dir=folder) as tmp:
        staged = Path(tmp) / "solano.json"
        export_beach_access(record, world["tiles"], staged)
        rows = read(staged)
        require(len(rows) == 1, "Missing Solano core owner")
        packet = encoded({"revision": revision, "references": rows})
        check = subprocess.run(
            ["node", "--input-type=module", "-e", CHECK, packet.decode()],
            check=False,
            cwd=REPO_ROOT,
            input=raw,
            stderr=subprocess.PIPE,
        )
        require(check.returncode == 0, check.stderr.decode(errors="replace"))
        staged.write_bytes(packet)
        require(catalog.read_bytes() == raw, "Catalog changed during staging")
        staged.replace(destination)
    return destination


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    print(stage(args.folder, args.revision))

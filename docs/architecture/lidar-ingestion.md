# Municipal LiDAR inventory and regional staging

This is the first ingestion stage for the world-streaming grid, not a second renderer or a replacement for the existing demo pipeline.

## Two independent grids

- **Municipal source**: LiDAR 2024 sheets (.laz), indexed by the Intendencia WFS layer `mapstore-tematicas:fa_sig_lidar2024_v4`. One sheet can be required by many game sectors.
- **Game world**: fixed 256 m sectors in EPSG:5382, with a 60 m processing halo. The grid is defined in `architecture/world-grid.json`.

A sector selects every municipal sheet whose projected envelope intersects its full processing bounds. Envelope selection is deliberately conservative (can include extra sheets for non-rectangular geometries). Overlap is not a guarantee of complete point-cloud coverage. The complete index is requested **without the demo bounding box** and paginated; a repeated page or a count mismatch fails rather than publishing a partial catalog.

## Commands (from repository root)

Requires Python 3.12, with no additional package for this ingestion stage.

```sh
# Full municipal index, metadata only. No point cloud downloads.
python pipeline/lidar_catalog.py catalog

# Plan two adjacent sectors in existing Buceo coverage.
python pipeline/lidar_catalog.py plan --tile 0 -9 --tile 1 -9 \
  --out data/catalog/adjacent-buceo.json

# Alternatively plan by an explicit projected BBOX.
python pipeline/lidar_catalog.py plan --bbox 579800 6137450 580900 6138450 \
  --out data/catalog/buceo.json

# Download only the unique selected source sheets; explicit opt-in.
python pipeline/lidar_catalog.py download --tile 0 -9 --tile 1 -9 \
  --out data/catalog/adjacent-buceo-staged.json
```

`MVD_DATA_DIR` still controls the data root. The full catalog lives in `data/catalog/lidar-2024.json`; the new 2024 cache is in `data/lidar-cache/2024/`. These paths are ignored by Git. To avoid contaminating the legacy pipeline (which enumerates all LAZ in `data/lidar/`), the new cache is separate and existing legacy files are not imported automatically.

The cached LAZ are identified by sheet ID and dataset year. A valid-looking cached file is reused across sectors; new downloads use temporary files, check HTTP Content-Length when supplied and the LAS header/point offset, then atomically replace the destination. These cheap checks do not establish point-cloud integrity or detect all corrupt LAZ files; a future processing job must actually decompress/validate the inputs. Refresh the catalog explicitly when the source changes; the cache assumes the 2024 dataset's URLs/contents are stable.

The plan JSON records the canonical game tile ID, core bounds, processing bounds, source sheet IDs and unique source filenames/URLs. Status values:
- `sources-planned`: one or more indexed source envelopes overlap the sector and all have URLs.
- `no-index-overlap`: no source sheet found (not a declaration of land/water or lack of real-world data).
- `source-url-missing`: an overlapping sheet has no download URL.
- `inputs-staged`: all planned source files were staged; no geometry has been generated.

The download command refuses a plan with unresolved source references. The live GitHub Actions job fetches the metadata and tests two adjacent sectors without downloading large LAZ files.

## Next stages

1. Feed each sector's explicit list of LAZ files into area preparation and clip with the processing halo (rather than globally globbing the cache).
2. Fetch other WFS layers into sector-scoped input/intermediate paths.
3. Define a shared vertical reference and coordinate transform before clipping/exporting sectors; existing per-demo origins and sea-level estimation must not produce seams.
4. Build terrain, buildings (Roofer), roads and props from the contextual area, with stable ownership at sector boundaries; validate adjacent geometry.
5. Export versioned, independently loadable sector assets; let the browser stream them later.

Until those steps are implemented, do **not** point the existing Buceo `run_all.py` at the shared cache. No web assets, visual overrides, runtime, or deployed map are modified by this stage.

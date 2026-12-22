import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

import regional_area as ra
import world_grid as grid


def sector(ix, iy):
    tile = grid.plan(grid.tile_bounds(ix, iy))["tiles"][0]
    tile.update(sourceSheets=["S"],status="sources-planned")
    return ra.Sector(tile)


def feed(s, x, y, z, cls, sheet="S"):
    m = s.select(x,y,z,cls)
    s.add(x[m],y[m],z[m],cls[m],sheet)


class RegionalTerrainTests(unittest.TestCase):
    def test_adjacent_independent_same_border(self):
        a,b,c = sector(0,0),sector(1,0),sector(0,1)
        x0,y0 = grid.ANCHOR
        x,y = np.meshgrid(np.arange(x0-70,x0+590,1.), np.arange(y0-70,y0+590,1.))
        x,y=x.ravel(),y.ravel()
        z=20+(x-x0)*.02+(y-y0)*.03
        # Introduce a sizeable empty region spanning both vertical and horizontal borders.
        mask = ~((abs(x-(x0+256))<15)&(abs(y-(y0+256))<15))
        x,y,z=x[mask],y[mask],z[mask]
        cls=np.full(len(x),2)
        for s in (a,b,c):
            feed(s,x,y,z,cls)
        ah,bh,ch = a.heights(),b.heights(),c.heights()
        self.assertEqual(ah.shape,(129,129))
        self.assertTrue(ra.seam(a,ah,b,bh)["passed"])
        self.assertTrue(ra.seam(a,ah,c,ch)["passed"])
        self.assertEqual(ra.seam(a,ah,b,bh)["compared"],129)
        self.assertAlmostEqual(float(ah[64,64]),20+128*.05,places=4)
        self.assertTrue(ra.seam(b,bh,a,ah)["passed"])

    def test_missing_ground_not_flattened_or_meshed(self):
        a=sector(0,0)
        h=a.heights()
        self.assertTrue(np.isnan(h).all())
        v,f=ra.mesh_arrays(h)
        self.assertEqual((len(v),len(f)),(0,0))
        b=sector(1,0)
        self.assertFalse(ra.seam(a,h,b,b.heights())["passed"])

    def test_only_real_ground_and_building_samples(self):
        a=sector(0,0)
        x,y=grid.ANCHOR
        feed(a,np.array([x,x,x,x+256+grid.HALO]),
             np.array([y,y,y,y]),np.array([10.,30.,999.,300.]),
             np.array([2,6,7,2]))
        self.assertEqual(a.count,2)
        self.assertEqual(a.ground_count,1)
        self.assertEqual(a.building_count,1)
        self.assertEqual(float(a.heights()[0,0]),10.)
        self.assertEqual(float(a.building_samples()[0,0]),30.)
        self.assertTrue(np.isnan(a.heights()[-1,-1]))

    def test_missing_and_height_mismatch_rejected(self):
        a,b=sector(0,0),sector(1,0)
        ah=np.ones((129,129)); bh=ah.copy()
        bh[0,0]=np.nan
        self.assertFalse(ra.seam(a,ah,b,bh)["passed"])
        bh[0,0]=1.; bh[1,0]=1.02
        self.assertFalse(ra.seam(a,ah,b,bh)["passed"])

    def test_glb_mesh_winding_and_unknown_exclusion(self):
        height=np.array([[1.,2.,3.],[1.,2.,np.nan],[1.,2.,3.]])
        v,f=ra.mesh_arrays(height)
        self.assertEqual(len(v),8)
        self.assertGreater(len(f),0)
        normals=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])
        self.assertTrue((normals[:,1]>0).all())
        with tempfile.TemporaryDirectory() as p:
            path=Path(p)/"terrain.glb"
            self.assertEqual(ra.write_glb(path,height),(len(v),len(f)))
            data=path.read_bytes()
            self.assertEqual(struct.unpack_from("<4sII",data),(b"glTF",2,len(data)))
            length,tag=struct.unpack_from("<I4s",data,12)
            self.assertEqual(tag,b"JSON")
            doc=json.loads(data[20:20+length])
            self.assertEqual(doc["accessors"][0]["count"],len(v))
            self.assertEqual(doc["accessors"][2]["count"],f.size)


class RealLasTests(unittest.TestCase):
    def test_incremental_laz_change_rebuilds_only_consumers_and_rechecks_seams(self):
        try:
            import laspy
            from pyproj import CRS
        except ImportError:
            self.skipTest("LAS and projection dependencies are tested in CI")
        x, y = grid.ANCHOR
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cache = root/"terrain"
            tiles = grid.plan([x, y, x+512, y+256])["tiles"]
            for tile, sheet in zip(tiles, ("west", "east")):
                tile.update(sourceSheets=[sheet, "shared"], status="sources-planned")
            plan = dict(kind="lidar-source-plan", schemaVersion=1, grid=grid.GRID, tiles=tiles,
                        sources=[dict(id=s, filename=ra.lc.filename(s)) for s in ("west", "east", "shared")])

            def write(sheet, offset, elevation):
                header = laspy.LasHeader(point_format=3, version="1.2")
                header.offsets = np.array([x, y, 0.])
                header.add_crs(CRS.from_epsg(5382))
                cloud = laspy.LasData(header)
                cloud.x = np.array([x+offset, x+offset+2, x+offset], dtype=float)
                cloud.y = np.array([y+10, y+10, y+12], dtype=float)
                cloud.z = np.full(3, float(elevation))
                cloud.classification = np.full(3, 2, dtype=np.uint8)
                cloud.write(root/ra.lc.filename(sheet))

            write("west", 50, 5)
            write("east", 450, 6)
            write("shared", 256, 7)
            original = ra.run(plan, root, root/"first", True, terrain_cache=cache)
            with patch.object(ra, "scan_sources", side_effect=AssertionError("unnecessary scan")):
                self.assertEqual(ra.run(plan, root, root/"same", True, terrain_cache=cache), original)
            write("west", 50, 15)
            with patch.object(ra, "scan_sources", wraps=ra.scan_sources) as scan:
                changed = ra.run(plan, root, root/"changed", True, terrain_cache=cache)
                self.assertEqual(set(scan.call_args.args[1]), {"west", "shared"})
                self.assertEqual([s.id for s in scan.call_args.args[0]], ["x0_y0"])
            self.assertTrue(changed["seams"][0]["passed"])
            self.assertEqual(changed, ra.run(plan, root, root/"cold", True))
            for sector in ("x0_y0", "x1_y0"):
                for name in ("terrain.glb", "area.json", "area.npz", "context.laz"):
                    self.assertEqual((root/"changed"/sector/name).read_bytes(), (root/"cold"/sector/name).read_bytes())
            self.assertNotEqual((root/"first/x0_y0/terrain.glb").read_bytes(),
                                (root/"changed/x0_y0/terrain.glb").read_bytes())
            (cache/"x1_y0/context.laz").write_bytes(b"truncated")
            with patch.object(ra, "scan_sources", wraps=ra.scan_sources) as scan:
                ra.run(plan, root, root/"repair", True, terrain_cache=cache)
                self.assertEqual(set(scan.call_args.args[1]), {"east", "shared"})
            write("shared", 256, 9)
            with patch.object(ra, "scan_sources", wraps=ra.scan_sources) as scan:
                ra.run(plan, root, root/"shared", True, terrain_cache=cache)
                self.assertEqual(len(scan.call_args.args[0]), 2)

    def test_different_offsets_preserved_and_context_written(self):
        try:
            import laspy
            from pyproj import CRS
        except ImportError:
            self.skipTest("LAS and projection dependencies are tested in CI")
        x0,y0=grid.ANCHOR
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); cache=root/"cache"; cache.mkdir()
            sources=[]
            for sid,offset,xx in [("A",x0-1000,[x0+1,x0+256]),
                                  ("B",x0+1000,[x0+257,x0+258])]:
                h=laspy.LasHeader(point_format=3,version="1.2")
                h.scales=np.array([.01,.01,.01]); h.offsets=np.array([offset,y0,0.])
                h.add_crs(CRS.from_epsg(5382))
                cloud=laspy.LasData(h)
                cloud.x=np.array(xx,dtype=float)
                cloud.y=np.full(2,y0+10.)
                cloud.z=np.full(2,12.)
                cloud.classification=np.full(2,2,dtype=np.uint8)
                name=ra.lc.filename(sid)
                cloud.write(cache/name)
                sources.append({"id":sid,"filename":name})
            tiles=grid.plan([x0,y0,x0+512,y0+256])["tiles"]
            for t in tiles: t.update(sourceSheets=["A","B"],status="sources-planned")
            plan={"kind":"lidar-source-plan","schemaVersion":1,"grid":grid.GRID,"tiles":tiles,"sources":sources}
            out=root/"run"
            report=ra.run(plan,cache,out,write_cloud=True)
            self.assertTrue(report["seams"][0]["passed"])
            merged=laspy.read(out/"x0_y0"/"context.laz")
            self.assertEqual(np.asarray(merged.x).tolist(),[x0+1,x0+256,x0+257,x0+258])
            self.assertEqual(np.asarray(merged.z).tolist(),[12.]*4)


if __name__ == "__main__":
    unittest.main()

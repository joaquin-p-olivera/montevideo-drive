import json
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

import regional_archive as a
import regional_urban as u
import regional_props_mesh as pm
from regional_world import glb_json
from regional_seams import primitives


class EmptyLayers(unittest.TestCase):
    def test_empty_glb_is_real_scene(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"empty.glb"
            self.assertFalse(u.write_glb(p,[]))
            self.assertEqual(primitives(p.read_bytes()),{})
            self.assertEqual(glb_json(p.read_bytes())["scene"],0)
            self.assertEqual(pm.write_preview(p,[])["nodes"],0)
            self.assertEqual(primitives(p.read_bytes()),{})

    def test_zero_source_is_not_failed_reconstruction(self):
        r={"footprints":0,"buildings":0,"emptyBuildingEvidence":{"unaccountedRoofPixels":0,"pixelAreaM2":1},
           "surfaces":{"road":{"triangles":0,"sourceAreaM2":0,"droppedTrianglesMissingTerrain":0}}}
        self.assertTrue(u.core_layers_valid(r))
        r["footprints"]=1
        self.assertFalse(u.core_layers_valid(r))
        r["footprints"]=0
        r["emptyBuildingEvidence"]["unaccountedRoofPixels"]=10000
        self.assertFalse(u.core_layers_valid(r))
        r["emptyBuildingEvidence"]["unaccountedRoofPixels"]=0
        r["surfaces"]["road"]["sourceAreaM2"]=10
        self.assertFalse(u.core_layers_valid(r))

    def test_footprint_overlap_distinguishes_rounding_from_interior(self):
        from shapely.geometry import box
        a=box(0,0,10,40)
        tiny=u.footprint_overlaps([a,box(9.995,0,20,40)])
        self.assertGreater(tiny["totalM2"],.1)
        self.assertAlmostEqual(tiny["residualM2"],0.)
        self.assertEqual(tiny["interiorOverlapPairs"],0)
        overlap=u.footprint_overlaps([a,box(9.8,0,20,40)])
        self.assertGreater(overlap["residualM2"],.1)
        self.assertEqual(overlap["interiorOverlapPairs"],1)

    def test_restore_rejects_traversal(self):
        with tempfile.TemporaryDirectory() as tmp:
            z=Path(tmp)/"bad.zip"; dest=Path(tmp)/"out"; revision="a"*64
            with ZipFile(z,"w") as archive:
                archive.writestr("../escape",b"X")
                archive.writestr("archive-manifest.json",json.dumps({"schemaVersion":1,"worldRevision":revision,
                    "files":[{"path":"../escape","bytes":1,"sha256":"a"*64}]}))
            with self.assertRaises(ValueError): a.restore(z,dest,revision)
            self.assertFalse(dest.exists())
            self.assertFalse((Path(tmp)/"escape").exists())

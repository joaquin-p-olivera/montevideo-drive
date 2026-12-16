"""Offline checks with known reflectances, calibrated projections and finite sight lines."""
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest

import numpy as np
from shapely import STRtree, box

import regional_adaptive_photometry as light
import regional_adaptive_visibility as visibility
from regional_world import encoded


def tree(x, y, **changes):
    return dict(dict(kind="tree", worldPosition=[x,y,0], heightM=8, radiusM=2,
                     evidence="municipal-and-lidar"), **changes)


def reference():
    levels = np.array([80,110,140,170])
    return np.broadcast_to(np.repeat(levels,128)[:,None,None], (512,512,3)).copy()


def camera():
    # Same optical conventions as the perspective Mapillary camera.
    cam = light.photos.Camera.__new__(light.photos.Camera)
    cam.c = np.array([0.,-16.,2.])
    cam.w = cam.h = 512
    cam.f, cam.k1, cam.k2 = .55, 0., 0.
    cam.R = np.array([[1.,0.,0.],[0.,0.,-1.],[0.,1.,0.]])
    cam.fwd = cam.R[2]
    return cam


def scene():
    starts = np.array([[-12.,0.],[-4.,0.],[4.,0.]])
    walls = (np.arange(3), starts, starts+[8.,0.], np.tile([0.,-1.],(3,1)))
    buildings = [box(x,0,x+8,8) for x,y in starts]
    return walls, buildings, [10]*3, [0]*3, STRtree(buildings)


def render(cam, world, *, obstruction=None, gain=(1,1,1)):
    image = reference()
    for k, color in enumerate(([120,120,120],[166,143,120],[120,120,120])):
        points = light.sample_points(k,cam,world)
        uv, valid = cam.project(points)
        blocked = obstruction.blocked(cam.c,points) if obstruction else np.zeros(len(points),bool)
        for (x,y), hide in zip(uv[valid].astype(int),blocked[valid]):
            image[y-1:y+2,x-1:x+2] = [90,100,112] if hide else color
    return np.clip(np.rint(image*gain),0,255).astype(np.uint8)


class Visibility(unittest.TestCase):
    def test_finite_rays_distinguish_trunk_canopy_palm_and_lamp(self):
        cam = np.array([0.,0.,2.])
        points = np.array([[0,12,2],[0,4,2],[0,12,11],[0,12,20],[4,12,2]],float)
        blockers = visibility.Obstacles([tree(0,6)])
        self.assertEqual(blockers.blocked(cam,points).tolist(),[True,False,True,False,False])
        for item in (tree(0,-6),tree(0,20),tree(0,6,worldPosition=[0,6,14])):
            self.assertFalse(visibility.Obstacles([item]).blocked(cam,points).any())
        lamp = dict(kind="lamp",worldPosition=[0,6,0],heightM=6)
        self.assertEqual(visibility.Obstacles([lamp]).blocked(cam,points).tolist(),
                         [True,False,False,False,False])
        canopy = tree(0,6,evidence="inferred-lidar-canopy")
        self.assertEqual(visibility.Obstacles([canopy]).blocked(cam,points).tolist(),
                         [False,False,True,False,False])
        palm = tree(0,6,kind="palm",canopyPeak=[2,6])
        self.assertTrue(visibility.Obstacles([palm]).blocked(cam,np.array([[4,12,12.]]))[0])

    def test_neighbor_inventory_and_rectified_mask(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            tiles = []
            for name, items in (("a",[]),("b",[tree(0,-8)])):
                (root/name).write_bytes(encoded({"instances":items}))
                tiles.append({"metadata":{"props":{"path":name}}})
            blockers = visibility.inventory(root,tiles)
        cam = camera()
        points = np.array([[0,0,2],[5,0,2],[0,-20,2]],float)
        uv, valid = visibility.ClearView(cam,blockers).project(points)
        np.testing.assert_allclose(uv,cam.project(points)[0])
        self.assertEqual(valid.tolist(),[False,True,False])


class Photometry(unittest.TestCase):
    def test_neutral_reference_and_abstention(self):
        gains = np.array([1.07,1.,.94])
        correction, reason = light.white_balance(reference()*gains)
        self.assertEqual(reason,"balanced")
        corrected = gains*correction
        self.assertLess(np.ptp(corrected),.001)
        self.assertTrue(np.all((correction >= .92) & (correction <= 1.08)))
        for image in (reference()*[1.3,1.,.7], np.full((512,512,3),120)):
            wb, status = light.white_balance(image)
            self.assertEqual(status,"neutralFallback")
            np.testing.assert_array_equal(wb,np.ones(3))
        self.assertEqual(light.white_balance(np.zeros((256,256,3))), (None,"poorReference"))

    def test_shadow_rejection_preserves_a_different_paint(self):
        pixels = np.array([[90.,80.,70.]]*10+[[180.,160.,140.]]*6+[[62.,68.,79.]]*4)
        self.assertEqual(light.shadow_mask(pixels).tolist(),[True]*10+[False]*10)
        self.assertFalse(light.shadow_mask(pixels[:10]).any())

    def test_obstruction_fraction_and_mixed_edges_cannot_inflate_support(self):
        image = np.full((100,100,3),140,np.uint8)
        uv = np.array([[x,10] for x in range(5,85,4)])
        image[9:12,4]=50
        image[9:12,8:11]=255
        stats = Counter()
        result = light.sample(image,uv,np.arange(20)>=10,None,np.ones(3),stats)
        self.assertIsNone(result)  # 8 of 20 surviving sites fall below 45%.
        self.assertEqual(stats,Counter(projected=20,obstructed=10,contaminated=1,mixedEdge=1,retained=8))

    def test_foreground_majority_and_total_occlusion(self):
        image = np.full((100,100,3),[160,145,130],np.uint8)
        image[:,:48] = [100,110,118]
        uv = np.array([[x,10] for x in range(5,85,4)])

        def observe(n):
            return light.sample(image,uv,np.arange(20)<n,None,np.ones(3),Counter())

        np.testing.assert_allclose(observe(0)[0], [100,110,118])
        self.assertEqual(observe(11)[1],9)  # Exactly 45% support.
        np.testing.assert_allclose(observe(11)[0], [160,145,130])
        self.assertIsNone(observe(20))

    def test_correction_cannot_create_clipped_paint(self):
        image = np.full((100,100,3),[240,190,150],np.uint8)
        uv = np.array([[x,10] for x in range(5,85,4)])
        stats = Counter()
        self.assertIsNone(light.sample(image,uv,np.zeros(20,bool),None,np.array([1.08,1,1]),stats))
        self.assertEqual(stats["contaminated"],20)

    def test_panorama_measures_each_wall_once_without_heading_filter(self):
        cam = light.survey.Panorama.__new__(light.survey.Panorama)
        cam.__dict__.update(vars(camera()))
        cam.fwd = -cam.fwd
        cam.w = 1024
        image = np.tile(reference(),(1,2,1))
        stats = Counter()
        rows = light.measure(cam,image,scene(),visibility.Obstacles([]),stats)
        self.assertEqual(sorted(k for k,*_ in rows), [0,1,2])
        self.assertEqual(stats["projected"],3*64)
        light.validate(stats,1)

    def test_exposure_cast_and_foreground_together(self):
        cam, world = camera(), scene()
        clear = visibility.Obstacles([])
        blockers = visibility.Obstacles([tree(.2,-8, heightM=5, radiusM=1.65)])

        def observe(image, objects):
            stats = Counter()
            rows = light.measure(cam,image,world,objects,stats)
            light.validate(stats,1)
            self.assertEqual(len(rows),3)
            _,chroma,rel,n,_ = next(row for row in rows if row[0]==1)
            return chroma, rel, n, stats

        base = observe(render(cam,world),clear)
        for objects, cast in ((clear,[1.06,1,.95]),(blockers,[1,1,1]),(blockers,[1.06,1,.95])):
            for exposure in (.85,1.15):
                image = render(cam,world,obstruction=objects,gain=np.array(cast)*exposure)
                chroma, rel, samples, stats = observe(image,objects)
                np.testing.assert_allclose(chroma,base[0],atol=.013)
                self.assertAlmostEqual(rel,base[1],delta=.015)
                self.assertEqual(stats["obstructed"]>0, objects is blockers)
                self.assertEqual(samples<base[2], objects is blockers)

    def test_reject_impossible_counts(self):
        for invalid in (None, {}, dict(balanced=True),dict(balanced=1,projected=2,retained=3),
                        dict(poorReference=1,projected=1,shadow=1),dict(neutralFallback=1,fewWalls=2)):
            with self.assertRaises(ValueError):
                light.validate(invalid,1)

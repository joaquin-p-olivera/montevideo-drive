import importlib.util
import unittest
import numpy as np
from regional_seams import compare,edges,terrain_samples
from regional_area import mesh_arrays

class SeamTest(unittest.TestCase):
    def test_t_junction_and_tolerances(self):
        a=[(0,4,2,6)]
        self.assertTrue(compare(a,[(0,2,2,4),(2,4,4,6)])["passed"])
        self.assertFalse(compare(a,[(0,1,2,3),(2,4,4,6)])["passed"])
        self.assertFalse(compare(a,[(0,4,2,6.01)])["passed"])
        self.assertTrue(compare([],[])["passed"])

    def test_terrain_edges_and_missing_vertices(self):
        h=np.ones((3,3),dtype=np.float32)
        v,f=mesh_arrays(h,step=128)
        self.assertEqual(len(terrain_samples(v,"x","east")),3)
        self.assertTrue(compare(edges(v,f,"x","east"),edges(v,f,"x","west"))["passed"])
        h[1,0]=np.nan
        v2,f2=mesh_arrays(h,step=128)
        self.assertFalse(compare(edges(v,f,"x","east"),edges(v2,f2,"x","west"))["passed"])
        self.assertEqual(len(terrain_samples(v2,"x","west")),2)

if __name__=="__main__": unittest.main()

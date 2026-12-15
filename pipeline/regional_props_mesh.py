"""Small reusable, illustrative GLB prototypes for regional prop inspection.

Production Three.js assets are intentionally not changed. A node per instance
references a shared prototype mesh; the runtime can later batch these.
"""
import json
import math
import struct

import numpy as np


def cuboid(center, size):
    cx,cy,cz=center
    dx,dy,dz=np.asarray(size)/2
    v=np.array([[cx-dx,cy-dy,cz-dz],[cx+dx,cy-dy,cz-dz],[cx+dx,cy+dy,cz-dz],[cx-dx,cy+dy,cz-dz],
                [cx-dx,cy-dy,cz+dz],[cx+dx,cy-dy,cz+dz],[cx+dx,cy+dy,cz+dz],[cx-dx,cy+dy,cz+dz]])
    f=np.array([[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],
                [3,7,6],[3,6,2],[0,4,7],[0,7,3],[1,2,6],[1,6,5]])
    return v,f


def cylinder(center,radius,height,n=10):
    cx,cy,cz=center
    angles=np.arange(n)*2*np.pi/n
    ring=np.column_stack([cx+radius*np.cos(angles),np.zeros(n),cz+radius*np.sin(angles)])
    low,high=ring.copy(),ring.copy()
    low[:,1]=cy-height/2; high[:,1]=cy+height/2
    v=np.vstack([low,high,[[cx,cy-height/2,cz],[cx,cy+height/2,cz]]])
    f=[]
    for i in range(n):
        j=(i+1)%n
        f.extend([[i,i+n,j+n],[i,j+n,j],[2*n,i,j],[2*n+1,j+n,i+n]])
    return v,np.array(f)


def ellipsoid(center, radii, n=12, rows=7):
    # Reuse explicit pole vertices (no degenerate pole triangles).
    cx,cy,cz=center; rx,ry,rz=radii
    v=[[cx,cy+ry,cz]]
    for j in range(1,rows):
        phi=np.pi*j/rows
        for i in range(n):
            a=2*np.pi*i/n
            v.append([cx+rx*np.sin(phi)*np.cos(a),cy+ry*np.cos(phi),cz+rz*np.sin(phi)*np.sin(a)])
    v.append([cx,cy-ry,cz])
    f=[]
    for i in range(n):
        k=(i+1)%n
        f.append([0,1+k,1+i])
        for j in range(rows-2):
            a=1+j*n+i; b=1+j*n+k
            f.extend([[a,b,b+n],[a,b+n,a+n]])
        last=1+(rows-2)*n
        f.append([len(v)-1,last+i,last+k])
    v=np.array(v); f=np.array(f)
    # Validate facing outward for all primitives.
    normal=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])
    wrong=(normal*(v[f].mean(axis=1)-np.asarray(center))).sum(1)<0
    f[wrong]=f[wrong][:,::-1]
    return v,f


def fronds():
    v=[];f=[]
    for angle in np.arange(9)*2*np.pi/9:
        a=np.array([np.cos(angle),0,np.sin(angle)])
        b=np.array([-np.sin(angle),0,np.cos(angle)])
        points=[np.array([0.,.86,0.]),a*.42+np.array([0,.98,0])+b*.16,
                a*.42+np.array([0,.98,0])-b*.16,a*.97+np.array([0,.77,0.])]
        k=len(v);v.extend(points);f.extend([[k,k+1,k+2],[k+1,k+3,k+2]])
    return np.array(v),np.array(f)


BARK=[.24,.15,.09,1.]
LEAF=[.27,.42,.18,1.]
PALM_LEAF=[.27,.43,.14,1.]
METAL=[.32,.34,.35,1.]
SIGN=[.16,.36,.59,1.]
GLASS=[.59,.76,.80,1.]
DARK=[.23,.26,.27,1.]
LIGHT=[.84,.84,.74,1.]


def prototypes():
    def part(mesh,color): return (*mesh,color)
    def boxpart(c,s,color): return part(cuboid(c,s),color)
    def tube(c,r,h,color): return part(cylinder(c,r,h),color)
    return {
        "tree":[tube((0,.31,0),.065,.62,BARK),part(ellipsoid((0,.70,0),(1.,.30,1.)),LEAF)],
        "palm":[tube((0,.43,0),.065,.86,BARK),part(fronds(),PALM_LEAF)],
        "lamp":[tube((0,.48,0),.075,.96,METAL),
                boxpart((.8,.93,0),(1.6,.022,.13),METAL),
                boxpart((1.55,.925,0),(.34,.027,.25),LIGHT)],
        "container":[boxpart((0,.60,0),(1.50,1.20,1.10),DARK),
                     boxpart((0,1.23,0),(1.56,.12,1.16),METAL)],
        "bus_stop":[tube((0,1.18,0),.045,2.36,METAL),
                    boxpart((0,2.26,0),(.30,.32,.045),SIGN)],
        "bus_shelter":[boxpart((0,2.45,0),(2.85,.13,1.35),METAL),
                       boxpart((0,1.25,-.58),(2.78,2.28,.075),GLASS),
                       boxpart((0,.48,-.37),(2.1,.12,.32),METAL),
                       *[tube((x,1.2,z),.055,2.4,METAL) for x in (-1.3,1.3) for z in (-.55,.55)]],
        "bike_rack":[boxpart((-.34,.42,0),(.08,.84,.08),METAL),
                     boxpart((.34,.42,0),(.08,.84,.08),METAL),
                     boxpart((0,.83,0),(.76,.08,.08),METAL)]
    }


def write_preview(path,instances):
    if not instances:
        data=json.dumps({"asset":{"version":"2.0","generator":"Montevideo Drive regional prop proxies"},
                         "scene":0,"scenes":[{}]},separators=(",",":")).encode()
        data+=b" "*(-len(data)%4)
        path.write_bytes(struct.pack("<4sII",b"glTF",2,20+len(data))+struct.pack("<I4s",len(data),b"JSON")+data)
        return {"nodes":0,"sharedMeshes":0,"prototypeTriangles":0}
    catalog=prototypes()
    doc={"asset":{"version":"2.0","generator":"Montevideo Drive regional prop proxies"},
         "scene":0,"scenes":[{"nodes":[]}],"nodes":[],"meshes":[],"materials":[],
         "buffers":[{"byteLength":0}],"bufferViews":[],"accessors":[]}
    raw=[]; offset=0; mesh_ids={}; triangles=0
    def acc(a,kind,component,target,bounds=False):
        nonlocal offset
        a=np.ascontiguousarray(a)
        view=len(doc["bufferViews"])
        doc["bufferViews"].append({"buffer":0,"byteOffset":offset,"byteLength":a.nbytes,"target":target})
        raw.append(a.tobytes());offset+=a.nbytes
        d={"bufferView":view,"componentType":component,"count":len(a),"type":kind}
        if bounds: d.update(min=a.min(0).tolist(),max=a.max(0).tolist())
        doc["accessors"].append(d)
        return len(doc["accessors"])-1
    for key in sorted({i["prototype"] for i in instances}):
        prim=[]
        for v,f,color in catalog[key]:
            v=np.asarray(v,dtype="<f4");f=np.asarray(f,dtype="<u4")
            normal=np.zeros_like(v); fn=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])
            for i in range(3): np.add.at(normal,f[:,i],fn)
            ll=np.linalg.norm(normal,axis=1); good=ll>1e-8
            normal[good]/=ll[good,None];normal[~good]=[0,1,0]
            pos=acc(v,"VEC3",5126,34962,True);norm=acc(normal,"VEC3",5126,34962)
            idx=acc(f.ravel(),"SCALAR",5125,34963)
            mat=len(doc["materials"]);triangles+=len(f)
            doc["materials"].append({"pbrMetallicRoughness":{"baseColorFactor":color,"metallicFactor":0,
                                                               "roughnessFactor":.85},"doubleSided":True})
            prim.append({"attributes":{"POSITION":pos,"NORMAL":norm},"indices":idx,"material":mat})
        mesh_ids[key]=len(doc["meshes"])
        doc["meshes"].append({"name":key,"primitives":prim})
    for i in instances:
        x,y,z=i["localPosition"];angle=i["headingRad"];scale=i["previewScale"]
        doc["nodes"].append({"name":i["id"],"mesh":mesh_ids[i["prototype"]],
                             "translation":[x,z,-y],"rotation":[0,math.sin(angle/2),0,math.cos(angle/2)],
                             "scale":scale,"extras":{"prototype":i["prototype"]}})
        doc["scenes"][0]["nodes"].append(len(doc["nodes"])-1)
    doc["buffers"][0]["byteLength"]=offset
    encoded=json.dumps(doc,separators=(",",":")).encode();encoded+=b" "*(-len(encoded)%4)
    blob=b"".join(raw)
    path.write_bytes(struct.pack("<4sII",b"glTF",2,12+8+len(encoded)+8+len(blob))
                     +struct.pack("<I4s",len(encoded),b"JSON")+encoded
                     +struct.pack("<I4s",len(blob),b"BIN\0")+blob)
    return {"nodes":len(instances),"sharedMeshes":len(mesh_ids),"prototypeTriangles":triangles}

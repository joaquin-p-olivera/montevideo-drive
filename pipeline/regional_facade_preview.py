"""Texture the vertical faces of a copy of a regional building GLB."""
from io import BytesIO
import json
import struct

import numpy as np
from PIL import Image, ImageDraw

from regional_world import glb_json, require


def swatch(material, style):
    """Tileable, neutral sRGB modulation for one estimated bay and storey."""
    image = Image.new("RGB", (128, 128), "white")
    draw = ImageDraw.Draw(image)
    if material in ("brick", "stone"):
        step = 4 if material == "brick" else 16
        for y in range(0, 128, step):
            draw.line((0, y, 127, y), fill="#cecec9")
            for x in range((y//step % 2)*step, 128, step*2):
                draw.line((x, y, x, y+step), fill="#dededa")
    elif material == "concrete":
        draw.line((0, 0, 127, 0), fill="#b0b0ae", width=2)
    left = {"house": 36, "block": 27, "tower": 18}[style]
    right = 128-left
    draw.rectangle((left-3, 23, right+3, 94), fill="#aaa9a5")
    draw.rectangle((left, 26, right, 91), fill="#374454")
    for y in range(30, 88):
        value = 124 - (y-30)
        draw.line((left+4, y, right-4, y), fill=(value-20, value, value+22))
    draw.rectangle((62, 29, 65, 88), fill="#dededa")
    draw.rectangle((left-5, 93, right+5, 97), fill="#d6d5d0")
    draw.line((left-4, 98, right+4, 98), fill="#989792", width=2)
    stream = BytesIO()
    image.save(stream, format="PNG")
    return stream.getvalue()


def texture(source, meshes, rows):
    doc = glb_json(source)
    require("images" not in doc and "textures" not in doc, "Expected plain urban GLB")
    size = struct.unpack_from("<I", source, 12)[0]
    payload = bytearray(source[28+size:])
    textures = {}

    def append(raw):
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(payload), "byteLength": len(raw)})
        payload.extend(raw)
        payload.extend(bytes(-len(raw) % 4))
        return len(doc["bufferViews"])-1

    for node in doc["nodes"]:
        bid = node["name"]
        vertices, faces = meshes[bid]
        row = rows[bid]
        triangles = vertices[faces]
        normals = np.cross(triangles[:, 1]-triangles[:, 0], triangles[:, 2]-triangles[:, 0])
        wall = np.abs(normals[:, 1]) < .1*np.linalg.norm(normals, axis=1)
        if not wall.any():
            continue
        key = row["material"], row["style"]
        if key not in textures:
            textures[key] = len(textures)
            doc.setdefault("images", []).append({"bufferView": append(swatch(*key)), "mimeType": "image/png"})
            doc.setdefault("textures", []).append({"source": textures[key]})
        # The regional writer gives each planar face its own vertices. Project
        # along the dominant horizontal axis to avoid stretching at corners.
        local = vertices - vertices.min(axis=0)
        uv = np.zeros((len(vertices), 2), dtype="<f4")
        along_x = np.abs(normals[:, 2]) >= np.abs(normals[:, 0])
        for mask, axis in ((along_x, 0), (~along_x, 2)):
            ids = faces[wall & mask].ravel()
            uv[ids, 0] = local[ids, axis] / 3.2
        uv[:, 1] = -local[:, 1] * row["floors"] / local[:, 1].max()
        primitives = doc["meshes"][node["mesh"]]["primitives"]
        original = primitives.pop()
        # Reorder the existing private index buffer in the copy. Both passes
        # share the original positions/normals and together draw each face once.
        wall_indices = original["indices"]
        if not wall.all():
            indices = doc["accessors"][wall_indices]
            view = doc["bufferViews"][indices["bufferView"]]
            require(view["byteLength"] == faces.nbytes and not indices.get("byteOffset"),
                    "Expected a dedicated index buffer per building")
            start = view["byteOffset"]
            other = faces[~wall]
            payload[start:start+faces.nbytes] = other.tobytes() + faces[wall].tobytes()
            indices["count"] = other.size
            primitives.append(original)
            wall_indices = len(doc["accessors"])
            doc["accessors"].append({**indices, "byteOffset": other.nbytes, "count": faces.size-other.size})
        view_id = append(uv.tobytes())
        doc["bufferViews"][view_id]["target"] = 34962
        attrs = {**original["attributes"], "TEXCOORD_0": len(doc["accessors"])}
        doc["accessors"].append({"bufferView": view_id, "componentType": 5126, "type": "VEC2", "count": len(uv)})
        rgb = [c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4 for c in row["colorSRGB"]]
        material = {"baseColorFactor": rgb+[1.], "metallicFactor": 0., "roughnessFactor": .85,
                    "baseColorTexture": {"index": textures[key]}}
        primitives.append({"attributes": attrs, "material": len(doc["materials"]),
                           "indices": wall_indices})
        doc["materials"].append({"doubleSided": True, "pbrMetallicRoughness": material})
    doc["buffers"][0]["byteLength"] = len(payload)
    header = json.dumps(doc, separators=(",", ":"), allow_nan=False).encode()
    header += b" " * (-len(header) % 4)
    return (struct.pack("<4sIIII", b"glTF", 2, 28+len(header)+len(payload), len(header), 0x4e4f534a)
            + header + struct.pack("<I4s", len(payload), b"BIN\0") + payload)

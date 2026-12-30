# Part of WebSfM, https://github.com/fdahle/websfm
# Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

"""WebSfM's mesh exports in MeshLab (scripts/interop/README.md): each PLY, OBJ and STL
loaded with MeshLab's own readers (pymeshlab), against what expected.json ▸ meshes says
is in it: the counts, every vertex (an STL's shift added back), the faces, the colours,
and a textured OBJ's UVs (v up, as OBJ counts) and its pages (pymeshlab names a
face's page nowhere, so the pages are checked by name). Prints one JSON line;
exit 1 on a failure.

  <python with pymeshlab> check_meshlab.py <outDir>
"""
import json, os, sys
import numpy as np
import pymeshlab

out = sys.argv[1]
exp = json.load(open(os.path.join(out, 'expected.json')))['meshes']
problems = []
results = []


sets = []  # a mesh lives only as long as its MeshSet


def load(name):
    ms = pymeshlab.MeshSet()
    ms.load_new_mesh(os.path.join(out, name))
    sets.append(ms)
    return ms.current_mesh()


plain = exp['plain']
P = np.array(plain['pos'], dtype=np.float64).reshape(-1, 3)
F = np.array(plain['idx'], dtype=np.int64).reshape(-1, 3)
C = np.array(plain['col'], dtype=np.float64).reshape(-1, 3) if plain['col'] else None

for f in exp['files']:
    m = load(f['file'])
    r = {'file': f['file'], 'vertices': m.vertex_number(), 'faces': m.face_number()}
    V = m.vertex_matrix().astype(np.float64)
    FF = m.face_matrix().astype(np.int64)
    if f['shift']:
        V = V + np.array(f['shift'], dtype=np.float64)
        # STL keeps no shared vertices: compare each face's corners with the truth's.
        if m.face_number() != plain['faces']:
            problems.append(f"{f['file']}: {m.face_number()} faces, expected {plain['faces']}")
        else:
            r['maxPosM'] = float(np.abs(V[FF] - P[F]).max())
    else:
        if m.vertex_number() != plain['vertices'] or m.face_number() != plain['faces']:
            problems.append(
                f"{f['file']}: {m.vertex_number()} vertices / {m.face_number()} faces, "
                f"expected {plain['vertices']} / {plain['faces']}"
            )
        else:
            r['maxPosM'] = float(np.abs(V - P).max())
            r['facesSame'] = bool((FF == F).all())
            if not r['facesSame']:
                problems.append(f"{f['file']}: faces differ")
            if f['color']:
                if not m.has_vertex_color():
                    problems.append(f"{f['file']}: no vertex colours read")
                else:
                    got = m.vertex_color_matrix()[:, :3] * 255
                    r['maxColour'] = float(np.abs(got - C).max())
    results.append(r)

t = exp['textured']
m = load(t['file'])
r = {'file': t['file'], 'vertices': m.vertex_number(), 'faces': m.face_number()}
TP = np.array(t['pos'], dtype=np.float64).reshape(-1, 3)
TF = np.array(t['idx'], dtype=np.int64).reshape(-1, 3)
TU = np.array(t['uv'], dtype=np.float64).reshape(-1, 2)
if m.face_number() != t['faces']:
    problems.append(f"{t['file']}: {m.face_number()} faces, expected {t['faces']}")
else:
    V = m.vertex_matrix().astype(np.float64)
    FF = m.face_matrix().astype(np.int64)
    r['maxPosM'] = float(np.abs(V[FF] - TP[TF]).max())
    if not m.has_wedge_tex_coord():
        problems.append(f"{t['file']}: no texture coordinates read")
    else:
        W = m.wedge_tex_coord_matrix().reshape(-1, 3, 2)
        want = TU[TF].copy()
        want[..., 1] = 1 - want[..., 1]  # OBJ's v runs up
        r['maxUv'] = float(np.abs(W - want).max())
    textures = m.textures()
    r['textures'] = sorted(textures.keys()) if isinstance(textures, dict) else []
    if sorted(os.path.basename(k) for k in r['textures']) != sorted(t['pages']):
        problems.append(f"{t['file']}: textures {r['textures']}, expected {t['pages']}")
results.append(r)

print(json.dumps({'results': results, 'problems': problems}))
sys.exit(1 if problems else 0)

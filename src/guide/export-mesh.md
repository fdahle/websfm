---
id: export-mesh
title: Export Mesh
summary: Write a mesh to PLY, glTF, OBJ or STL, with its texture where the format carries one, reduced for the file if you ask.
category: Products and export
order: 106
---
**Export ▸ Mesh** writes the mesh you pick. glTF (.glb) and OBJ keep a
[texture](guide:texture-mesh); PLY keeps vertex colours; STL is geometry only, for
3D printing and CAD. With **Georeference** ticked, the mesh is written in the project CRS.
glTF is written with its y axis up, as the format defines it, so Blender and web viewers
show the mesh upright; the other formats keep the project's z axis up.

## Reduce to triangles
<!-- param: meshTriangles  default: 0 -->
Writes the mesh [decimated](help:mesh-decimation) to about this many triangles, for a
viewer, a web page or a slicer that cannot take the full mesh. 0 keeps every triangle.
The mesh in the project stays as it is. A reduced mesh is written without its texture:
merged triangles cannot keep it. To keep one, decimate first
([Decimate Mesh](guide:decimate-mesh)), then texture the smaller mesh.

# Interop check

Do the tools people open WebSfM's exports in read them as WebSfM wrote them?

```bash
npm run check:interop            # Docker for GDAL, PDAL and COLMAP
COLMAP_BIN=colmap npm run check:interop   # a local COLMAP instead of its image
```

`make-exports.mjs` writes known synthetic data through the same functions the app's
Export menu calls, and `expected.json` with what each file must contain. `check.mjs`
then has the other tools read the files:

| Export | Tool | What must hold |
| --- | --- | --- |
| DEM COG, DEM GeoTIFF, the stored DEM product (COG builder), ortho GeoTIFF | GDAL (`check_gdal.py`) | GDAL's COG validator with its full check passes; EPSG, geotransform, nodata, values at known cells, the hole is nodata, the ortho's 4th band is alpha |
| LAS, LAZ, COPC | PDAL (`readers.las`, and `readers.copc` for the COPC) | point count in the header and decoded, bounds, EPSG, classes, 16-bit colour |
| LAS, LAZ, COPC, binary and ASCII PLY with attributes | PDAL, then WebSfM's own importer (LAS, LAZ) | point format 3 (COPC 7) with intensity, GPS time, classes 0/1/2/7 and a float `distance` in extra bytes, NaN kept; read back by WebSfM identical to the source (LASzip on format 3 with extra bytes included). The ASCII PLY carries no NaN: PDAL reads no spelling of it in text |
| COLMAP text and binary model | COLMAP `bundle_adjuster` | it reads every observation, and its own reprojection of our points into our cameras is ~0 px (a flipped rotation gives 21 px) |

| Metashape XML (cameras, a Brown lens, markers) | Metashape 2.x, locally (`METASHAPE_PYTHON`, `check_metashape.py`) | Import Cameras places every camera, and Metashape's own `camera.project` of six points lands where WebSfM projects them (within 4× the lens fit's RMS, at least 0.01 px; swapping p1 and p2 is 7.8 px). Import Markers: each marker, marked where WebSfM sees its point, triangulates back onto it within 0.1 mm (half a pixel off is 3 mm) |

`METASHAPE_PYTHON` is a Python that imports Metashape (here
`~/miniconda3/envs/hist_env3/bin/python`); without it the Metashape row is skipped, as in CI.

CI runs it in the `interop` job (.github/workflows/verify.yml) with COLMAP 3.9 from
Ubuntu's packages; locally it ran with COLMAP 4.0. GDAL and PDAL images are pinned in
`check.mjs`.

Not covered yet: meshes (OBJ / PLY / GLB in Blender or MeshLab), 3D Tiles (Cesium's
validator), the COLMAP database, Metashape marker references (a georeferenced chunk).

# Interop check

Do the tools people open WebSfM's exports in read them as WebSfM wrote them?

```bash
npm run check:interop            # Docker for GDAL, PDAL and COLMAP, npm for the validators
COLMAP_BIN=colmap npm run check:interop   # a local COLMAP instead of its image
```

`make-exports.mjs` writes known synthetic data through the same functions the app's
Export menu calls, and `expected.json` with what each file must contain. `check.mjs`
then has the other tools read the files:

| Export | Tool | What must hold |
| --- | --- | --- |
| DEM COG, DEM GeoTIFF, the stored DEM product (COG builder), ortho GeoTIFF | GDAL (`check_gdal.py`) | GDAL's COG validator with its full check passes; EPSG, geotransform, nodata, values at known cells, the hole is nodata, the ortho's 4th band is alpha |
| Vector layer as GeoPackage, Shapefile, DXF | GDAL (`check_gdal.py`: GDAL's GeoPackage validator, then OGR) | polygons with a hole and a UTF-8 name, contours with elevation and index; feature counts, names, areas, validity, heights, EPSG (GeoPackage and Shapefile), DXF layers |
| LAS, LAZ, COPC | PDAL (`readers.las`, and `readers.copc` for the COPC) | point count in the header and decoded, bounds, EPSG, classes, 16-bit colour |
| E57 | PDAL (`readers.e57`, libE57Format, which checks every page's checksum) | points decoded, bounds, 8-bit colour scaled to 16 bits |
| COPC, LAS, E57 from an octree with the Points filters | PDAL (`readers.copc`, `readers.las`, `readers.e57`) | the filtered count, decoded and in the header; bounds, the header's box the written points' own; only the kept class |
| LAS, LAZ, COPC, binary and ASCII PLY with attributes | PDAL, then WebSfM's own importer (LAS, LAZ) | point format 3 (COPC 7) with intensity, GPS time, classes 0/1/2/7 and a float `distance` in extra bytes, NaN kept; read back by WebSfM identical to the source (LASzip on format 3 with extra bytes included). The ASCII PLY carries no NaN: PDAL reads no spelling of it in text |
| COLMAP text and binary model | COLMAP `bundle_adjuster` | it reads every observation, and its own reprojection of our points into our cameras is ~0 px (a flipped rotation gives 21 px) |
| COLMAP database (`writeColmapDatabase`, the same SQLite build as the app) with its workspace model | COLMAP `point_triangulator` | with the model's poses and its points cleared, COLMAP triangulates every point again from the database's keypoints and matches: each lands on the scene's grid within 1e-5 m, reprojects within 1e-3 px, and is seen by every photo at one keypoint index (keypoints without COLMAP's half-pixel shift are 4 mm and 0.1 px off) |
| GLB meshes (coloured, plain, textured with two atlas pages; the export's CRS shift) | Khronos's glTF validator (npm `gltf-validator`) | no errors or warnings |
| 3D Tiles: a point tileset (`lodToTiles`) and mesh tilesets, untextured and textured (`meshToTiles`) | Cesium's 3D Tiles validator (npm `3d-tiles-validator`), which also validates each tile's GLB | no errors or warnings (infos: EXT_structural_metadata, which it does not validate; atlas pages shared by URI) |
| PLY meshes (binary, ASCII, coloured, coordinates in UTM), OBJ (coloured; textured with its MTL and two atlas pages), STL with its CRS shift | MeshLab's readers (pymeshlab, `MESHLAB_PYTHON`, `check_meshlab.py`) | every vertex where it was written (PLY and OBJ within 1e-6 m at UTM size, STL within 0.1 mm after its shift), the faces as written, colours within one level (OBJ's three decimals), a textured OBJ's UVs within 1e-5 with v up and both pages found (v left down is 0.98 off; 0-based OBJ faces fail) |
| Metashape XML (cameras, a Brown lens, markers) | Metashape 2.x, locally (`METASHAPE_PYTHON`, `check_metashape.py`) | Import Cameras places every camera, and Metashape's own `camera.project` of six points lands where WebSfM projects them (within 4× the lens fit's RMS, at least 0.01 px; swapping p1 and p2 is 7.8 px). Import Markers: each marker, marked where WebSfM sees its point, triangulates back onto it within 0.1 mm (half a pixel off is 3 mm). Georeferenced (`metashape-georef.xml`, a nadir block in UTM 32N west of its central meridian, modelled in the local metric frame): the chunk is WGS 84, every camera within 0.1 mm of where WebSfM puts it, each GCP projects within the same tolerance, every marker reference is the surveyed point, and each checkpoint's error in Metashape equals WebSfM's residual within 1 mm (leaving out the local frame's rotation is 2.6 mm, the convergence the wrong way 0.56 m). Film (`metashape-film.xml`, two scans of one film camera, each with its own turned and sheared scan affine, a self-calibrated lens): with the scans' camera set to Film camera first, Import Cameras and Import Markers give a film camera with all 8 fiducials, and `camera.project` of five points lands within 0.001 px of WebSfM's scan pixel (the fiducials' y the wrong way is 1,810 px) |

`METASHAPE_PYTHON` is a Python that imports Metashape (here
`~/miniconda3/envs/hist_env3/bin/python`); without it the Metashape row is skipped, as in CI.
`MESHLAB_PYTHON` is a Python that imports pymeshlab (here
`/data1/websfm_eval/shared/tools/pymeshlab-venv/bin/python`; CI installs pymeshlab with pip);
without it the MeshLab row is skipped.

CI runs it in the `interop` job (.github/workflows/verify.yml) with COLMAP 3.9 from
Ubuntu's packages; locally it ran with COLMAP 4.0. GDAL and PDAL images are pinned in
`check.mjs`.

The two validators are npm packages pinned in `check.mjs` and installed with npm into
`VALIDATORS_DIR` (default `<outDir>/.validators`, reused when the versions match); they
are not project dependencies.

OpenMVG's sfm_data.json is not in the script, since OpenMVG has no package or image to run: its
`openMVG_main_ConvertSfM_DataFormat`, built from the v2.1 source, read the same scene's file and
wrote it back with every number as it was. Without `polymorphic_id` it refuses the file.

Not covered yet: meshes opened in Blender or MeshLab (OBJ / PLY).

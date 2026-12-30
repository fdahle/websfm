# Part of WebSfM, https://github.com/fdahle/websfm
# Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

"""GDAL reads WebSfM's raster and vector exports (scripts/interop/README.md).

Run in GDAL's image:  python3 check_gdal.py <outDir>
Checks every GeoTIFF of expected.json: GDAL's own COG validator (full check) where the
file is a COG, the CRS (EPSG), the geotransform, nodata, and the values at known cells.
Then the vector layer: GDAL's GeoPackage validator, and the GeoPackage, Shapefile and
DXF through OGR (feature counts, names, areas, heights, CRS).
Exit 1 on any failure, with every failure listed.
"""
import json
import math
import sys
from pathlib import Path

from osgeo import gdal, osr
from osgeo_utils.samples.validate_cloud_optimized_geotiff import validate

gdal.UseExceptions()
out = Path(sys.argv[1])
exp = json.loads((out / "expected.json").read_text())
fails = []


def check(cond, msg):
    if not cond:
        fails.append(msg)


def epsg_of(ds):
    srs = osr.SpatialReference(wkt=ds.GetProjection())
    srs.AutoIdentifyEPSG()
    code = srs.GetAuthorityCode(None)
    return int(code) if code else None


def common(name, ds, e):
    check(epsg_of(ds) == e["epsg"], f"{name}: EPSG {epsg_of(ds)}, expected {e['epsg']}")
    check((ds.RasterXSize, ds.RasterYSize) == (e["width"], e["height"]), f"{name}: size {ds.RasterXSize}x{ds.RasterYSize}")
    gt = ds.GetGeoTransform()
    check(all(abs(a - b) < 1e-6 for a, b in zip(gt, e["geotransform"])), f"{name}: geotransform {gt}")


def cog(name, path):
    warnings, errors, _ = validate(str(path), full_check=True)
    check(not errors, f"{name}: not a valid COG: {errors}")
    if warnings:
        print(f"  {name}: COG warnings {warnings}")


# DEM
d = exp["dem"]
for name, f in d["files"].items():
    path = out / name
    ds = gdal.Open(str(path))
    common(name, ds, d)
    if f["cog"]:
        cog(name, path)
        check(ds.GetRasterBand(1).GetOverviewCount() >= 1, f"{name}: no overviews")
    band = ds.GetRasterBand(1)
    nd = band.GetNoDataValue()
    if f["nodata"] == "nan":
        check(nd is not None and math.isnan(nd), f"{name}: nodata {nd}, expected nan")
    else:
        check(nd == f["nodata"], f"{name}: nodata {nd}, expected {f['nodata']}")
    a = band.ReadAsArray()
    for s in d["samples"]:
        v = float(a[s["row"], s["col"]])
        check(abs(v - s["z"]) < 1e-4, f"{name}: ({s['col']},{s['row']}) = {v}, expected {s['z']}")
    h = float(a[d["hole"]["row"], d["hole"]["col"]])
    check((math.isnan(h) if f["nodata"] == "nan" else h == f["nodata"]), f"{name}: hole cell = {h}, expected nodata")
    print(f"  {name}: read by GDAL {gdal.__version__}")

# Ortho
o = exp["ortho"]
ds = gdal.Open(str(out / o["file"]))
common(o["file"], ds, o)
check(ds.RasterCount == o["bands"], f"{o['file']}: {ds.RasterCount} bands, expected {o['bands']}")
check(
    ds.GetRasterBand(4).GetColorInterpretation() == gdal.GCI_AlphaBand,
    f"{o['file']}: band 4 is not alpha ({gdal.GetColorInterpretationName(ds.GetRasterBand(4).GetColorInterpretation())})",
)
arr = ds.ReadAsArray()
for s in o["samples"]:
    got = [int(arr[b, s["row"], s["col"]]) for b in range(4)]
    check(got == s["rgba"], f"{o['file']}: ({s['col']},{s['row']}) = {got}, expected {s['rgba']}")
print(f"  {o['file']}: read by GDAL")

# ── The vector layer: GeoPackage (GDAL's validator), Shapefile and DXF through OGR ──
from osgeo import ogr  # noqa: E402
from osgeo_utils.samples.validate_gpkg import check as validate_gpkg  # noqa: E402

v = exp["vectors"]
try:
    validate_gpkg(str(out / v["gpkg"]["file"]))
except Exception as err:  # the validator raises on the first breach of the standard
    fails.append(f"{v['gpkg']['file']}: GeoPackage validator: {err}")


def layer_epsg(layer):
    srs = layer.GetSpatialRef()
    if srs is None:
        return None
    srs.AutoIdentifyEPSG()
    code = srs.GetAuthorityCode(None)
    return int(code) if code else None


def check_layers(tag, polygons, lines):
    p = v["polygons"]
    check(polygons.GetFeatureCount() == p["count"], f"{tag}: {polygons.GetFeatureCount()} polygons, expected {p['count']}")
    check(layer_epsg(polygons) == v["epsg"], f"{tag}: polygons in EPSG {layer_epsg(polygons)}, expected {v['epsg']}")
    feats = list(polygons)
    check([f.GetField("name") for f in feats] == p["names"], f"{tag}: names {[f.GetField('name') for f in feats]}")
    area = feats[0].GetGeometryRef().GetArea() if feats else None
    check(area is not None and abs(area - p["area"]) < 1e-6, f"{tag}: first polygon's area {area}, expected {p['area']}")
    check(all(f.GetGeometryRef().IsValid() for f in feats), f"{tag}: a polygon is not valid (ring order or closure)")
    l = v["lines"]
    check(lines.GetFeatureCount() == l["count"], f"{tag}: {lines.GetFeatureCount()} lines, expected {l['count']}")
    feats = list(lines)
    check([f.GetField("elevation") for f in feats] == l["elevations"], f"{tag}: elevations {[f.GetField('elevation') for f in feats]}")
    check([f.GetField("index") for f in feats] == l["index"], f"{tag}: index {[f.GetField('index') for f in feats]}")
    print(f"  {tag}: read by GDAL")


ds = ogr.Open(str(out / v["gpkg"]["file"]))
check_layers(v["gpkg"]["file"], ds.GetLayerByName(v["gpkg"]["polygons"]), ds.GetLayerByName(v["gpkg"]["lines"]))
shp_p, shp_l = ogr.Open(str(out / v["shp"]["polygons"])), ogr.Open(str(out / v["shp"]["lines"]))
check_layers("vectors.shp", shp_p.GetLayer(0), shp_l.GetLayer(0))
dxf_ds = ogr.Open(str(out / v["dxf"]["file"]))  # held: a layer dies with its dataset
dxf = dxf_ds.GetLayer(0)
d = v["dxf"]
check(dxf.GetFeatureCount() == d["polylines"], f"{d['file']}: {dxf.GetFeatureCount()} entities, expected {d['polylines']}")
dxf_feats = list(dxf)
dxf_layers = sorted({f.GetField("Layer") for f in dxf_feats})
check(dxf_layers == d["layers"], f"{d['file']}: layers {dxf_layers}, expected {d['layers']}")
contours = [f.GetGeometryRef().GetZ(0) for f in dxf_feats if f.GetGeometryRef().GetZ(0) != 0]
check(contours == v["lines"]["elevations"], f"{d['file']}: contour heights {contours}")
print(f"  {d['file']}: read by GDAL")

if fails:
    print("GDAL check FAILED:\n  " + "\n  ".join(fails))
    sys.exit(1)
print("GDAL check passed")

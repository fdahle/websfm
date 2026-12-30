# Part of WebSfM, https://github.com/fdahle/websfm
# Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

"""WebSfM's Metashape XML in Metashape (scripts/interop/README.md): a chunk with one
placeholder photo per camera, File ▸ Import ▸ Import Cameras of the file, then each
probe point through Metashape's own camera.project, against the pixel WebSfM projects
it to (expected.json ▸ metashape). Prints one JSON line; exit 1 on a failure.

  QT_QPA_PLATFORM=offscreen <python with Metashape> check_metashape.py <outDir>
"""
import json, os, sys
import Metashape
from PIL import Image

out = sys.argv[1]
exp = json.load(open(os.path.join(out, 'expected.json')))['metashape']
work = os.path.join(out, 'metashape-work')
os.makedirs(work, exist_ok=True)
paths = []
for label in exp['labels']:
    p = os.path.join(work, label + '.jpg')
    Image.new('L', (exp['width'], exp['height']), 128).save(p, quality=50)
    paths.append(p)
doc = Metashape.Document()
chunk = doc.addChunk()
chunk.addPhotos(paths)
chunk.importCameras(os.path.join(out, exp['file']), format=Metashape.CamerasFormatXML)
byLabel = {c.label: c for c in chunk.cameras}
worst, n, missing = 0.0, 0, []
for k, label in enumerate(exp['labels']):
    cam = byLabel.get(label)
    if cam is None or cam.transform is None:
        missing.append(label)
        continue
    for probe in exp['probes']:
        q = cam.project(Metashape.Vector(probe['X']))
        if q is None:
            missing.append(f"{label}: no projection of {probe['X']}")
            continue
        u, v = probe['pixels'][k]
        worst = max(worst, ((q.x - u) ** 2 + (q.y - v) ** 2) ** 0.5)
        n += 1
# Markers: Import Markers on the same chunk; each is triangulated from WebSfM's marks.
chunk.importMarkers(os.path.join(out, exp['markersFile']))
markerWorst, markers = 0.0, 0
for m in chunk.markers:
    i = int(m.label.split('_')[1])
    pos = m.position
    if pos is None or len(m.projections.keys()) != len(exp['labels']):
        missing.append(f'{m.label}: {len(m.projections.keys())} marks, position {pos}')
        continue
    X = exp['probes'][i]['X']
    markerWorst = max(markerWorst, sum((pos[k] - X[k]) ** 2 for k in range(3)) ** 0.5)
    markers += 1
s = chunk.sensors[0]

# The georeferenced document (expected.json ▸ metashapeGeo): a chunk in WGS 84 with
# GCPs as markers with references. Each camera's centre against where WebSfM puts it,
# each GCP's true point through Metashape's camera.project against WebSfM's pixel, each
# marker's reference against the surveyed point, and each checkpoint's error
# (reference minus estimate, east/north/up) against WebSfM's residual (reference minus
# the true point). A control marker's estimate leans on its reference, so only its
# reference is compared.
geo = None
g = json.load(open(os.path.join(out, 'expected.json'))).get('metashapeGeo')
if g:
    gpaths = []
    for label in g['labels']:
        p = os.path.join(work, label + '.jpg')
        Image.new('L', (g['width'], g['height']), 128).save(p, quality=50)
        gpaths.append(p)
    gc = doc.addChunk()
    gc.addPhotos(gpaths)
    gfile = os.path.join(out, g['file'])
    gc.importCameras(gfile, format=Metashape.CamerasFormatXML)
    gc.importMarkers(gfile)
    crs, M = gc.crs, gc.transform.matrix
    to_ecef = lambda lonlath: crs.unproject(Metashape.Vector(lonlath))
    gbyLabel = {c.label: c for c in gc.cameras}
    centreWorst, gcams, gworst, gn = 0.0, 0, 0.0, 0
    for k, label in enumerate(g['labels']):
        cam = gbyLabel.get(label)
        if cam is None or cam.transform is None:
            missing.append(f'georef {label}')
            continue
        gcams += 1
        centreWorst = max(centreWorst, (M.mulp(cam.center) - to_ecef(g['centres'][k])).norm())
        for gp in g['gcps']:
            q = cam.project(M.inv().mulp(to_ecef(gp['true'])))
            u, v = gp['pixels'][k]
            gworst = max(gworst, ((q.x - u) ** 2 + (q.y - v) ** 2) ** 0.5)
            gn += 1
    byName = {m.label: m for m in gc.markers}
    errWorst, refWorst, control, checks, errors = 0.0, 0.0, 0, 0, []
    for gp in g['gcps']:
        m = byName.get(gp['label'])
        if m is None or m.position is None or m.reference.location is None:
            missing.append(f"georef marker {gp['label']}")
            continue
        if m.reference.enabled == gp['check']:
            missing.append(f"georef marker {gp['label']}: reference {'on' if m.reference.enabled else 'off'}")
        ref = to_ecef(m.reference.location)
        refWorst = max(refWorst, (ref - to_ecef(gp['surveyed'])).norm())
        if not gp['check']:
            control += 1
            continue
        checks += 1
        est = M.mulp(m.position)
        true = to_ecef(gp['true'])
        enu = crs.localframe(true)
        err = enu.mulv(ref - est)  # Metashape's marker error, east/north/up
        residual = enu.mulv(ref - true)  # WebSfM's: the survey against the true point
        errors.append({'error': [err.x, err.y, err.z], 'residual': [residual.x, residual.y, residual.z]})
        errWorst = max(errWorst, max(abs(err[i] - residual[i]) for i in range(3)))
    geo = {
        'crs': crs.name,
        'cameras': gcams,
        'centreMaxM': centreWorst,
        'projections': gn,
        'maxPx': gworst,
        'control': control,
        'checks': checks,
        'referenceMaxM': refWorst,
        'errors': errors,
        'errorVsResidualMaxM': errWorst,
    }

# The film document (expected.json ▸ metashapeFilm): placeholder scans whose camera is
# set to Film camera with fiducial marks first, as the help says (Metashape's own film
# export imports no other way), Import Cameras, then Import Markers for the fiducials;
# each probe through camera.project against WebSfM's scan pixel.
film = None
fe = json.load(open(os.path.join(out, 'expected.json'))).get('metashapeFilm')
if fe:
    fpaths = []
    for label in fe['labels']:
        p = os.path.join(work, label + '.tif')
        Image.new('L', (fe['width'], fe['height']), 128).save(p)
        fpaths.append(p)
    fc = doc.addChunk()
    fc.addPhotos(fpaths)
    for sensor in fc.sensors:
        sensor.film_camera = True
    ffile = os.path.join(out, fe['file'])
    fc.importCameras(ffile, format=Metashape.CamerasFormatXML)
    fc.importMarkers(ffile)
    fbyLabel = {c.label: c for c in fc.cameras}
    fworst, fn = 0.0, 0
    for k, label in enumerate(fe['labels']):
        cam = fbyLabel.get(label)
        if cam is None or cam.transform is None:
            missing.append(f'film {label}')
            continue
        for probe in fe['probes']:
            q = cam.project(Metashape.Vector(probe['X']))
            if q is None:
                missing.append(f"film {label}: no projection of {probe['X']}")
                continue
            u, v = probe['pixels'][k]
            fworst = max(fworst, ((q.x - u) ** 2 + (q.y - v) ** 2) ** 0.5)
            fn += 1
    fs = fc.cameras[0].sensor
    film = {
        'film': bool(fs.film_camera),
        'fiducials': len(fs.fiducials),
        'cameras': sum(1 for c in fc.cameras if c.transform is not None),
        'projections': fn,
        'maxPx': fworst,
        'f': fs.calibration.f,
    }

print(json.dumps({
    'film': film,
    'geo': geo,
    'markers': markers,
    'markerMaxM': markerWorst,
    'version': Metashape.app.version,
    'cameras': sum(1 for c in chunk.cameras if c.transform is not None),
    'projections': n,
    'maxPx': worst,
    'missing': missing,
    'sensor': {'width': s.width, 'height': s.height, 'f': s.calibration.f},
}))
sys.exit(1 if missing or n == 0 else 0)

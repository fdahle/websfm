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
print(json.dumps({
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

// What the steps of an export do (ExportModal.vue): which points go into a cloud's
// file, how many triangles a mesh's file keeps, and the size of a raster's grid.
// Messages from core/i18n/<lang>/export.js.
import { msg } from '../i18n/msg.js'

// classes: [{ value, count }] (the cloud's classes); excluded: the class values left
// out; inRegion: only the points inside the Region are written.
export function exportPointsEffect({ classes = [], excluded = [], inRegion = false } = {}) {
  const n = classes.filter((c) => excluded.includes(c.value)).reduce((a, c) => a + c.count, 0)
  if (n && inRegion) return msg('export.points.classesAndRegion', { n })
  if (n) return msg('export.points.classes', { n })
  return msg(inRegion ? 'export.points.region' : 'export.points.all')
}

// triangles: the mesh's count; target: the File's triangle target (0 or more keeps
// them all); textured: the mesh has a texture (a reduced mesh loses it).
export function exportTrianglesEffect({ triangles, target = 0, textured = false }) {
  if (!(Number.isFinite(target) && target > 0 && target < triangles))
    return msg('export.mesh.keepAll', { n: triangles })
  return msg(textured ? 'export.mesh.reduceTextured' : 'export.mesh.reduce', {
    n: triangles,
    target: Math.round(target),
  })
}

// grid: the written grid ({ width, height, gsd }), or null when it is reprojected (its
// size is known only once it is); unit: the CRS's length unit.
export function exportGridEffect(grid, unit) {
  if (!grid) return msg('export.raster.gridReprojected')
  return msg('export.raster.gridSize', { w: grid.width, h: grid.height, cell: grid.gsd, unit })
}

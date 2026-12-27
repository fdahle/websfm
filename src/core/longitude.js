// Longitudes near the 180° meridian: a set of points on both sides of it (Fiji, the
// Aleutians, Chukotka) has a min and max a world apart and a median on the far side of
// the globe. These read them around their own centre instead.

/** The circular mean of longitudes in degrees, in [-180, 180); 0 for none. */
export function centralLongitude(lons) {
  let s = 0,
    c = 0
  for (const lon of lons) {
    if (!Number.isFinite(lon)) continue
    s += Math.sin((lon * Math.PI) / 180)
    c += Math.cos((lon * Math.PI) / 180)
  }
  if (!s && !c) return 0
  return wrapLongitude((Math.atan2(s, c) * 180) / Math.PI)
}

/** A longitude in [-180, 180). */
export const wrapLongitude = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180

/** `lon` moved by whole turns into [ref − 180, ref + 180): next to `ref`, past ±180 if need be. */
export const unwrapLongitude = (lon, ref) => ref + wrapLongitude(lon - ref)

/** Longitudes that can be compared: as they are, or next to their centre when they lie on both sides of ±180. */
export function joinLongitudes(lons) {
  let lo = Infinity,
    hi = -Infinity
  for (const lon of lons) {
    if (lon < lo) lo = lon
    if (lon > hi) hi = lon
  }
  if (!(hi - lo > 180)) return lons
  const centre = centralLongitude(lons)
  return lons.map((lon) => unwrapLongitude(lon, centre))
}

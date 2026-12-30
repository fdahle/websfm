// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

/**
 * Pixels are counted from the centre of the top-left pixel, which is (0, 0), as in OpenCV.
 * COLMAP calls that point (0.5, 0.5); websfm-core/colmap adds the half pixel.
 */

/** A decoded photo, as `ImageData` holds one. */
export interface Photo {
  /** RGBA, `width * height * 4` bytes. */
  data: Uint8Array | Uint8ClampedArray
  width: number
  height: number
  /** The photo's own size, when `data` is a smaller copy. Keypoints come back at this size. */
  nativeWidth?: number
  nativeHeight?: number
}

export interface DetectOptions {
  /** The most keypoints to keep. Default 10,000. */
  maxKeypoints?: number
  /** Lower finds more, weaker keypoints. Default 0.01. */
  contrastThreshold?: number
  /** Look again at half the contrast threshold when a photo gives few keypoints. Default true. */
  faintRetry?: boolean
  /** One value per pixel of `data`; 1 leaves keypoints there out. */
  mask?: Uint8Array | null
}

/** One photo's keypoints and descriptors: plain data that can be posted between workers. */
export interface Features {
  /** The photo's own size, in pixels. */
  width: number
  height: number
  count: number
  /** Six values a keypoint: x, y, x / width, y / height (both 0 to 1), scale, response. */
  keypoints: Float32Array
  /** The photo's colour at each keypoint: r, g, b. */
  colors: Uint8Array | null
  /** RootSIFT × 512, 128 bytes a keypoint, as COLMAP stores it; a learned detector's are floats. */
  descriptors: Uint8Array | Float32Array
  /** Values a descriptor has. Default 128. */
  descriptorSize?: number
  /** What found them. Default 'sift'. Only features of one detector match each other. */
  detector?: 'sift' | 'aliked' | 'disk' | 'superpoint'
  /** Degrees clockwise a learned detector saw the photo turned by. */
  turn?: 0 | 90 | 180 | 270
  /** The size detection ran at, as a share of the photo's own. */
  detectScale: number
}

export type LensModel = 'pinhole' | 'radial' | 'radial2' | 'brown' | 'rational' | 'fisheye1' | 'fisheye2' | 'fisheye'

/** Distortion terms as OpenCV defines them; `fisheye` is the Kannala–Brandt lens. */
export interface Lens {
  model: LensModel
  k1?: number
  k2?: number
  k3?: number
  k4?: number
  k5?: number
  k6?: number
  p1?: number
  p2?: number
  /**
   * The sensor's affinity (b1) and skew (b2) in pixels, as Metashape defines them, for every
   * lens but a fisheye: with (x, y) the distorted point at depth 1,
   * u = (focal + b1) · x + b2 · y + cx and v = focal · y + cy. The solver keeps them as given.
   */
  b1?: number
  b2?: number
}

/** What is known about a photo's camera. All of it is optional. */
export interface CameraInput {
  /** Photos with the same id share one lens. Without ids, photos of one size with equal camera data do. */
  id?: string | number
  /** In pixels of the photo's own size. */
  focal?: number
  cx?: number
  cy?: number
  /** A lens with distortion counts as calibrated: the solver keeps it, and the focal length with it. */
  lens?: Lens
  /** For scanned film: the camera's calibration certificate, instead of focal, cx and cy. */
  film?: FilmCamera
  /** What the solver may not change in a camera it refines: true for all of it, or a list of terms. */
  fixed?: boolean | ('focal' | 'cx' | 'cy' | 'k1' | 'k2' | 'k3' | 'k4' | 'k5' | 'k6' | 'p1' | 'p2' | 'b1' | 'b2')[]
  /**
   * EXIF tags by their usual names. The focal length is read from them when `focal` is not
   * given, the exposure, by which an orthophoto and a texture match the photos' colours, and
   * the capture time, by which the solver corrects for a rolling shutter.
   */
  exif?: {
    FocalLength?: number
    FocalLengthIn35mmFormat?: number
    FocalPlaneXResolution?: number
    FocalPlaneResolutionUnit?: number | string
    Make?: string
    Model?: string
    /** The turn that decoding applied, as browsers do; leave it out for pixels as they are stored. */
    Orientation?: number | string
    /** 'YYYY:MM:DD HH:MM:SS', an ISO time or a Date. */
    DateTimeOriginal?: string | Date
    /** What DateTimeOriginal leaves out, as a decimal: '45' is 0.45 s. */
    SubSecTimeOriginal?: string
    /** In seconds. */
    ExposureTime?: number
    ISO?: number
    FNumber?: number
    [tag: string]: unknown
  }
}

/** A fiducial mark in a scan, in pixels. */
export interface FiducialMark {
  /** The same name as the camera's mark (FilmCamera.marks). */
  name: string
  x: number
  y: number
}

/** A film camera as its calibration certificate gives it, in millimetres. */
export interface FilmCamera {
  focal: number
  /** In the marks' coordinates. Default [0, 0]. */
  principalPoint?: [number, number]
  /**
   * The fiducial marks, with y up or down. Named as findFiducials names them ('corner-tl' …
   * for where a mark is on an upright scan), scans turned or mirrored on the scanner are
   * recognised from the small differences between the marks' distances. Where all are the
   * same, name the marks of a turned scan as they are on the film. Other names work too.
   */
  marks: { name: string; x: number; y: number }[]
  /** How a scan may differ from the film. Default 'affine'. */
  transform?: 'conformal' | 'affine' | 'projective'
}

/** How a film scan lies on its film: plain data for the package's other functions. */
export interface FilmPlacement {
  transform: { model: string; forward: number[]; inverse: number[]; rmsUm: number; [more: string]: unknown }
  /** The pictures K describes: the film at `pitchMm` a pixel, the same for all scans of a camera. */
  frame: { width: number; height: number; pitchMm: number; originX: number; originY: number; [more: string]: unknown }
}

export interface MatchOptions {
  /** Lowe's ratio test. Default 0.8. */
  ratioThreshold?: number
  /** Keep only matches that are each other's best. Default true. */
  crossCheck?: boolean
  /** Verified matches a pair needs to be accepted. Default 15. */
  minMatches?: number
  /** The share of matches that must pass verification. Default 0.15. */
  minInlierRatio?: number
  /** In pixels of the size detection ran at. Default 2. */
  ransacThresholdPx?: number
  verifier?: 'ransac' | 'magsac'
  /** Match a sample first and stop when the photos seem not to overlap: for matching every pair. Default false. */
  quickReject?: boolean
  /** The photos' cameras, when a lens is known: verification then allows for its distortion. */
  cameraA?: CameraInput
  cameraB?: CameraInput
}

export interface PairResult {
  /** `weak`: enough to place a photo, too little to start a model from. */
  status: 'accepted' | 'weak' | 'rejected'
  /** Why a pair was not accepted, in English. */
  reason: string | null
  /** Verified matches as keypoint indices: a0, b0, a1, b1, … */
  matches: Uint32Array
  /** The fundamental matrix: x_bᵀ · F · x_a = 0. */
  F: number[][] | null
  inliers: number
  /** Matches before verification. */
  putatives: number
}

/** Where a photo was taken: metres in one Cartesian frame (localFrame), or coordinates of `crs`. */
export interface Position {
  x: number
  y: number
  z: number
  /** 1 σ, one number or per axis. Default 5 m. */
  accuracy?: number | [number, number, number]
  /** The photo's orientation in degrees, as photogrammetry has it: all three or none. */
  omega?: number
  phi?: number
  kappa?: number
  /** 1 σ of the angles in degrees. Default 2. */
  angleAccuracy?: number | [number, number, number]
  /** The position is that of a GNSS antenna this far from the camera, in metres along x right, y down, z ahead. */
  antenna?: [number, number, number]
}

/** A ground control point: a known place, marked in the photos that show it. */
export interface Gcp {
  name?: string
  x: number
  y: number
  z: number
  /** 1 σ, one number or per axis. */
  accuracy: number | [number, number, number]
  /** A checkpoint: only measured, never used. */
  check?: boolean
  /** Where a photo shows it, in the photo's pixels; accuracy in pixels, default 1. */
  marks: { image: string | number; x: number; y: number; accuracy?: number }[]
}

/** A conformal map projection (UTM, a national grid), given by its conversions, from proj4 for instance. */
export interface Crs {
  epsg?: number
  toLonLat(p: [number, number]): [number, number]
  /** Needed only for positions with omega, phi and kappa. */
  fromLonLat?(p: [number, number]): [number, number]
  /** Metres in one unit of x, y and z. Default 1. */
  metresPerUnit?: number
}

/** Where a model lies in the world: toWorld and fromWorld apply it. */
export interface Georeference {
  scale: number
  R: number[][]
  t: number[]
  /** With a `crs`: the metric frame the fit was made in. */
  local: Record<string, unknown> | null
  epsg: number | null
  metresPerUnit: number
  /** What placed it: three or more GCPs, else the camera positions. */
  from: 'gcps' | 'positions'
  count: number
  /** Weighted, in metres. */
  rms: number
  /** Model minus survey, x, y, z; null for a point seen in fewer than two photos. */
  gcps: { name: string; check: boolean; residual: number[] | null; pixels: number | null }[]
  positions: { id: string | number; residual: number[] }[]
}

export interface ImageInput {
  id: string | number
  /** The file name. Default: the id. */
  name?: string
  features: Features
  camera?: CameraInput
  /** A film scan's fiducial marks; findFiducials of websfm-core/film finds them. */
  fiducials?: FiducialMark[]
  position?: Position
}

export interface PairInput {
  /** The ids of the two images, in the order they were matched. */
  a: string | number
  b: string | number
  matches: Uint32Array | number[]
  F: number[][] | null
  /** Rejected pairs are left out. Default 'accepted'. */
  status?: PairResult['status']
}

export interface ReconstructInput {
  images: ImageInput[]
  pairs: PairInput[]
  /** Ground control points and checkpoints. Three GCPs or more hold the solve and place the model. */
  gcps?: Gcp[]
  /**
   * The map projection of the positions and GCPs, or the localFrame they are in. Without it,
   * they are metres in some Cartesian frame, and the refraction of the air is not corrected:
   * that needs the height above the sea.
   */
  crs?: Crs | LocalFrame | null
  /** 'aerial' when the photos look down on the ground from the air; it settles a start on flat ground. */
  scene?: 'aerial' | 'object' | null
}

export interface ReconstructOptions {
  onProgress?: (progress: { /** 0 to 1. */ fraction: number; /** The solver's step. */ phase: string }) => void
  /** The solver's log, in English. */
  onLog?: (entry: { level: 'debug' | 'info' | 'warn' | 'error'; message: string }) => void
  /**
   * WebSfM's own settings by their internal names, on top of its defaults
   * (src/core/defaults.user.js and src/core/tuning.js). They may change in any version.
   */
  settings?: Record<string, unknown>
}

export interface Camera {
  id: string | number
  name: string
  width: number
  height: number
  /** World to camera, rows first; the camera looks along +z, with y down. */
  R: number[][]
  /** x_camera = R · X + t. */
  t: number[]
  /** The camera's position: −Rᵀ · t. */
  center: number[]
  K: { fx: number; fy: number; cx: number; cy: number }
  /** The solved lens; null when it has no distortion. */
  lens: Lens | null
  /** Only for scanned film: K and the lens are those of its frame, not of the scan's pixels. */
  film?: FilmPlacement
  /** What the air bends the rays by, for a photo high enough that it shows. */
  refraction?: Refraction
  /** For a photo read row by row while the camera moved: R, t and center are then those of its middle. */
  rollingShutter?: RollingShutter
  /** From the EXIF tags given: what the products match the photos' colours by. */
  exposure?: { exposureTime: number | null; iso: number | null; fNumber: number | null }
}

/**
 * The refraction of the air between a photo and its ground: each ray shows a little farther
 * from the vertical than the straight line to its point, by about k · tan(angle from the vertical).
 */
export interface Refraction {
  /** The vertical at the camera, upwards, in the camera's axes. */
  up: number[]
  /** In radians. */
  k: number
  /** Heights above the sea, in metres. */
  cameraM: number
  groundM: number
}

/** How the camera moved while its sensor was read. */
export interface RollingShutter {
  /** From the first row to the last, in seconds; the same for all photos of a camera. */
  readout: number
  /** Of the camera, in the model's units a second, along the model's axes. */
  velocity: number[]
  /** Which way the photo was read, as it is shown: 'down' unless EXIF says it was turned. */
  direction: 'down' | 'up' | 'right' | 'left'
  /**
   * What the photo shows, in the camera's axes: the plane n · X = d through its sparse points, or
   * their median depth where they are not flat. How far a pixel moved depends on it, so the
   * photo is corrected on it. Null when the motion is too small to show.
   */
  surface: { depth: number; plane: { n: number[]; d: number } | null } | null
}

export interface Points {
  count: number
  /** x, y, z of each point. */
  positions: Float64Array
  /** r, g, b of each point. */
  colors: Uint8Array | null
  /** Each point's mean reprojection error, in pixels. */
  errors: Float32Array
  /** Point i was seen by the observations start[i] to start[i + 1] − 1. */
  observations: {
    start: Uint32Array
    /** Index into `cameras`. */
    camera: Uint32Array
    /** Index into that photo's keypoints. */
    keypoint: Uint32Array
    /** x, y in the photo as it was given, distortion included. */
    pixels: Float32Array
  }
}

export interface Model {
  cameras: Camera[]
  points: Points
}

export interface Reconstruction extends Model {
  /** The ids of the images that are not in the model. */
  unregistered: (string | number)[]
  /** Photos that form models of their own, each in its own coordinates. */
  others: Model[]
  /** Null without three GCPs or positions that are not in one line. */
  georeference: Georeference | null
}

export type WasmSource = string | URL | Request | Response | BufferSource | WebAssembly.Module

/**
 * Loads the WebAssembly ahead of the first call, or from another place. Not needed when a
 * bundler or server keeps the files where the package has them.
 */
export function initWasm(sources?: {
  'detection'?: WasmSource
  'matching'?: WasmSource
  'reconstruction'?: WasmSource
  /** For websfm-core/products, which builds meshes with it. */
  'mesh'?: WasmSource
  /** The same for meshes too large for 4 GB, where the browser has 64-bit WebAssembly. */
  'mesh-64'?: WasmSource
}): Promise<void>

/** Finds SIFT keypoints. */
export function detect(photo: Photo, options?: DetectOptions): Promise<Features>

/** Matches two photos' descriptors and verifies the matches. */
export function match(a: Features, b: Features, options?: MatchOptions): Promise<PairResult>

/** Verifies matches found some other way: `pairs` is a0, b0, a1, b1, … */
export function verify(a: Features, b: Features, pairs: ArrayLike<number>, options?: MatchOptions): Promise<PairResult>

/**
 * Solves the camera poses, the lenses and the sparse points. The model has no real scale
 * or orientation. Rejects when the photos give no model.
 */
export function reconstruct(input: ReconstructInput, options?: ReconstructOptions): Promise<Reconstruction>

export type PairMethod =
  /** Every pair (the default). */
  | { method?: 'all' }
  /** Each photo with the next `overlap` (10) in order; `closed` joins the end to the start. */
  | { method: 'sequence'; overlap?: number; closed?: boolean }
  /** Each photo with its `neighbors` (10) nearest by position, at most `maxDistance` away. */
  | { method: 'position'; neighbors?: number; maxDistance?: number }
  /** Each photo with the `neighbors` (20) that look most like it, and some that spread over the set. */
  | { method: 'similar'; neighbors?: number }

/** The pairs worth matching, for sets too large to match every pair of. */
export function selectPairs(
  images: { id: string | number; features?: Features; position?: { x: number; y: number } }[],
  options?: PairMethod,
): { a: string | number; b: string | number }[]

export interface LonLat {
  lon: number
  lat: number
  /** Above the WGS84 ellipsoid, as GPS measures it. */
  height?: number
}

export interface LocalFrame {
  origin: Required<LonLat>
  toLocal(p: LonLat): { x: number; y: number; z: number }
  toLonLat(p: { x: number; y: number; z: number }): Required<LonLat>
}

/** Metres east, north and up at `origin`, for positions given as longitude and latitude. */
export function localFrame(origin: LonLat): LocalFrame

/** Points of the model (x, y, z each) in the coordinates of its survey. */
export function toWorld(georeference: Georeference, positions: ArrayLike<number>): Float64Array
/** The other way. */
export function fromWorld(georeference: Georeference, positions: Float64Array): Float64Array

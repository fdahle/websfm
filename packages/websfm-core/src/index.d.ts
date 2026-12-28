/**
 * Pixels are counted from the centre of the top-left pixel, which is (0, 0), as in OpenCV.
 * COLMAP calls that point (0.5, 0.5); toColmap and colmapFiles add the half pixel.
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
  /** RootSIFT × 512, 128 bytes a keypoint, as COLMAP stores it. */
  descriptors: Uint8Array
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
}

/** What is known about a photo's camera. All of it is optional. */
export interface CameraInput {
  /** Photos with the same id share one lens. Without ids, photos of one size with equal camera data do. */
  id?: string | number
  /** In pixels of the photo's own size. */
  focal?: number
  cx?: number
  cy?: number
  lens?: Lens
  /** What the solver may not change: true for all of it, or a list of terms. */
  fixed?: boolean | ('focal' | 'cx' | 'cy' | 'k1' | 'k2' | 'k3' | 'k4' | 'k5' | 'k6' | 'p1' | 'p2')[]
  /** EXIF tags by their usual names; the focal length is read from them when `focal` is not given. */
  exif?: {
    FocalLength?: number
    FocalLengthIn35mmFormat?: number
    FocalPlaneXResolution?: number
    FocalPlaneResolutionUnit?: number | string
    Make?: string
    Model?: string
    Orientation?: number | string
    [tag: string]: unknown
  }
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

export interface ImageInput {
  id: string | number
  /** The file name, as COLMAP should see it. Default: the id. */
  name?: string
  features: Features
  camera?: CameraInput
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
  lens: (Lens & { b1?: number; b2?: number }) | null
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
}

export type WasmSource = string | URL | Request | Response | BufferSource | WebAssembly.Module

/**
 * Loads the WebAssembly ahead of the first call, or from another place. Not needed when a
 * bundler or server keeps the files where the package has them.
 */
export function initWasm(sources?: {
  detection?: WasmSource
  matching?: WasmSource
  reconstruction?: WasmSource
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

export interface ColmapOptions {
  /** Write PINHOLE cameras and straightened observations, for undistorted photos. Default false. */
  undistorted?: boolean
}

export interface ColmapModel {
  cameras: { cameraId: number; model: string; width: number; height: number; params: number[] }[]
  images: {
    imageId: number
    /** qw, qx, qy, qz. */
    q: number[]
    t: number[]
    cameraId: number
    name: string
    /** x, y, point3D id. */
    points2D: [number, number, number][]
  }[]
  points3D: {
    point3dId: number
    xyz: number[]
    rgb: number[]
    error: number
    /** Image id, index into its points2D. */
    track: [number, number][]
  }[]
}

/** The model as COLMAP's three tables. */
export function toColmap(model: Model, options?: ColmapOptions): ColmapModel

/** The model as the files COLMAP reads, by file name. */
export function colmapFiles(model: Model, options?: ColmapOptions & { format?: 'bin' }): Record<string, Uint8Array>
export function colmapFiles(model: Model, options: ColmapOptions & { format: 'txt' }): Record<string, string>

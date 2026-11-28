// Camera pose (exterior orientation / extrinsics) parsing.
//
// A pose file is delimited text with one row per image: the image name, the
// camera-centre position (X/Y/Z) and the orientation as omega/phi/kappa angles
// (degrees), or as a drone gimbal's yaw / pitch / roll (degrees, DJI convention: yaw
// clockwise from north, pitch from the horizon with −90 straight down, roll about the
// viewing axis), which become omega/phi/kappa as the photos' EXIF gimbal angles do
// (metadata.js droneYprToOpk). Optional per-row position and orientation accuracies
// act as bundle-adjustment priors.
//
// This module is CRS-agnostic: it returns numbers in the file's own
// coordinates. The caller transforms positions from the chosen source CRS into
// the project CRS (angles pass through unchanged).

import { sniffDelimiter, parseRows } from './gcp.js'
import { IMAGE_COLUMN } from './nameMatch.js'
import { droneYprToOpk } from './metadata.js'

export { sniffDelimiter, parseRows }

// ── Column-role guessing ──────────────────────────────────────────────────────

const PATTERNS = {
  // Image file names, plus generic name columns: in a pose file a row is an image.
  image: new RegExp(`${IMAGE_COLUMN.source}|^(label|name|id)$`, 'i'),
  x: /^(x|easting|east|e|lon|long|longitude|xs|x_s|xc)$/i,
  y: /^(y|northing|north|n|lat|latitude|ys|y_s|yc)$/i,
  z: /^(z|elev|elevation|alt|altitude|height|h|zs|z_s|zc)$/i,
  omega: /^(omega|om|rx|rot_x)$/i,
  phi: /^(phi|ph|ry|rot_y)$/i,
  kappa: /^(kappa|ka|k|rz|rot_z)$/i,
  // Not omega/phi/kappa under another name: a nadir photo at yaw 90° has kappa −90°,
  // and a gimbal pitch of −90° is phi 0.
  yaw: /^(yaw|heading|gimbal_?yaw)$/i,
  pitch: /^(pitch|gimbal_?pitch)$/i,
  roll: /^(roll|gimbal_?roll)$/i,
  accXYZ: /^(acc|accuracy|acc_xyz|sigma|sxyz|posacc)$/i,
  accuracyX:
    /^(accuracyx|accuracy_x|accx|acc_x|sigmax|sigma_x|stdx|std_x|xaccuracy|x_accuracy|posaccx|pos_acc_x|std_?dev_?(x|e|east)|sigma_?e|std_?e|e_?(std|sigma))$/i,
  accuracyY:
    /^(accuracyy|accuracy_y|accy|acc_y|sigmay|sigma_y|stdy|std_y|yaccuracy|y_accuracy|posaccy|pos_acc_y|std_?dev_?(y|n|north)|sigma_?n|std_?n|n_?(std|sigma))$/i,
  accuracyZ:
    /^(accuracyz|accuracy_z|accz|acc_z|sigmaz|sigma_z|stdz|std_z|zaccuracy|z_accuracy|posaccz|pos_acc_z|std_?dev_?(z|u|up|h|height)|sigma_?u|std_?u|u_?(std|sigma))$/i,
  accAngle: /^(accangle|acc_angle|sangle|angacc|rotacc)$/i,
  accuracyOmega:
    /^(accuracyomega|accuracy_omega|accomega|acc_omega|sigmaomega|sigma_omega|stdomega|std_omega|omegaaccuracy|omega_accuracy|rollaccuracy|roll_accuracy)$/i,
  accuracyPhi:
    /^(accuracyphi|accuracy_phi|accphi|acc_phi|sigmaphi|sigma_phi|stdphi|std_phi|phiaccuracy|phi_accuracy|pitchaccuracy|pitch_accuracy)$/i,
  accuracyKappa:
    /^(accuracykappa|accuracy_kappa|acckappa|acc_kappa|sigmakappa|sigma_kappa|stdkappa|std_kappa|kappaaccuracy|kappa_accuracy|yawaccuracy|yaw_accuracy|headingaccuracy|heading_accuracy)$/i,
}

export const POSE_ROLES = [
  'image',
  'x',
  'y',
  'z',
  'omega',
  'phi',
  'kappa',
  'yaw',
  'pitch',
  'roll',
  'accuracyX',
  'accuracyY',
  'accuracyZ',
  'accXYZ',
  'accuracyOmega',
  'accuracyPhi',
  'accuracyKappa',
  'accAngle',
]

export const POSE_ROLE_LABELS = {
  ignore: 'Ignore',
  image: 'Image name',
  x: 'Abs X',
  y: 'Abs Y',
  z: 'Abs Z',
  omega: 'Omega (°)',
  phi: 'Phi (°)',
  kappa: 'Kappa (°)',
  yaw: 'Gimbal yaw (°)',
  pitch: 'Gimbal pitch (°, −90 = down)',
  roll: 'Gimbal roll (°)',
  accuracyX: 'X accuracy (σ)',
  accuracyY: 'Y accuracy (σ)',
  accuracyZ: 'Z accuracy (σ)',
  accXYZ: 'Position accuracy (all axes)',
  accuracyOmega: 'Omega accuracy (σ)',
  accuracyPhi: 'Phi accuracy (σ)',
  accuracyKappa: 'Kappa accuracy (σ)',
  accAngle: 'Angle accuracy (all axes)',
}

// A header cell as the patterns see it: GeoScan / Agisoft camera files write
// `# file`, `WGS84_lat`, `Std Dev n (m)`. Drop a leading `#`, a unit in parentheses and a
// datum prefix, and join words with `_`, so those read as `file`, `lat`, `std_dev_n`.
export function normalizePoseHeader(cell) {
  return String(cell ?? '')
    .trim()
    .replace(/^#\s*/, '')
    .replace(/\s*[([][^)\]]*[)\]]\s*$/, '')
    .replace(/^(wgs_?84|etrs_?89|nad_?83)[_\s]+/i, '')
    .trim()
    .replace(/\s+/g, '_')
}

// The source CRS the mapped position columns name: longitude/latitude headers mean
// WGS 84 degrees, whatever the project CRS. Null when the headers do not say.
export function guessPoseCrs(headerCells, mapping) {
  const head = (role) => normalizePoseHeader(headerCells?.[mapping?.[role]])
  return /^(lon|long|longitude)$/i.test(head('x')) && /^(lat|latitude)$/i.test(head('y')) ? 'EPSG:4326' : null
}

// Returns each role mapped to a column index (or null). Header text when there is
// a header; only a headerless file falls back to position (image, x, y, z, omega,
// phi, kappa) — with a header, an unrecognised column (`x_map`) stays unassigned
// rather than becoming an angle because of where it sits.
export function guessMapping(headerCells, columnCount, hasHeader, { positional = true } = {}) {
  const mapping = Object.fromEntries(POSE_ROLES.map((r) => [r, null]))

  if (hasHeader) {
    headerCells.forEach((cell, i) => {
      for (const role of POSE_ROLES) {
        if (mapping[role] == null && PATTERNS[role].test(normalizePoseHeader(cell))) {
          mapping[role] = i
          break
        }
      }
    })
    return mapping
  }

  if (!positional) return mapping

  const used = new Set(Object.values(mapping).filter((v) => v != null))
  const order = ['image', 'x', 'y', 'z', 'omega', 'phi', 'kappa']
  order.forEach((role, i) => {
    if (mapping[role] == null && i < columnCount && !used.has(i)) {
      mapping[role] = i
      used.add(i)
    }
  })
  return mapping
}

function num(cell) {
  if (cell == null || cell === '') return null
  const v = Number(cell)
  return Number.isFinite(v) ? v : null
}

// Build pose objects (in the file's own coordinates) from data rows + a mapping.
// A row needs an image name and a valid X/Y position to be kept. Rows sharing an
// image name keep the last one (a later row overrides an earlier).
// Returns { poses, skipped }.
// Yaw / pitch / roll columns are read as a gimbal's (pitch −90 = straight down) when the
// file's median pitch is below −45°. A file whose pitch sits near 0 for a nadir block
// (an aircraft's attitude, Metashape's yaw-pitch-roll) uses another convention: its
// angles are left out (`yprLeftOut`) rather than turned into wrong priors.
export function yprConvention(dataRows, mapping) {
  if (mapping.yaw == null || mapping.pitch == null) return null
  const p = dataRows
    .map((r) => num(r[mapping.pitch]))
    .filter((v) => v != null)
    .sort((a, b) => a - b)
  if (!p.length) return null
  return p[Math.floor(p.length / 2)] < -45 ? 'gimbal' : 'other'
}

export function buildPoses(dataRows, mapping) {
  const byImage = new Map()
  let skipped = 0
  const hasOpk = mapping.omega != null || mapping.phi != null || mapping.kappa != null
  const ypr = hasOpk ? null : yprConvention(dataRows, mapping)

  for (const row of dataRows) {
    const imageName = mapping.image != null ? row[mapping.image]?.trim() : ''
    const x = mapping.x != null ? num(row[mapping.x]) : null
    const y = mapping.y != null ? num(row[mapping.y]) : null
    if (!imageName || x == null || y == null) {
      skipped++
      continue
    }

    // Omega/phi/kappa columns win; else gimbal yaw/pitch/roll turned into them.
    let omega = mapping.omega != null ? num(row[mapping.omega]) : null
    let phi = mapping.phi != null ? num(row[mapping.phi]) : null
    let kappa = mapping.kappa != null ? num(row[mapping.kappa]) : null
    if (omega == null && phi == null && kappa == null && ypr === 'gimbal') {
      const opk = droneYprToOpk(
        num(row[mapping.yaw]),
        num(row[mapping.pitch]),
        mapping.roll != null ? (num(row[mapping.roll]) ?? 0) : 0,
      )
      if (opk) ({ omega, phi, kappa } = opk)
    }
    byImage.set(imageName, {
      imageName,
      x,
      y,
      z: mapping.z != null ? num(row[mapping.z]) : null,
      omega,
      phi,
      kappa,
      accuracyX: mapping.accuracyX != null ? num(row[mapping.accuracyX]) : null,
      accuracyY: mapping.accuracyY != null ? num(row[mapping.accuracyY]) : null,
      accuracyZ: mapping.accuracyZ != null ? num(row[mapping.accuracyZ]) : null,
      accXYZ: mapping.accXYZ != null ? num(row[mapping.accXYZ]) : null,
      accuracyOmega: mapping.accuracyOmega != null ? num(row[mapping.accuracyOmega]) : null,
      accuracyPhi: mapping.accuracyPhi != null ? num(row[mapping.accuracyPhi]) : null,
      accuracyKappa: mapping.accuracyKappa != null ? num(row[mapping.accuracyKappa]) : null,
      accAngle: mapping.accAngle != null ? num(row[mapping.accAngle]) : null,
    })
  }

  return { poses: [...byImage.values()], skipped, yprLeftOut: ypr === 'other' }
}

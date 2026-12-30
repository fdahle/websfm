// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest'
import {
  FIELD_DEFS,
  bandMetadata,
  droneYprToOpk,
  formatExposure,
  normalizeExifMetadata,
  tagNumber,
} from './metadata.js'
import { render } from '../i18n/index.js'

describe('droneYprToOpk', () => {
  it('maps DJI nadir and heading into photogrammetric OPK', () => {
    const north = droneYprToOpk(0, -90, 0)
    for (const k of ['omega', 'phi', 'kappa']) expect(north[k]).toBeCloseTo(0, 10)
    // Heading east puts the top of the photo east: kappa −90, as Metashape writes it.
    const east = droneYprToOpk(90, -90, 0)
    expect(east.omega).toBeCloseTo(0, 10)
    expect(east.phi).toBeCloseTo(0, 10)
    expect(east.kappa).toBeCloseTo(-90, 10)
  })

  it('converts DJI pitch-from-horizon instead of passing -90 through', () => {
    // 10° forward of nadir, heading north: the camera looks north of nadir.
    const oblique = droneYprToOpk(0, -80, 0)
    expect(oblique.omega).toBeCloseTo(10, 10)
    expect(oblique.phi).toBeCloseTo(0, 10)
    expect(oblique.kappa).toBeCloseTo(0, 10)
  })
})

describe('normalizeExifMetadata', () => {
  // exifr reads a whole TIFF into one buffer and returns some tags as views into it;
  // holding any of them kept every imported original alive (12.7 GB on 538 frames).
  it('keeps no typed-array view into the file buffer', () => {
    const file = new Uint8Array(1_000_000)
    file[500] = 1
    const out = normalizeExifMetadata(
      {
        latitude: 52,
        longitude: 4,
        GPSAltitude: 167,
        GPSAltitudeRef: file.subarray(500, 501),
        OpcodeList3: file.subarray(600, 704),
      },
      { width: 4112, height: 3008 },
      file.byteLength,
    )
    expect(out.gpsAltRef).toBe(1)
    expect(out.raw).toBeUndefined()
    const views = Object.values(out).filter((v) => ArrayBuffer.isView(v))
    expect(views).toEqual([])
  })

  it('keeps the height above take-off a drone writes beside its GPS height', () => {
    const out = normalizeExifMetadata({ latitude: 1, longitude: 2, GPSAltitude: 84.9, RelativeAltitude: '+84.90' })
    expect(out).toMatchObject({ gpsAlt: 84.9, altAboveTakeoff: 84.9 })
    expect(normalizeExifMetadata({ GPSAltitude: 84.9 }).altAboveTakeoff).toBeNull()
  })

  it('reads namespaced DJI gimbal and per-axis RTK metadata', () => {
    const out = normalizeExifMetadata(
      {
        'latitude': 48,
        'longitude': 9,
        'GPSAltitude': 120,
        'drone-dji': {
          GimbalYawDegree: '32.5',
          GimbalPitchDegree: '-90',
          GimbalRollDegree: '0',
          RtkStdLon: '0.018',
          RtkStdLat: '0.024',
          RtkStdHgt: '0.041',
        },
      },
      { width: 4000, height: 3000 },
      1234,
    )

    expect(out).toMatchObject({
      gpsLat: 48,
      gpsLon: 9,
      gpsAlt: 120,
      gpsAccuracyX: 0.018,
      gpsAccuracyY: 0.024,
      gpsAccuracyZ: 0.041,
      cameraOrientationSource: 'xmp-gimbal',
      width: 4000,
      height: 3000,
      fileSize: 1234,
    })
    expect(out.cameraOmega).toBeCloseTo(0, 10)
    expect(out.cameraPhi).toBeCloseTo(0, 10)
    expect(out.cameraKappa).toBeCloseTo(-32.5, 10)
  })

  it('does not mistake airframe attitude for camera attitude', () => {
    const out = normalizeExifMetadata({
      'latitude': 48,
      'longitude': 9,
      'drone-dji': { FlightYawDegree: 20, FlightPitchDegree: 3, FlightRollDegree: 2 },
    })
    expect(out).toMatchObject({ cameraOmega: null, cameraPhi: null, cameraKappa: null })
  })

  it('accepts explicit photogrammetric angles without drone conversion', () => {
    const out = normalizeExifMetadata({
      custom: { CameraOmega: 1, CameraPhi: 2, CameraKappa: 3 },
    })
    expect(out).toMatchObject({
      cameraOmega: 1,
      cameraPhi: 2,
      cameraKappa: 3,
      cameraOrientationSource: 'exif-opk',
    })
  })

  // A camera without a fix writes 0, 0; read as a position, it puts the photos in the
  // Gulf of Guinea, and every search for them there comes back empty.
  it('reads a GPS position, and none from 0, 0', () => {
    expect(normalizeExifMetadata({ latitude: 48, longitude: 9 })).toMatchObject({ gpsLat: 48, gpsLon: 9 })
    expect(normalizeExifMetadata({ latitude: 0, longitude: 9 })).toMatchObject({ gpsLat: 0, gpsLon: 9 })
    expect(normalizeExifMetadata({ latitude: 0, longitude: 0, GPSAltitude: 0 })).toMatchObject({
      gpsLat: null,
      gpsLon: null,
    })
  })
})

describe('bandMetadata', () => {
  // The fields exifr returns for a MicaSense Altum-PT panel photo (Blue band), in the
  // shapes it returns them: strings, arrays and a typed-array view.
  const altumPt = {
    Make: 'MicaSense',
    Model: 'Altum-PT',
    BandName: 'Blue',
    RigCameraIndex: 0,
    CaptureId: 'haoUaIv8rJ2ZLmmjrYPD',
    CentralWavelength: 475,
    WavelengthFWHM: 32,
    RigRelatives: '-0.019785, -0.047497, 0.096842',
    RigTranslations: [-49.01269, -0.2451, 0.718963],
    RigRelativesReferenceRigCameraIndex: 1,
    BitsPerSample: 12,
    BlackLevel: new Uint16Array([240, 240, 240, 240]),
    DarkRowValue: [240, 240, 240, 240],
    ExposureTime: 0.0004495,
    ISOSpeed: 200,
    RadiometricCalibration: [0.0001485649, 1.230887e-8, -0.00003447885],
    VignettingPolynomial2DName: '0,0,0,1',
    VignettingPolynomial2D: '0.495736,0.999182',
    SpectralIrradiance: 125.66391930832309,
    HorizontalIrradiance: 134.24668924043058,
    CalibrationPicture: 2,
    Albedo: 0.488375,
    ReflectArea: '655,913,539,912,536,1027,652,1029',
    PanelSerial: 'RP06-2051037-OB',
  }
  it('reads the band, the rig offset and the radiometric model', () => {
    const b = bandMetadata(altumPt)
    expect(b).toMatchObject({
      name: 'Blue',
      index: 0,
      captureId: 'haoUaIv8rJ2ZLmmjrYPD',
      wavelength: 475,
      thermal: false,
      rigRef: 1,
      rigRelatives: [-0.019785, -0.047497, 0.096842],
      bits: 12,
      blackLevel: 240,
      gain: 2,
      vignette: { poly2D: [0.495736, 0.999182], exponents2D: [0, 0, 0, 1] },
      panel: {
        albedo: 0.488375,
        corners: [
          [655, 913],
          [539, 912],
          [536, 1027],
          [652, 1029],
        ],
        serial: 'RP06-2051037-OB',
      },
    })
    // DLS 2 without IrradianceScaleToSIUnits reports hundredths of W/m²/nm.
    expect(b.irradiance.horizontal).toBeCloseTo(1.3424668924, 10)
    expect(normalizeExifMetadata(altumPt).band.name).toBe('Blue')
  })
  it('is null for an ordinary photo and marks a thermal band', () => {
    expect(bandMetadata({ Make: 'DJI', Model: 'FC6310' })).toBeNull()
    expect(bandMetadata({ BandName: 'LWIR', CaptureId: 'x' }).thermal).toBe(true)
  })
})

describe('tagNumber', () => {
  it('reads an XMP rational, a numeric string, a number and a one-element array', () => {
    expect(tagNumber('1/120')).toBeCloseTo(1 / 120, 12)
    expect(tagNumber('153/1')).toBe(153)
    expect(tagNumber(' 2.8 ')).toBe(2.8)
    expect(tagNumber(0.004)).toBe(0.004)
    expect(tagNumber([100])).toBe(100)
  })

  it('is null for text that is no number, a zero denominator and nothing', () => {
    expect(tagNumber('f11')).toBeNull()
    expect(tagNumber('1/0')).toBeNull()
    expect(tagNumber('')).toBeNull()
    expect(tagNumber(undefined)).toBeNull()
  })
})

describe('formatExposure', () => {
  it('writes fractions of a second as 1/n and longer times in seconds', () => {
    expect(formatExposure(1 / 500)).toBe('1/500 s')
    expect(formatExposure(2)).toBe('2 s')
  })

  it('reads the XMP text a project saved before, and never shows NaN', () => {
    expect(formatExposure('1/120')).toBe('1/120 s')
    expect(formatExposure('bulb')).toBe('bulb')
    expect(formatExposure(null)).toBeNull()
  })
})

describe('normalizeExifMetadata on a film scan', () => {
  // The tags exifr returns for the TMA scan CA214733R0047.tif: the XMP of the scanning
  // back that digitised the film, not of the aerial camera.
  const scan = {
    Make: 'Better Light',
    Model: 'Model Super10K',
    ExposureTime: '1/120',
    ISO: 1000,
    DateTimeOriginal: '2010-06-14T15:31:48-05:00',
  }

  it('keeps a scanner out of the camera fields and records it as the scan', () => {
    const m = normalizeExifMetadata(scan, { width: 10200, height: 10772 })
    expect(m.make).toBeNull()
    expect(m.model).toBeNull()
    expect(m.exposureTime).toBeNull()
    expect(m.iso).toBeNull()
    expect(m.dateTime).toBeNull()
    expect(m.scan).toEqual({ device: 'Better Light Model Super10K', date: '2010-06-14T15:31:48-05:00' })
    expect(m.width).toBe(10200)
  })

  it("reads a camera's XMP exposure as a number and leaves `scan` empty", () => {
    const m = normalizeExifMetadata({ Make: 'Hasselblad', Model: 'L1D-20c', ExposureTime: '1/120', FNumber: '28/10' })
    expect(m.make).toBe('Hasselblad')
    expect(m.exposureTime).toBeCloseTo(1 / 120, 12)
    expect(m.fNumber).toBeCloseTo(2.8, 12)
    expect(m.scan).toBeNull()
  })
})

describe('opkForOrientation', () => {
  it('turns the gimbal angles with the decoded photo', async () => {
    const { opkForOrientation } = await import('./metadata.js')
    const opk = { omega: 1, phi: -2, kappa: 30 }
    expect(opkForOrientation(opk, 1).kappa).toBe(30)
    expect(opkForOrientation(opk, 6).kappa).toBe(120)
    expect(opkForOrientation(opk, 'Rotate 270 CW').kappa).toBe(-60)
    expect(opkForOrientation(opk, 3).kappa).toBe(-150)
    expect(opkForOrientation(opk, 'Mirror horizontal')).toBeNull()
  })
})

describe('FIELD_DEFS', () => {
  const field = (key, meta, lang) => render(FIELD_DEFS.find((d) => d.key === key).format(meta), lang)
  it('formats sizes and units in the language asked for, a pixel size without grouping', () => {
    const meta = {
      width: 5472,
      height: 3648,
      fileSize: 1.5 * 1024 * 1024,
      focalLength: 8.8,
      videoSource: 'a.mp4',
      videoTime: 2,
    }
    expect(field('dimensions', meta)).toBe('5472 × 3648')
    expect(field('fileSize', meta)).toBe('1.5 MB')
    expect(field('fileSize', meta, 'de')).toBe('1,5 MB')
    expect(field('focalLength', meta, 'de')).toBe('8,8 mm')
    expect(field('video', meta)).toBe('a.mp4 at 2.000 s')
    expect(field('scan', { scan: { device: 'Epson' } })).toBe('Epson')
  })
})

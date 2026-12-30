// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The shared page's 3D view: the mesh or the point cloud as the 3D Tiles the export wrote,
// loaded level by level (3d-tiles-renderer), with orbiting and a distance between two points.
import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  Scene,
  Sphere,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TilesRenderer } from '3d-tiles-renderer/three'
import { el, press, toggle } from './dom.js'

// How coarse a tile may look before finer ones load, in screen pixels: a point tile's error is
// its spacing, a mesh tile's how far it strays from the surface. The coarse mesh tiles have no
// texture, which that distance does not count, so they give way early.
const ERROR_PX = { cloud: 2, mesh: 1 }
// What the loaded tiles may take, MB: when to start dropping unseen ones, and the most. A
// phone's browser closes a page that takes much more.
const CACHE_MB = { phone: [100, 150], computer: [300, 500] }
const MARK = 0xe8590c

export function openModel(target, share, { panel, readout, say, w }) {
  let renderer
  try {
    renderer = new WebGLRenderer({ antialias: true })
  } catch {
    throw new Error(w.t('noWebgl'))
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const canvas = renderer.domElement
  canvas.tabIndex = 0
  canvas.setAttribute('aria-label', w.t('model'))
  target.append(canvas)

  const scene = new Scene()
  scene.background = new Color(0x1b1f24)
  scene.add(new AmbientLight(0xffffff, 2))
  const sun = new DirectionalLight(0xffffff, 1.5)
  sun.position.set(1, 2, 1)
  scene.add(sun)
  const camera = new PerspectiveCamera(50, 1, 0.1, 1e5)
  const controls = new OrbitControls(camera, canvas)
  controls.maxPolarAngle = Math.PI * 0.55
  controls.listenToKeyEvents(canvas) // arrows pan, with Shift they turn

  let tiles = null,
    model = null,
    radius = 1
  let active = true
  // Drawn only while something changes: a page left open costs no battery. The tiles load in
  // several steps, so a change keeps it drawing for a moment.
  let drawUntil = 0
  const redraw = () => (drawUntil = performance.now() + 1000)
  controls.addEventListener('change', redraw)

  function resize() {
    const width = target.clientWidth,
      height = target.clientHeight
    if (!width || !height) return
    renderer.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    tiles?.setResolutionFromRenderer(camera, renderer)
    redraw()
  }
  new ResizeObserver(resize).observe(target)

  function frame() {
    // Further back in a narrow window, such as a phone held upright, so the sides fit too.
    const far = radius * Math.max(1, 1.5 / camera.aspect)
    camera.position.set(0, far * 0.9, far * 1.1)
    camera.near = radius / 2000
    camera.far = radius * 20
    camera.updateProjectionMatrix()
    controls.target.set(0, 0, 0)
    controls.update()
    redraw()
  }

  function load(next) {
    if (tiles) {
      scene.remove(tiles.group)
      tiles.dispose()
    }
    clearMarks()
    model = next
    tiles = new TilesRenderer(next.url)
    tiles.errorTarget = ERROR_PX[next.kind] ?? ERROR_PX.mesh
    const [min, max] = matchMedia('(pointer: coarse)').matches ? CACHE_MB.phone : CACHE_MB.computer
    tiles.lruCache.minBytesSize = min * 2 ** 20
    tiles.lruCache.maxBytesSize = max * 2 ** 20
    tiles.setCamera(camera)
    scene.add(tiles.group)
    let placed = false
    tiles.addEventListener('load-tileset', () => {
      redraw()
      const s = new Sphere()
      if (placed || !tiles.getBoundingSphere(s)) return
      placed = true
      radius = s.radius
      upright(tiles.group, s.center)
      frame()
    })
    for (const type of ['load-model', 'needs-update', 'needs-render', 'tiles-load-end'])
      tiles.addEventListener(type, redraw)
    tiles.addEventListener('load-model', ({ scene: part }) =>
      part.traverse((o) => {
        if (!o.isPoints) return
        if (!o.geometry.attributes.color && o.geometry.attributes.position) {
          const pos = o.geometry.attributes.position
          let minY = Infinity,
            maxY = -Infinity
          for (let i = 0; i < pos.count; i++) {
            const y = pos.getY(i)
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
          const span = Math.max(1e-3, maxY - minY)
          const col = new Float32Array(pos.count * 3)
          for (let i = 0; i < pos.count; i++) {
            const t = (pos.getY(i) - minY) / span
            col[3 * i] = 0.18 + 0.72 * t
            col[3 * i + 1] = 0.45 + 0.42 * Math.sin(Math.PI * t)
            col[3 * i + 2] = 0.78 - 0.52 * t
          }
          o.geometry.setAttribute('color', new Float32BufferAttribute(col, 3))
          o.material.vertexColors = true
          o.material.needsUpdate = true
        }
        Object.assign(o.material, { size: 2 * renderer.getPixelRatio(), sizeAttenuation: false })
      }),
    )
    tiles.addEventListener('load-error', () => say(w.t('tilesFailed')))
    resize()
    for (const [url, b] of buttons) press(b, url === next.url)
  }

  // ── Distance between two points ──
  const marks = new Group()
  scene.add(marks)
  const result = el('output', { className: 'result' })
  const picked = []
  let measuring = false
  function clearMarks() {
    picked.length = 0
    for (const o of marks.children) {
      o.geometry.dispose()
      o.material.dispose()
    }
    marks.clear()
    if (result) result.textContent = measuring ? w.t('pickTwo') : ''
    redraw()
  }
  const ray = new Raycaster()
  function pick(ev) {
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, 1 - ((ev.clientY - r.top) / r.height) * 2),
      camera,
    )
    // Points within about 5 px of the click, at the distance the view turns around.
    const perPixel =
      (2 * Math.tan((camera.fov * Math.PI) / 360) * camera.position.distanceTo(controls.target)) / r.height
    ray.params.Points.threshold = 5 * perPixel
    return ray.intersectObject(tiles.group, true)[0]?.point ?? null
  }
  function mark() {
    const at = (Type, material, points) => {
      const g = new BufferGeometry()
      g.setAttribute(
        'position',
        new Float32BufferAttribute(
          points.flatMap((p) => p.toArray()),
          3,
        ),
      )
      const o = new Type(g, material)
      o.renderOrder = 1
      marks.add(o)
    }
    at(
      Points,
      new PointsMaterial({
        color: MARK,
        size: 10 * renderer.getPixelRatio(),
        sizeAttenuation: false,
        depthTest: false,
      }),
      picked,
    )
    if (picked.length === 2) at(Line, new LineBasicMaterial({ color: MARK, depthTest: false }), picked)
    redraw()
  }
  function measure(p) {
    if (picked.length === 2) clearMarks()
    picked.push(p)
    mark()
    if (picked.length < 2) return
    const [a, b] = picked
    const unit = model.metric ? null : w.t('modelUnits')
    const flat = Math.hypot(b.x - a.x, b.z - a.z)
    result.textContent =
      `${w.length(a.distanceTo(b), unit)} (${w.t('horizontal')} ${w.length(flat, unit)}, ` +
      `${w.t('height')} ${w.length(Math.abs(b.y - a.y), unit)})`
  }
  // A click, not the end of a drag.
  let down = null
  canvas.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]))
  canvas.addEventListener('pointerup', (e) => {
    if (!measuring || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return
    const p = pick(e)
    if (p) measure(p)
  })

  // ── Panel ──
  const buttons = new Map()
  const row = (...children) => panel.append(el('div', { className: 'row' }, ...children))
  if (share.models.length > 1) {
    for (const m of share.models)
      buttons.set(
        m.url,
        toggle(w.t(m.kind), () => load(m)),
      )
    row(...buttons.values())
  }
  const distance = toggle(w.t('distance'), () => {
    measuring = !measuring
    press(distance, measuring)
    canvas.style.cursor = measuring ? 'crosshair' : ''
    clearMarks()
  })
  const home = el('button', { type: 'button', textContent: w.t('reset') })
  home.addEventListener('click', frame)
  row(distance, home)
  panel.append(result)
  readout.textContent = ''

  // Keys + and − come closer and go away, as on the map.
  canvas.addEventListener('keydown', (e) => {
    const f = e.key === '+' || e.key === '=' ? 0.8 : e.key === '-' ? 1.25 : e.key === 'Escape' ? 0 : null
    if (f === null) return
    if (f) camera.position.sub(controls.target).multiplyScalar(f).add(controls.target)
    else clearMarks()
    controls.update()
    redraw()
  })

  load(share.models[0])
  renderer.setAnimationLoop(() => {
    if (!active || performance.now() > drawUntil) return
    camera.updateMatrixWorld()
    tiles.update()
    renderer.render(scene, camera)
  })
  return {
    get tiles() {
      return tiles
    },
    camera,
    load,
    pick,
    setActive(on) {
      active = on
      if (on) resize()
    },
  }
}

// Turns the tiles so that up at `centre` is +Y, and moves `centre` to the origin. At the
// Earth's coordinates 32-bit numbers on the graphics card would shake the model by half a
// metre; without a CRS the model's own z is up.
function upright(group, centre) {
  const onEarth = centre.length() > 1e6
  const up = onEarth ? centre.clone().normalize() : new Vector3(0, 0, 1)
  const north = onEarth ? new Vector3(0, 0, 1).addScaledVector(up, -up.z) : new Vector3(0, 1, 0)
  if (north.lengthSq() < 1e-9) north.set(0, 1, 0) // at a pole
  north.normalize()
  const east = new Vector3().crossVectors(north, up)
  // Rows: east → +X, up → +Y, north → −Z.
  const turn = new Matrix4().set(
    ...[...east.toArray(), 0],
    ...[...up.toArray(), 0],
    ...[...north.toArray().map((v) => -v), 0],
    ...[0, 0, 0, 1],
  )
  group.matrixAutoUpdate = false
  group.matrix.copy(turn).multiply(new Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z))
  group.updateMatrixWorld(true)
}

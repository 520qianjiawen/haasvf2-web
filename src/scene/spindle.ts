import * as T from 'three'
import {
  group,
  box,
  bolt,
  profile,
  batch,
  cylinder,
  m,
  metal,
  tube,
  decal,
  mesh,
  canvasMap,
  type XYZ,
} from './parts'
import { towerBadge, warnings } from './labels'
import { TOOLS, VF2 } from '../cnc/machine'
import type { Controller } from '../cnc/controller'

function holder(g: T.Group) {
  cylinder(g, m.steel, 31, 10, 0, -5, 0, 31, 48)
  cylinder(g, m.gunmetal, 26, 5, 0, -12.5, 0, 26, 48)
  cylinder(g, m.chrome, 31, 5, 0, -17.5, 0, 31, 48)
  cylinder(g, m.gunmetal, 27, 16, 0, -28, 0, 17, 48)
  cylinder(g, m.steel, 17, 7, 0, -39.5, 0, 17, 48)
  cylinder(g, m.gunmetal, 18, 17, 0, -51.5, 0, 18, 40)
  cylinder(g, m.steel, 18, 4, 0, -62, 0, 14, 48)
  cylinder(g, m.black, 11, 3, 0, -65, 0, 10, 32)
  for (let j = 0; j < 8; j++) {
    const k = group(g)
    k.rotation.y = (Math.PI / 4) * j
    box(k, m.rubber, 4, 12, 2, 0, -51, 17.45, 0.6)
    box(k, m.gunmetal, 3, 10, 2, 0, -51, 17.6, 0.4)
  }
  batch(g)
}

// Helical cutting edges with a cylindrical land and recessed flute on each tooth.
function cutter(parent: T.Group, index: number) {
  const g = group(parent)
  const tool = TOOLS[index - 1]
  if (!tool) return g
  const r = tool.diameter / 2
  const length = tool.length - 65
  const fluteLength = Math.min(3.7 * tool.diameter, length * 0.84)
  cylinder(g, m.chrome, r, length - fluteLength + 1, 0, -65 - (length - fluteLength) / 2, 0, r, 40)
  const body = new T.BufferGeometry()
  const pos: number[] = [],
    indices: number[] = [],
    colors: number[] = []
  const profile = [
    [0, 1],
    [0.05, 1],
    [0.25, 0.92],
    [0.41, 0.85],
    [0.61, 0.58],
    [0.8, 0.57],
    [0.91, 0.66],
    [0.998, 0.98],
  ]
  const sides = profile.length * tool.flutes
  const divisions = 50
  for (let j = 0; j <= divisions; j++) {
    const h = (j / divisions) * fluteLength
    const y = h - tool.length
    const tip =
      tool.kind === 'Drill'
        ? Math.min(1, h / (r * 0.6))
        : tool.kind === 'Ball Mill' && h < r
          ? Math.sqrt(1 - ((r - h) / r) ** 2)
          : 1
    for (let k = 0; k < sides; k++) {
      const [phase, f] = profile[k % profile.length]
      const a = ((Math.floor(k / profile.length) + phase) * Math.PI * 2) / tool.flutes + (h * 0.66) / r
      const radius = r * tip * (1 - (1 - f) * Math.min(1, (fluteLength - h) / r))
      pos.push(radius * Math.cos(a), y, radius * Math.sin(a))
      colors.push(f * f, f * f, f * f)
      if (j > 0) {
        const i = j * sides + k,
          next = j * sides + ((k + 1) % sides)
        indices.push(i - sides, i, next, i - sides, next, next - sides)
      }
    }
  }
  body.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  body.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  body.setIndex(indices)
  body.computeVertexNormals()
  const mat = metal(tool.kind === 'Drill' ? 0xe5b45a : 0xdde2e5, 0.78, 0.22)
  mat.vertexColors = true
  mesh(g, mat, body)
  if (tool.kind === 'End Mill') cylinder(g, m.gunmetal, r * 0.89, 0.4, 0, -tool.length + 0.2)
  return g
}
function head(parent: T.Group) {
  const g = group(parent)
  // Bent sheet metal with angled front corners.
  const cover = (h: number, y: number, w: number, depth: number, mat: T.Material) => {
    const a = w / 2,
      b = depth / 2
    const body = profile(
      g,
      mat,
      [
        [-a, -b],
        [a, -b],
        [a, b - 50],
        [a - 53, b],
        [-a + 53, b],
        [-a, b - 50],
      ],
      h,
      0,
      y,
      -69,
      3,
    )
    body.geometry.translate(0, 0, -h / 2)
    body.position.z += h / 2
    body.rotateX(Math.PI / 2)
  }
  box(g, m.cast, 288, 632, 390, 0, 388, -271, 19)
  cover(294, 244, 337, 498, m.dark)
  cover(783, 788, 340, 500, m.base)
  cover(6, 1185, 339, 500, m.dark)
  box(g, m.dark, 293, 47, 434, 0, 72, -67, 9)
  box(g, m.rubber, 324, 8, 480, 0, 392, -69)
  for (const s of [-1, 1]) {
    box(g, m.gunmetal, 34, 641, 140, 149 * s, 599, -347, 5)
    box(g, m.satin, 14, 573, 108, 170 * s, 503, -328, 3)
    for (let i = 0; i < 6; i++) bolt(g, 162 * s, 143 + 44 * i, 119, 4)
    for (const y of [130, 360, 432, 1145]) bolt(g, 101 * s, y, 185, 4)
  }
  decal(g, towerBadge(), 215, 211, 0, 1051, 186)
  decal(g, warnings(), 161, 140, -14, 190, 186)
  cylinder(g, m.satin, 12, 11, 94, 151, 190).rotation.x = Math.PI / 2
  cylinder(g, m.black, 9, 13, 94, 151, 194).rotation.x = Math.PI / 2
  box(g, m.gunmetal, 64, 117, 166, 191, 205, 20, 4)
  box(g, m.black, 40, 82, 11, 193, 207, 104, 3)
  for (const s of [-1, 1]) bolt(g, 192, 204 + s * 45, 109)
  cylinder(g, m.satin, 110, 13, 0, 48, 0, 110, 64)
  cylinder(g, m.gunmetal, 85, 14, 0, 35, 0, 81, 64)
  cylinder(g, m.steel, 81, 21, 0, 18, 0, 66, 64)
  cylinder(g, m.chrome, 66, 7, 0, 5, 0, 66, 64)
  cylinder(g, m.rubber, 52, 2, 0, 1)
  for (let i = 0; i < 12; i++) {
    const a = (Math.PI * i) / 6
    cylinder(g, m.gunmetal, 5, 13, Math.cos(a) * 98, 41, Math.sin(a) * 98, 5, 6)
    const plate = group(g)
    plate.rotation.y = a
    box(plate, m.rubber, 2, 4, 3, 0, 5, 66)
  }
  // Loc-Line style segmented coolant hoses.
  for (const sign of [-1, 1]) {
    const path = new T.CatmullRomCurve3([
      new T.Vector3(121 * sign, 54, 82),
      new T.Vector3(119 * sign, 17, 91),
      new T.Vector3(101 * sign, -14, 91),
      new T.Vector3(73 * sign, -37, 68),
    ])
    cylinder(g, m.brass, 13, 22, 121 * sign, 38, 82, 13, 6)
    for (let j = 0; j < 10; j++) {
      const t = (j + 2) / 12
      const o = cylinder(g, m.blue, 12, 12, 0, 0, 0, 8, 14)
      o.position.copy(path.getPointAt(t))
      o.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), path.getTangentAt(t))
    }
    const nozzle = cylinder(g, m.orange, 11, 29, 64 * sign, -43, 60, 5, 16)
    nozzle.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(sign, 0.7, 1).normalize())
    tube(g, m.rubber, 10, [
      [sign * 105, 127, -295],
      [sign * 201, 180, -340],
      [sign * 186, 225, -418],
    ])
  }
  batch(g)
}

function energyChain(parent: T.Group) {
  const g = group(parent)
  const p: XYZ[] = [
    [0, 0, 0],
    [0, 0, -103],
    [0, 127, -283],
    [0, 146, -452],
    [0, 23, -610],
    [0, -140, -637],
    [0, -373, -637],
  ]
  const chain = new T.CatmullRomCurve3(p.map((p) => new T.Vector3(...p)))
  const geo = new T.BoxGeometry(184, 53, 39)
  for (let i = 0; i < 31; i++) {
    const t = i / 30
    const link = mesh(g, i % 2 ? m.rubber : m.carbon, geo)
    link.position.copy(chain.getPointAt(t))
    link.quaternion.setFromUnitVectors(new T.Vector3(0, 0, -1), chain.getTangentAt(t))
  }
  return g
}

const smooth = (a: number, b: number, f: number) => T.MathUtils.smoothstep(f, a, b)
function carousel(parent: T.Group) {
  const mount = group(parent)
  const outline: [number, number][] = [
    [-405, 0],
    [405, 0],
    [405, 273],
    [317, 388],
    [-310, 388],
    [-405, 277],
  ]
  profile(mount, m.dark, outline, 616, -655, 1725, -99, 4)
  box(mount, m.carbon, 742, 60, 655, -650, 1701, -91, 5)
  box(mount, m.red, 759, 26, 54, -653, 1680, 235, 5)
  for (const z of [-256, 248]) {
    box(mount, m.gunmetal, 688, 58, 65, -679, 1540, z, 6)
    box(mount, m.chrome, 600, 11, 54, -645, 1512, z, 3)
  }
  box(mount, m.dark, 165, 134, 704, -1000, 1593, 0, 6)
  for (let i = 0; i < 12; i++) box(mount, m.carbon, 432, 5, 9, -651, 1846 + i * 16, 212, 1)
  batch(mount)
  const rail = group(parent, 0, VF2.tableHeight + VF2.maxNose, 0)
  const wheel = group(rail)
  const disk = group(wheel)
  cylinder(disk, m.ivory, 326, 103, 0, -1, 0, 324, 96)
  cylinder(disk, m.satin, 323, 7, 0, -55, 0, 323, 96)
  cylinder(disk, m.gunmetal, 313, 10, 0, -63, 0, 313, 96)
  cylinder(disk, m.base, 259, 42, 0, -76, 0, 258, 80)
  cylinder(disk, m.black, 69, 34, 0, -104)
  const labels = canvasMap(2048, 64, (c) => {
    c.fillStyle = '#282b30'
    c.font = 'bold 48px sans-serif'
    c.textAlign = 'center'
    for (let i = 0; i < 20; i++) c.fillText(String(i + 1), ((i + 0.5) * 2048) / 20, 50)
  })
  const label = mesh(
    disk,
    new T.MeshStandardMaterial({ map: labels, transparent: true, depthWrite: false }),
    new T.CylinderGeometry(327, 327, 55, 120, 1, true),
  )
  label.rotation.y = Math.PI / 2 - Math.PI / 20
  const pockets: T.Group[] = []
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI) / 10
    const x = 288 * Math.cos(a),
      z = -288 * Math.sin(a)
    cylinder(disk, m.black, 33, 6, x, -69, z, 33, 16)
    const tool = group(wheel, x, -69, z)
    cylinder(tool, m.steel, 28, 17, 0, -9, 0, 28, 16)
    cylinder(tool, m.gunmetal, 22, 26, 0, -30, 0, 15, 16)
    cylinder(tool, m.chrome, TOOLS[i].diameter / 2, 34, 0, -60, 0, TOOLS[i].diameter / 2, 12)
    batch(tool)
    pockets.push(tool)
  }
  batch(disk)
  return (s: Controller) => {
    const f = s.toolChange
    rail.position.x = -743 + (smooth(0, 0.24, f) - smooth(0.76, 1, f)) * 455
    const current = s.modal.tool - 1
    const target = (s.segment?.tool ?? s.modal.tool) - 1
    const delta = T.MathUtils.euclideanModulo(target - current + 10, 20) - 10
    wheel.rotation.y = (-(current + delta * smooth(0.34, 0.66, f)) * Math.PI) / 10
    for (let i = 0; i < pockets.length; i++)
      pockets[i].visible = i !== (f < 0.33 ? current : f < 0.67 ? -1 : target)
    return smooth(0.24, 0.34, f) - smooth(0.66, 0.76, f)
  }
}

function coolant(parent: T.Group) {
  const g = group(parent)
  const pos = new T.BufferAttribute(new Float32Array(480 * 3), 3)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', pos)
  const dot = canvasMap(32, 32, (c) => {
    const grad = c.createRadialGradient(16, 16, 1, 16, 16, 15)
    grad.addColorStop(0, '#fff')
    grad.addColorStop(1, '#fff0')
    c.fillStyle = grad
    c.fillRect(0, 0, 32, 32)
  })
  const mat = new T.PointsMaterial({
    color: 0xd1f2ff,
    size: 6,
    opacity: 0.85,
    transparent: true,
    depthWrite: false,
    map: dot,
  })
  const stream = new T.Points(geo, mat)
  stream.frustumCulled = false
  g.add(stream)
  const water = new T.MeshStandardMaterial({
    color: 0xa9dcfa,
    metalness: 0.34,
    roughness: 0.1,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  })
  const jets = [-1, 1].map((sign) => {
    const nozzle = group(g, sign * 56, -48, 51)
    tube(
      nozzle,
      water,
      3.1,
      [
        [0, 0, 0],
        [-22 * sign, -16, -20],
        [-47 * sign, -42, -43],
        [-56 * sign, -57, -51],
      ],
      14,
    )
    return nozzle
  })
  const seeds = Array.from({ length: pos.count }, (_, i) => Math.abs(Math.sin(i * 13.257) * 635.2) % 1)
  let clock = 0
  return (s: Controller, dt: number) => {
    g.visible = s.modal.coolant
    if (!g.visible) return
    clock += dt
    const length = TOOLS[s.modal.tool - 1]?.length ?? 100
    const height = Math.min(length - 48, length - 48 + s.physical.z)
    for (const jet of jets) jet.scale.y = height / 57
    for (let i = 0; i < pos.count; i++) {
      const sign = i % 2 ? 1 : -1
      const seed = seeds[i]
      const f = (i * 0.618 + clock * (3 + seed)) % 1
      const a = i * 31.49
      let x, y, z
      if (f < 0.65) {
        const v = f / 0.65
        const spread = (1.5 + v * 5) * seed
        x = 56 * sign * (1 - v) + Math.sin(a) * spread
        z = 51 * (1 - v) + Math.cos(a) * spread
        y = -48 - height * (0.67 * v + 0.33 * v * v)
      } else {
        const v = (f - 0.65) / 0.35
        const radius = 5 + v * (22 + seed * 32)
        x = radius * Math.sin(a)
        z = radius * Math.cos(a)
        const air = s.physical.z > 15
        y = -48 - height + (air ? -v * 110 : v * (1 - v) * (7 + seed * 34) - v * v * 8)
      }
      pos.setXYZ(i, x, y, z)
    }
    pos.needsUpdate = true
  }
}

export function spindle(parent: T.Group) {
  const moving = group(parent)
  head(moving)
  const shaft = group(moving)
  const toolHolder = group(shaft)
  holder(toolHolder)
  const bits = TOOLS.map((_, i) => cutter(shaft, i + 1))
  const chain = energyChain(moving)
  chain.position.set(0, 1118, -311)
  const updateCarousel = carousel(parent)
  const updateWater = coolant(moving)
  return {
    moving,
    update(s: Controller, dt: number) {
      const lift = updateCarousel(s)
      moving.position.y = VF2.tableHeight + VF2.maxNose + s.machine.z + lift * 105
      shaft.rotation.y -= s.modal.spindle * dt * Math.min(38, (s.rpm * Math.PI) / 30)
      const active = s.toolChange >= 0.67 ? s.segment!.tool : s.modal.tool
      shaft.visible = !!active && (s.toolChange < 0.33 || s.toolChange > 0.67)
      bits.forEach((b, i) => (b.visible = active === i + 1))
      updateWater(s, dt)
    },
  }
}

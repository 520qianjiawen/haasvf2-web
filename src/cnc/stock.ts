import {
  AXES,
  DEFAULT_BLANK,
  MATERIALS,
  TOOLS,
  VISE,
  clamp,
  point,
  stockOrigin,
  tip,
  type Blank,
  type Point,
} from './machine'
import { tr } from '../i18n'

// These are limits of this virtual vise and height field, in millimetres.
export const DIMENSIONS = [
  { key: 'width', axis: 'X', label: '幅', min: 40, max: 240 },
  { key: 'depth', axis: 'Y', label: '奥行', min: 30, max: 140 },
  { key: 'height', axis: 'Z', label: '厚さ', min: 20, max: 80 },
] as const
export const dimensionLabel = (key: (typeof DIMENSIONS)[number]['key']) =>
  key === 'width' ? tr('幅', '宽度') : key === 'depth' ? tr('奥行', '深度') : tr('厚さ', '厚度')
export function blankError(blank: Blank) {
  for (const { key, axis, min, max } of DIMENSIONS) {
    const n = blank[key]
    if (!Number.isFinite(n) || n < min || n > max || !Number.isInteger(n * 10))
      return tr(
        axis + ' は ' + min + '〜' + max + ' mm の範囲で、小数第1位まで入力してください。',
        axis + ' 需在 ' + min + '–' + max + ' mm 范围内，且最多保留 1 位小数。',
      )
  }
  if (!Object.hasOwn(MATERIALS, blank.material)) return tr('材質を選んでください。', '请选择材质。')
  return ''
}

// Check the current part, the proposed blank and the space swept by the
// jaws. No register values enter this test, even with G49 in effect.
export function setupCollision(machine: Point, tool: number, current: Blank, next: Blank = current) {
  const r = (TOOLS[tool - 1]?.diameter ?? 64) / 2
  const { x, y, z } = tip(machine, tool, stockOrigin(current))
  const overlaps = (b: Blank) =>
    z <= b.height - current.height + EPS &&
    Math.hypot(Math.max(0, Math.abs(x) - b.width / 2), Math.max(0, Math.abs(y) - b.depth / 2)) <= r
  if (overlaps(current)) return tr('工具が現在のワークに重なっています。', '刀具与当前工件干涉。')
  if (overlaps(next)) return tr('工具が新しいワークに重なります。', '刀具会与新工件干涉。')
  const near = Math.min(current.depth, next.depth) / 2
  const far = Math.max(current.depth, next.depth) / 2 + VISE.jawDepth + VISE.gap
  if (
    z <= VISE.grip - current.height + EPS &&
    Math.abs(x) <= VISE.jawWidth / 2 + r &&
    Math.abs(y) >= near - r &&
    Math.abs(y) <= far + r
  )
    return tr('工具がバイスの移動範囲にあります。', '刀具位于台虎钳移动范围内。')
  return ''
}

// At most 0.25 mm between samples. Both edges and the center are always sampled.
export const PITCH = 0.25
const DRILL_SLOPE = Math.tan((31 * Math.PI) / 180)
const EPS = 1e-8

// The vise and table are conservative boxes in the virtual setup, not CAD collision bodies.
function fixtureLimit(a: Point, b: Point, r: number, stock: Stock) {
  const jaw = stock.halfY,
    z = VISE.grip - stock.blank.height
  function box(x: number, y0: number, y1: number, z: number) {
    const lo = point(-x - r, y0 - r, -Infinity),
      hi = point(x + r, y1 + r, z)
    let enter = 0,
      leave = 1
    for (const k of AXES) {
      const d = b[k] - a[k]
      if (Math.abs(d) < EPS) {
        if (a[k] <= lo[k] || a[k] >= hi[k]) return 1
        continue
      }
      const t0 = (lo[k] - a[k]) / d,
        t1 = (hi[k] - a[k]) / d
      enter = Math.max(enter, Math.min(t0, t1))
      leave = Math.min(leave, Math.max(t0, t1))
      if (enter >= leave) return 1
    }
    return enter
  }
  return Math.min(
    box(457, -184, 184, -stock.top),
    box(100, -164, 164, -stock.blank.height),
    box(VISE.jawWidth / 2, -jaw - VISE.jawDepth, -jaw, z),
    box(VISE.jawWidth / 2, jaw, jaw + VISE.jawDepth, z),
  )
}

export class Stock {
  readonly blank: Blank
  readonly origin: Point
  readonly top: number
  readonly halfX: number
  readonly halfY: number
  readonly cols: number
  readonly rows: number
  readonly pitchX: number
  readonly pitchY: number
  readonly heights: Float32Array
  removed = 0
  revision = 0
  cutting = false
  dirty: { left: number; right: number; bottom: number; top: number }

  constructor(
    blank: Blank = DEFAULT_BLANK,
    readonly generation = 0,
  ) {
    const error = blankError(blank)
    if (error) throw new RangeError(error)
    this.blank = { ...blank }
    this.origin = stockOrigin(blank)
    this.top = VISE.bed + blank.height
    this.halfX = blank.width / 2
    this.halfY = blank.depth / 2
    this.cols = 2 * Math.ceil(this.halfX / PITCH) + 1
    this.rows = 2 * Math.ceil(this.halfY / PITCH) + 1
    this.pitchX = blank.width / (this.cols - 1)
    this.pitchY = blank.depth / (this.rows - 1)
    this.heights = new Float32Array(this.cols * this.rows)
    this.dirty = { left: 0, right: this.cols - 1, bottom: 0, top: this.rows - 1 }
  }

  consumeDirty() {
    const region = this.dirty
    this.dirty = { left: this.cols - 1, right: 0, bottom: this.rows - 1, top: 0 }
    return region
  }
  // Snap to a real height sample, not the shading or a triangle joining
  // neighboring heights at a steep edge. Origin is the original top center.
  sample(x: number, y: number) {
    const { halfX, halfY, cols, pitchX, pitchY } = this
    if (!Number.isFinite(x + y) || Math.abs(x) > halfX + EPS || Math.abs(y) > halfY + EPS) return
    const col = Math.round((x + halfX) / pitchX),
      row = Math.round((y + halfY) / pitchY)
    return point(col * pitchX - halfX, row * pitchY - halfY, this.heights[row * cols + col])
  }

  // Intersect the entire swept tool with each sample, independently of render
  // cadence. The disk interval supplies the two endpoints and we minimize the
  // linear Z ramp plus the tool's radial profile over the interval.
  sweep(from: Point, to: Point, tool: number, cuttingAllowed: boolean) {
    this.cutting = false
    if (Math.min(from.z, to.z) >= 0) return
    const cutter = TOOLS[tool - 1]
    const r = cutter ? cutter.diameter * 0.5 : 32
    const dx = to.x - from.x,
      dy = to.y - from.y,
      dz = to.z - from.z
    const len2 = dx * dx + dy * dy,
      len = Math.sqrt(len2)
    if (len2 < EPS && dz > 0) return
    const slope = len > 0 ? dz / len : 0
    const { halfX, halfY, cols, rows, pitchX, pitchY } = this
    const fixture = fixtureLimit(from, to, r, this)
    const endX = from.x + dx * fixture,
      endY = from.y + dy * fixture
    const left = Math.max(0, Math.ceil((Math.min(from.x, endX) + halfX - r - EPS) / pitchX))
    const right = Math.min(cols - 1, Math.floor((Math.max(from.x, endX) + halfX + r + EPS) / pitchX))
    const bottom = Math.max(0, Math.ceil((Math.min(from.y, endY) + halfY - r - EPS) / pitchY))
    const top = Math.min(rows - 1, Math.floor((Math.max(from.y, endY) + halfY + r + EPS) / pitchY))
    let contact = 1
    for (let row = bottom; row <= top; row++) {
      const y = row * pitchY - halfY - from.y
      for (let col = left; col <= right; col++) {
        const x = col * pitchX - halfX - from.x
        const projected = len2 > EPS ? (x * dx + y * dy) / len2 : 0
        const normal2 = Math.max(0, (x - dx * projected) ** 2 + (y - dy * projected) ** 2)
        if (normal2 > r * r + EPS) continue
        const halfChord = Math.sqrt(Math.max(0, r * r - normal2))
        const half = len2 > EPS ? halfChord / len : 1
        const low = Math.max(0, projected - half),
          high = Math.min(fixture, projected + half)
        if (low > high + EPS) continue
        let t = dz > 0 ? low : high
        if (len2 > EPS) {
          if (cutter?.kind === 'Ball Mill') {
            t = clamp(projected - (slope * halfChord) / (len * Math.hypot(1, slope)), low, high)
          } else if (cutter?.kind === 'Drill' && Math.abs(slope) < DRILL_SLOPE) {
            const shift = -slope * Math.sqrt(normal2 / (DRILL_SLOPE ** 2 - slope ** 2))
            t = clamp(projected + shift / len, low, high)
          }
        }
        const d2 = normal2 + len2 * (t - projected) ** 2
        let depth = from.z + dz * t
        if (cutter?.kind === 'Drill') depth += Math.sqrt(d2) * DRILL_SLOPE
        if (cutter?.kind === 'Ball Mill') depth += r - Math.sqrt(Math.max(0, r * r - d2))
        // A wide part may overhang the vise. No material exists below its base.
        depth = Math.fround(Math.max(-this.blank.height, depth))
        const i = row * cols + col
        const previous = this.heights[i]
        if (previous - depth < 1e-6) continue
        if (!cuttingAllowed || !cutter) {
          if (previous - depth > 0.001) {
            // Stop at or before contact, including a downward rapid at fixed XY.
            contact = Math.min(contact, Math.max(low, dz < 0 ? (previous - from.z) / dz : 0))
          }
          continue
        }
        this.heights[i] = depth
        const area =
          pitchX *
          pitchY *
          (col === 0 || col === cols - 1 ? 0.5 : 1) *
          (row === 0 || row === rows - 1 ? 0.5 : 1)
        this.removed += (previous - this.heights[i]) * area
        this.cutting = true
      }
    }
    if (this.cutting) {
      this.dirty.left = Math.min(this.dirty.left, left)
      this.dirty.right = Math.max(this.dirty.right, right)
      this.dirty.bottom = Math.min(this.dirty.bottom, bottom)
      this.dirty.top = Math.max(this.dirty.top, top)
      this.revision++
    }
    if (contact < fixture)
      return { at: Math.max(0, contact - EPS), reason: tr('切削できない状態でワークに接触', '非切削状态下接触工件') }
    if (fixture < 1)
      return { at: Math.max(0, fixture - EPS), reason: tr('バイスまたはテーブルとの干渉', '与台虎钳或工作台干涉') }
  }
}

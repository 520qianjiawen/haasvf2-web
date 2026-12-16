import { AXES, STOCK, TOOLS, clamp, point, type Point } from './machine'

// A fixed XY height field in stock coordinates. The renderer uses these heights too.
export const PITCH = 0.25
export const COLS = STOCK.width / PITCH + 1
export const ROWS = STOCK.depth / PITCH + 1
export const HALF_X = STOCK.width / 2
export const HALF_Y = STOCK.depth / 2
const DRILL_SLOPE = Math.tan((31 * Math.PI) / 180)
const EPS = 1e-8

// The vise and table are conservative boxes in the virtual setup, not CAD collision bodies.
function fixtureLimit(a: Point, b: Point, r: number) {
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
    box(457, -184, 184, -STOCK.top),
    box(100, -164, 164, -STOCK.height),
    box(94, -HALF_Y - 24, -HALF_Y, -14),
    box(94, HALF_Y, HALF_Y + 24, -14),
  )
}

export class Stock {
  heights = new Float32Array(COLS * ROWS)
  removed = 0
  revision = 0
  generation = 0
  cutting = false
  dirty = { left: 0, right: COLS - 1, bottom: 0, top: ROWS - 1 }

  reset() {
    this.heights.fill(0)
    this.removed = 0
    this.cutting = false
    this.dirty = { left: 0, right: COLS - 1, bottom: 0, top: ROWS - 1 }
    this.revision++
    this.generation++
  }

  consumeDirty() {
    const region = this.dirty
    this.dirty = { left: COLS - 1, right: 0, bottom: ROWS - 1, top: 0 }
    return region
  }
  // Snap to a real height sample, not the shading or a triangle joining
  // neighboring heights at a steep edge. Origin is the original top center.
  sample(x: number, y: number) {
    if (!Number.isFinite(x + y) || Math.abs(x) > HALF_X + EPS || Math.abs(y) > HALF_Y + EPS) return
    const col = Math.round((x + HALF_X) / PITCH),
      row = Math.round((y + HALF_Y) / PITCH)
    return point(col * PITCH - HALF_X, row * PITCH - HALF_Y, this.heights[row * COLS + col])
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
    const fixture = fixtureLimit(from, to, r)
    const endX = from.x + dx * fixture,
      endY = from.y + dy * fixture
    const left = Math.max(0, Math.ceil((Math.min(from.x, endX) + HALF_X - r - EPS) / PITCH))
    const right = Math.min(COLS - 1, Math.floor((Math.max(from.x, endX) + HALF_X + r + EPS) / PITCH))
    const bottom = Math.max(0, Math.ceil((Math.min(from.y, endY) + HALF_Y - r - EPS) / PITCH))
    const top = Math.min(ROWS - 1, Math.floor((Math.max(from.y, endY) + HALF_Y + r + EPS) / PITCH))
    let contact = 1
    for (let row = bottom; row <= top; row++) {
      const y = row * PITCH - HALF_Y - from.y
      for (let col = left; col <= right; col++) {
        const x = col * PITCH - HALF_X - from.x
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
        const i = row * COLS + col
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
        this.removed += (previous - this.heights[i]) * PITCH * PITCH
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
    if (contact < fixture) return { at: Math.max(0, contact - EPS), reason: '切削できない状態でワークに接触' }
    if (fixture < 1) return { at: Math.max(0, fixture - EPS), reason: 'バイスまたはテーブルとの干渉' }
  }
}

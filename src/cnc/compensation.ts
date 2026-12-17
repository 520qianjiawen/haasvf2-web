import { distance, outOfRange, point, subtract, type Point } from './machine'
import type { Block } from './planner'
import { tr } from '../i18n'

export type ArcGeometry = { center: Point; radius: number; sweep: number }
type Fail = (block: Block, message: string) => never
type Curve = {
  block: Block
  first: Point
  last: Point
  arc?: ArcGeometry
  start: number
  end: number
  corner?: ArcGeometry
}

const EPS = 1e-7
const TAU = Math.PI * 2
const xy = (a: Point) => Math.hypot(a.x, a.y)
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y
const step = (p: Point, d: Point, k: number) => point(p.x + d.x * k, p.y + d.y * k, p.z)
const left = (d: Point) => point(-d.y, d.x)
const unit = (d: Point) => point(d.x / xy(d), d.y / xy(d))

// Construct parallel lines and concentric circles from the *programmed* path.
// Keep the circular geometry until after trimming; offsetting the chord mesh
// instead would create a corner at every interpolation step.
function offsetCurve(block: Block, radius: number, fail: Fail): Curve {
  const first = block.segments[0].from,
    last = block.segments.at(-1)!.to
  const arc = block.arc
  if (arc) {
    const r = arc.radius - Math.sign(arc.sweep) * radius
    if (r <= EPS) fail(block, tr('内側の円弧半径が工具径補正量以下です', '内侧圆弧半径小于或等于刀具半径补偿量'))
    const shift = (p: Point) => step(arc.center, unit(subtract(p, arc.center)), r)
    return { block, first: shift(first), last: shift(last), arc: { ...arc, radius: r }, start: 0, end: 1 }
  }
  const normal = left(unit(subtract(last, first)))
  return { block, first: step(first, normal, radius), last: step(last, normal, radius), start: 0, end: 1 }
}

function tangent(c: Curve, atEnd: boolean) {
  if (!c.arc) return unit(subtract(c.last, c.first))
  const p = atEnd ? c.last : c.first
  const radial = unit(subtract(p, c.arc.center))
  return c.arc.sweep > 0 ? left(radial) : point(radial.y, -radial.x)
}

function at(c: Curve, t: number) {
  if (!c.arc) return step(c.first, subtract(c.last, c.first), t)
  const { center, radius, sweep } = c.arc
  const angle = Math.atan2(c.first.y - center.y, c.first.x - center.x) + t * sweep
  return step(center, point(Math.cos(angle), Math.sin(angle)), radius)
}

function parameter(c: Curve, p: Point, end: boolean) {
  if (!c.arc) {
    const d = subtract(c.last, c.first)
    return dot(subtract(p, c.first), d) / dot(d, d)
  }
  const { center, sweep } = c.arc
  const u = subtract(c.first, center),
    v = subtract(p, center)
  let angle = Math.atan2(cross(u, v), dot(u, v)) * Math.sign(sweep)
  if (Math.abs(angle) < EPS) angle = end && Math.abs(sweep) >= TAU - EPS ? TAU : 0
  if (angle < 0) angle += TAU
  return angle / Math.abs(sweep)
}

function intersections(a: Curve, b: Curve): Point[] {
  if (a.arc && b.arc) {
    const delta = subtract(b.arc.center, a.arc.center),
      d = xy(delta)
    if (d < EPS) return []
    const along = (d * d + a.arc.radius ** 2 - b.arc.radius ** 2) / (2 * d)
    const h2 = a.arc.radius ** 2 - along ** 2
    if (h2 < -EPS) return []
    const dir = unit(delta),
      mid = step(a.arc.center, dir, along)
    return [-1, 1].map((sign) => step(mid, left(dir), sign * Math.sqrt(Math.max(0, h2))))
  }
  if (a.arc || b.arc) {
    const arc = (a.arc ?? b.arc)!,
      line = a.arc ? b : a
    const dir = tangent(line, false),
      offset = subtract(arc.center, line.first)
    const h2 = arc.radius ** 2 - cross(dir, offset) ** 2
    if (h2 < -EPS) return []
    return [-1, 1].map((sign) => step(line.first, dir, dot(dir, offset) + sign * Math.sqrt(Math.max(0, h2))))
  }
  const d = tangent(a, true),
    e = tangent(b, false)
  return [step(a.first, d, cross(subtract(b.first, a.first), e) / cross(d, e))]
}

function join(a: Curve, b: Curve, radius: number, fail: Fail) {
  const u = tangent(a, true),
    v = tangent(b, false)
  const angle = Math.atan2(cross(u, v), dot(u, v))
  if (Math.abs(angle) < EPS) return
  if (Math.abs(angle) > Math.PI - EPS)
    return fail(b.block, tr('工具径補正中に折り返すことはできません', '刀具半径补偿期间不能反向折返'))
  if (angle * radius < 0) {
    // An outer corner is a constant-distance roll around the nominal vertex.
    a.corner = { center: a.block.segments.at(-1)!.to, radius: Math.abs(radius), sweep: angle }
    return
  }
  // At an inside corner, use the closest intersection that lies on both
  // finite paths, never on an extension or a previous portion of the contour.
  let best = Infinity
  for (const p of intersections(a, b)) {
    const s = parameter(a, p, true),
      t = parameter(b, p, false)
    if (s <= a.start + EPS || s > 1 + EPS || t < -EPS || t >= 1 - EPS) continue
    const score = distance(a.last, p) + distance(b.first, p)
    if (score < best) {
      a.end = Math.min(1, s)
      b.start = Math.max(0, t)
      best = score
    }
  }
  if (!Number.isFinite(best))
    fail(b.block, tr('工具径補正後に内側コーナーが干渉します', '刀具半径补偿后内侧转角发生干涉'))
}

// A bounded 2D contour has an XY lead-in, one or more cuts and a lead-out.
// The first/last transition links a nominal point to a compensated point.
export function compensate(blocks: Block[], radius: number, fail: Fail, budget: number) {
  const entry = blocks[0],
    exit = blocks.at(-1)!
  for (const b of [entry, exit]) {
    const seg = b.segments[0]
    if (!seg || distance(seg.from, seg.to) + EPS < Math.abs(radius))
      fail(b, tr('工具径補正の進入・退出距離が不足しています', '刀具半径补偿的切入/切出距离不足'))
  }
  const body = blocks.slice(1, -1).filter((b) => b.segments.length)
  if (!body.length)
    fail(entry, tr('工具径補正の開始と解除の間に輪郭を指定してください', '请在刀具半径补偿启用与取消之间指定轮廓'))
  if (Math.abs(radius) < EPS) return
  const curves = body.map((b) => offsetCurve(b, radius, fail))
  for (let i = 1; i < curves.length; i++) join(curves[i - 1], curves[i], radius, fail)

  let from = entry.segments[0].from
  const end = exit.segments[0].to
  function emit(b: Block, to: Point) {
    if (outOfRange(to))
      return fail(b, tr('工具径補正後の位置が軸の移動範囲外です', '刀具半径补偿后的位置超出轴行程范围'))
    const length = distance(from, to)
    if (length < 1e-9) return
    const seconds = (length * 60) / b.modal.feed
    if (--budget < 0 || !(seconds <= 86400))
      return fail(b, tr('工具径補正後の経路が長すぎます', '刀具半径补偿后的路径过长'))
    b.segments.push({ kind: 'feed', from, to, tool: b.modal.tool, seconds })
    from = to
  }
  function interpolate(b: Block, to: Point, arc?: ArcGeometry) {
    if (arc) {
      const { center, sweep, radius } = arc
      const start = Math.atan2(from.y - center.y, from.x - center.x)
      const n = Math.ceil(
        Math.abs(sweep) / Math.min(Math.PI / 32, 2 * Math.acos(Math.max(-1, 1 - 0.01 / radius))),
      )
      if (n > budget) fail(b, tr('工具径補正後の円弧が長すぎます', '刀具半径补偿后的圆弧过长'))
      for (let i = 1; i < n; i++) {
        const a = start + (sweep * i) / n
        emit(b, step(center, point(Math.cos(a), Math.sin(a)), radius))
      }
    }
    emit(b, to)
  }
  entry.segments = []
  emit(entry, curves[0].first)
  for (let i = 0; i < curves.length; i++) {
    const c = curves[i]
    c.block.segments = []
    const arc = c.arc && { ...c.arc, sweep: c.arc.sweep * (c.end - c.start) }
    interpolate(c.block, at(c, c.end), arc)
    if (c.corner) interpolate(c.block, curves[i + 1].first, c.corner)
  }
  exit.segments = []
  emit(exit, end)
}

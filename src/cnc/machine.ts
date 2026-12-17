import { tr } from '../i18n'

// Machine zero is at the positive end of each axis. Internal units are mm and seconds.
export const AXES = ['x', 'y', 'z'] as const
export type Axis = (typeof AXES)[number]
export type Point = Record<Axis, number>
export const point = (x = 0, y = 0, z = 0): Point => ({ x, y, z })
export const subtract = (a: Point, b: Point) => point(a.x - b.x, a.y - b.y, a.z - b.z)
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))
export const fmt = (v: number, digits = 3) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits)
export const pad = (n: number, width = 2) => String(n).padStart(width, '0')
export function clock(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map((v) => pad(v))
    .join(':')
}
export const VF2 = {
  travel: point(762, 406, 508),
  table: { width: 914, depth: 368, slots: 3, pitch: 125, slot: 16 },
  maxNose: 610,
  maxRpm: 8100,
  rapid: 25400,
  maxFeed: 16500,
  pockets: 20,
  tableHeight: 830,
}
// The simulated centering vise and parallels stay on the table. Only the
// original blank defines the initial WCS registers.
export const VISE = { bed: 112, grip: 18, jawWidth: 189, jawDepth: 85, gap: 10 }
export const MATERIALS = { aluminum: 'アルミ', steel: '鋼', brass: '真鍮' }
export const materialLabel = (id: keyof typeof MATERIALS) =>
  id === 'aluminum' ? tr('アルミ', '铝') : id === 'steel' ? tr('鋼', '钢') : tr('真鍮', '黄铜')
export type Blank = Readonly<{
  width: number
  depth: number
  height: number
  material: keyof typeof MATERIALS
}>
export const DEFAULT_BLANK: Blank = { width: 160, depth: 100, height: 32, material: 'aluminum' }
export const TABLE_CENTER = point(-VF2.travel.x / 2, -VF2.travel.y / 2, -VF2.maxNose)
export function stockOrigin(blank: Blank) {
  return { ...TABLE_CENTER, z: TABLE_CENTER.z + VISE.bed + blank.height }
}
export const ORIGIN = stockOrigin(DEFAULT_BLANK)
export const HOME = point()
export const DEFAULT_POS = point(ORIGIN.x, ORIGIN.y, ORIGIN.z + 100 + 70)
export const STEPS = [0.001, 0.01, 0.1, 1]
export const JOG_FEEDS = [2.54, 25.4, 254, 2540]
export type Tool = {
  kind: 'End Mill' | 'Drill' | 'Ball Mill'
  length: number
  diameter: number
  flutes: number
}
export const TOOLS: Tool[] = Array.from({ length: VF2.pockets }, (_, i) => {
  const diameter = [12, 8, 6, 10, 4, 16, 20, 5, 3, 14][i % 10]
  const kind = i === 1 || i >= 10 ? 'Drill' : i === 3 ? 'Ball Mill' : 'End Mill'
  return {
    kind,
    diameter,
    length: i === 0 ? 100 : (kind === 'Drill' ? 112 : 90) + diameter,
    flutes: kind === 'End Mill' ? 4 : 2,
  }
})
export type ToolOffset = { length: number; wear: number; diameter: number; diaWear: number }
export type Offsets = { work: Point[]; tools: ToolOffset[] }
export function initialOffsets(): Offsets {
  return {
    work: Array.from({ length: 6 }, () => ({ ...ORIGIN })),
    tools: TOOLS.map(({ length, diameter }) => ({ length, diameter, wear: 0, diaWear: 0 })),
  }
}
export interface Cycle {
  code: 81 | 82 | 83
  initial: number
  r: number
  z: number
  peck: number
  dwell: number
}
export interface Modal {
  motion: number
  plane: 17 | 18 | 19
  absolute: boolean
  metric: boolean
  retractInitial: boolean
  wcs: number
  h: number
  feed: number
  rpm: number
  spindle: -1 | 0 | 1
  coolant: boolean
  tool: number
  selected: number
  cycle?: Cycle
  comp?: { code: 41 | 42; d: number }
}
export function initialModal(): Modal {
  return {
    motion: 0,
    plane: 17,
    absolute: true,
    metric: true,
    retractInitial: true,
    wcs: 54,
    h: 1,
    feed: 0,
    rpm: 0,
    spindle: 0,
    coolant: false,
    tool: 1,
    selected: 1,
  }
}
export function toolLength(offsets: Offsets, h: number) {
  const entry = offsets.tools[h - 1]
  return entry ? entry.length + entry.wear : 0
}
export function workOrigin(offsets: Offsets, modal: Modal) {
  const p = offsets.work[modal.wcs - 54]
  return { ...p, z: p.z + toolLength(offsets, modal.h) }
}
// Physical tool tip in a specified frame, independent of the CNC registers.
export function tip(machine: Point, tool: number, origin = ORIGIN) {
  const p = subtract(machine, origin)
  p.z -= TOOLS[tool - 1]?.length ?? 0
  return p
}
export function outOfRange(machine: Point) {
  return AXES.find(
    (a) => !Number.isFinite(machine[a]) || machine[a] > 1e-6 || machine[a] < -VF2.travel[a] - 1e-6,
  )
}

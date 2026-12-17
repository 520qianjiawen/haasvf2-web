import {
  AXES,
  HOME,
  VF2,
  distance,
  outOfRange,
  workOrigin,
  pad,
  fmt,
  type Point,
  type Modal,
  type Offsets,
  type Axis,
} from './machine'
import { compensate, type ArcGeometry } from './compensation'
import { tr } from '../i18n'

export class ProgramError extends Error {
  constructor(
    public line: number,
    message: string,
  ) {
    super(message)
  }
}

export type Segment = {
  kind: 'rapid' | 'feed' | 'dwell' | 'atc'
  from: Point
  to: Point
  seconds: number
  tool: number
}
export type Block = {
  line: number
  modal: Modal
  segments: Segment[]
  stop: 'pause' | 'optional' | 'end' | null
  m?: number
  arc?: ArcGeometry
}
export type Plan = { blocks: Block[]; seconds: number; end: Point }
export type StartState = { machine: Point; modal: Modal; offsets: Offsets; blockDelete: boolean }

const MAX_SEGMENTS = 120000
export const MAX_CHARS = 512 * 1024
const groups = [
  [0, 1, 2, 3],
  [17, 18, 19],
  [20, 21],
  [28, 53, 4],
  [40, 41, 42],
  [43, 49],
  [54, 55, 56, 57, 58, 59],
  [80, 81, 82, 83],
  [90, 91],
  [94],
  [98, 99],
]
const supportedM = [0, 1, 2, 3, 4, 5, 6, 8, 9, 30]
type Words = Partial<Record<string, number>>
type Fail = (msg: string) => never

function readLine(line: string, blockDelete: boolean, fail: Fail) {
  let raw = line
    .toUpperCase()
    .replace(/\([^()]*\)/g, '')
    .split(';')[0]
    .trim()
  if (raw.startsWith('/')) {
    if (blockDelete) return
    raw = raw.slice(1).trim()
  }
  if (!raw || raw === '%') return
  const words: Words = {}
  const g: number[] = []
  let fractionalP = false
  const token = /([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*/y
  for (let pos = 0; pos < raw.length;) {
    token.lastIndex = pos
    const word = token.exec(raw)
    if (!word) return fail(tr('読めない書式「', '无法识别的格式「') + raw.slice(pos, pos + 16) + '」')
    pos = token.lastIndex
    const [, key, text] = word
    const value = Number(text)
    if (!Number.isFinite(value) || Math.abs(value) > 1e8)
      fail(key + tr(' の数値が範囲外です', ' 的数值超出范围'))
    if ('GMNOTHLD'.includes(key) && (!Number.isInteger(value) || value < 0))
      fail(key + tr(' は非負の整数で指定してください', ' 须为非负整数'))
    if (key === 'G') {
      const group = groups.find((codes) => codes.includes(value))
      if (!group) return fail('G' + text + tr(' は未対応です', ' 暂不支持'))
      if (g.some((code) => group.includes(code)))
        fail(tr('同一グループのGコードが重複しています', '同一组 G 代码重复'))
      g.push(value)
    } else {
      if (!'MNOSTHDFXYZIJKRPQL'.includes(key))
        fail(key + tr(' は未対応のアドレスです', ' 是不支持的地址'))
      if (words[key] !== undefined) fail(key + tr(' が重複しています', ' 重复'))
      if (key === 'M' && !supportedM.includes(value))
        fail('M' + text + tr(' は未対応です', ' 暂不支持'))
      if (key === 'P') fractionalP = text.includes('.')
      words[key] = value
    }
  }
  if (!g.length && Object.keys(words).every((key) => key === 'N' || key === 'O')) return
  const dwell = (words.P ?? 0) * (fractionalP ? 1 : 0.001)
  if (dwell < 0 || dwell > 3600)
    fail(tr('ドウェルは 0〜3600 秒で指定してください', '暂停时间需在 0–3600 秒之间'))
  return { words, g, dwell }
}

// Right-handed plane bases: look from the positive normal towards the work.
const planes = {
  17: ['x', 'y', 'z', 'I', 'J', 'K'],
  18: ['z', 'x', 'y', 'K', 'I', 'J'],
  19: ['y', 'z', 'x', 'J', 'K', 'I'],
} as const
function arc(
  from: Point,
  to: Point,
  modal: Modal,
  words: Words,
  scale: number,
  emit: (p: Point) => void,
  fail: Fail,
) {
  const [u, v, w, iu, iv, unused] = planes[modal.plane]
  const ccw = modal.motion === 3
  const du = to[u] - from[u],
    dv = to[v] - from[v]
  const chord = Math.hypot(du, dv)
  let i = (words[iu] ?? 0) * scale,
    j = (words[iv] ?? 0) * scale
  if (words[unused] !== undefined)
    fail(tr('選択中の平面では ' + unused + ' を使えません', '当前平面下不能使用 ' + unused))
  if (words.R !== undefined) {
    if (words[iu] !== undefined || words[iv] !== undefined)
      fail(tr('R と中心オフセットの併用はできません', '不能同时指定 R 与圆心偏置'))
    const r = words.R * scale
    if (!chord || Math.abs(r) * 2 < chord - 1e-6)
      fail(tr('円弧の半径 R が不正です', '圆弧半径 R 无效'))
    const h = (Math.sqrt(Math.max(0, r * r - (chord * chord) / 4)) * (ccw === r > 0 ? 1 : -1)) / chord
    i = du / 2 - h * dv
    j = dv / 2 + h * du
  }
  const radius = Math.hypot(i, j)
  if (radius < 1e-6 || Math.abs(radius - Math.hypot(du - i, dv - j)) > 0.02)
    fail(tr('円弧の始点と終点で半径が一致しません', '圆弧起点与终点的半径不一致'))
  const start = Math.atan2(-j, -i)
  let angle = Math.atan2(dv - j, du - i) - start
  if (ccw && angle <= 0) angle += Math.PI * 2
  if (!ccw && angle >= 0) angle -= Math.PI * 2
  if (chord < 1e-9) angle = (ccw ? 1 : -1) * Math.PI * 2
  // Keep the maximum deviation of each chord below 0.01 mm.
  const n = Math.ceil(
    Math.abs(angle) / Math.min(Math.PI / 32, 2 * Math.acos(Math.max(-1, 1 - 0.01 / radius))),
  )
  if (n > MAX_SEGMENTS) fail(tr('円弧が大きすぎます', '圆弧过大'))
  for (let k = 1; k < n; k++) {
    const a = start + (angle * k) / n
    emit({
      ...from,
      [u]: from[u] + i + radius * Math.cos(a),
      [v]: from[v] + j + radius * Math.sin(a),
      [w]: from[w] + ((to[w] - from[w]) * k) / n,
    })
  }
  emit(to)
  return { center: { ...from, [u]: from[u] + i, [v]: from[v] + j }, radius, sweep: angle }
}

export function planProgram(text: string, start: StartState): Plan {
  if (text.length > MAX_CHARS)
    throw new ProgramError(0, tr('ファイルが大きすぎます（上限 512 Ki 文字）', '文件过大（上限 512 Ki 字符）'))
  const blocks: Block[] = []
  let p = { ...start.machine }
  const state = { ...start.modal }
  let count = 0,
    compStart = -1
  const lines = text.split(/\r\n?|\n/)
  for (let line = 0; line < lines.length; line++) {
    const fail = (message: string): never => {
      throw new ProgramError(line, message)
    }
    const parsed = readLine(lines[line], start.blockDelete, fail)
    if (!parsed) continue
    const { words: w, g, dwell } = parsed
    const has = (code: number) => g.includes(code)
    const m = w.M
    const segments: Segment[] = []
    let geometry: ArcGeometry | undefined
    function add(kind: Segment['kind'], to: Point, time: number, tool = state.tool) {
      if (++count > MAX_SEGMENTS || blocks.length > 50000)
        fail(tr('展開したプログラムが長すぎます', '展开后的程序过长'))
      if (!Number.isFinite(time) || time < 0 || time > 86400)
        fail(tr('移動時間が範囲外です', '移动时间超出范围'))
      segments.push({ kind, from: p, to, seconds: time, tool })
      p = to
    }
    function move(to: Point, rapid = true) {
      const bad = outOfRange(to)
      if (bad)
        fail(
          bad.toUpperCase() +
            tr(' 軸の移動範囲外です（機械座標 ', ' 轴超出行程范围（机床坐标 ') +
            fmt(to[bad]) +
            ' mm）',
        )
      const length = distance(to, p)
      if (length < 1e-9) return
      if (!rapid && state.feed <= 0) fail(tr('切削送り F を指定してください', '请指定切削进给 F'))
      add(rapid ? 'rapid' : 'feed', to, (length * 60) / (rapid ? VF2.rapid : state.feed))
    }
    if (has(20) || has(21)) state.metric = has(21)
    const scale = state.metric ? 1 : 25.4
    if (has(90) || has(91)) state.absolute = has(90)
    if (has(98) || has(99)) state.retractInitial = has(98)
    for (const code of g) {
      if (code >= 54 && code <= 59) state.wcs = code
      if (code === 17 || code === 18 || code === 19) state.plane = code
      if (code <= 3) {
        state.motion = code
        state.cycle = undefined
      }
    }
    if (has(80)) state.cycle = undefined
    if (w.F !== undefined) {
      state.feed = w.F * scale
      if (state.feed <= 0 || state.feed > VF2.maxFeed)
        fail(tr('送り F の範囲は 0 超〜16500 mm/min です', '进给 F 范围需大于 0 且不超过 16500 mm/min'))
    }
    if (w.S !== undefined) {
      if (w.S < 0 || w.S > VF2.maxRpm)
        fail(tr('主軸速度 S は 0〜8100 rpm で指定してください', '主轴转速 S 需在 0–8100 rpm 之间'))
      state.rpm = w.S
    }
    if (w.T !== undefined) {
      if (w.T < 1 || w.T > VF2.pockets)
        fail(tr('工具は T1〜T20 から選択してください', '请在 T1–T20 中选择刀具'))
      state.selected = w.T
    }
    const axes = AXES.filter((a) => w[a.toUpperCase()] !== undefined)
    const enterComp = has(41) || has(42)
    const leaveComp = has(40) || w.D === 0
    if (enterComp) {
      if (state.comp)
        fail(tr('工具径補正は G40 で解除してから切り替えてください', '请先用 G40 取消刀具半径补偿后再切换'))
      if (!w.D || w.D > VF2.pockets)
        fail(tr('G41 / G42 には D01〜D20 を指定してください', 'G41 / G42 请指定 D01–D20'))
      state.comp = { code: has(41) ? 41 : 42, d: w.D! }
      compStart = blocks.length
    } else if (w.D) fail(tr('D は G41 / G42 と同じ行で指定してください', 'D 需与 G41 / G42 写在同一行'))
    if (state.comp) {
      if (
        state.plane !== 17 ||
        has(53) ||
        has(28) ||
        has(4) ||
        state.cycle ||
        has(81) ||
        has(82) ||
        has(83) ||
        m === 6
      )
        fail(tr('工具径補正は G17 平面の連続した輪郭で使用してください', '刀具半径补偿请在 G17 平面的连续轮廓中使用'))
      if ((enterComp || leaveComp) && (state.motion !== 1 || (!axes.includes('x') && !axes.includes('y'))))
        fail(tr('工具径補正の開始と解除は G01 の XY 移動で指令してください', '刀具半径补偿的启用与取消请使用 G01 的 XY 移动'))
      if (axes.includes('z') || state.motion === 0)
        fail(tr('工具径補正中は一定の Z で G01〜G03 を使用してください', '刀具半径补偿期间请在恒定 Z 下使用 G01–G03'))
      if (leaveComp) state.comp = undefined
      if (state.comp && m !== undefined && [0, 1, 2, 30].includes(m))
        fail(tr('停止の前に G40 で工具径補正を解除してください', '请在程序停止前用 G40 取消刀具半径补偿'))
    }
    if (m === 6) {
      if (axes.length) fail(tr('M06 と軸移動は行を分けてください', 'M06 与轴移动请分行书写'))
      if (state.selected < 1) fail(tr('交換する工具を指定してください', '请指定要更换的刀具'))
      state.spindle = 0
      state.coolant = false
      state.cycle = undefined
      if (state.tool !== state.selected) {
        move({ ...p, z: 0 })
        add('atc', p, 4.2, state.selected)
      }
      state.h = state.tool = state.selected
    }
    if (has(49)) {
      if (w.H) fail(tr('G49 と H の指令が矛盾しています', 'G49 与 H 指令冲突'))
      state.h = 0
    } else if (w.H !== undefined || has(43)) {
      state.h = w.H ?? state.tool
      if (state.h > VF2.pockets)
        fail(tr('工具長補正は H00〜H20 で指定してください', '刀具长度补偿请指定 H00–H20'))
    }
    if (m === 3 || m === 4) {
      if (!state.tool) fail(tr('主軸に工具がありません', '主轴上未安装刀具'))
      if (!state.rpm) fail(tr('主軸回転数 S を指定してください', '请指定主轴转速 S'))
      state.spindle = m === 3 ? 1 : -1
    }
    if (m === 5 || state.rpm === 0) state.spindle = 0
    if (m === 8 || m === 9) state.coolant = m === 8

    const offset = workOrigin(start.offsets, state)
    const target = (a: Axis, v: number) => (has(53) ? 0 : state.absolute ? offset[a] : p[a]) + v * scale
    const next = () => {
      const to = { ...p }
      for (const a of axes) to[a] = target(a, w[a.toUpperCase()]!)
      return to
    }
    const drill = has(81) ? 81 : has(82) ? 82 : has(83) ? 83 : null
    const inCycle = drill !== null || !!state.cycle
    const circular = !inCycle && (state.motion === 2 || state.motion === 3)
    const center = ['I', 'J', 'K'].some((k) => w[k] !== undefined)
    if (center && !circular)
      fail(tr('中心オフセットは G02 / G03 でのみ有効です', '圆心偏置仅在 G02 / G03 中有效'))
    if (w.R !== undefined && !(circular || inCycle))
      fail(tr('R は円弧または穴あけ用です', 'R 仅用于圆弧或钻孔循环'))
    if ((w.Q !== undefined || w.L !== undefined) && !inCycle)
      fail(tr('Q / L は穴あけサイクルでのみ有効です', 'Q / L 仅在钻孔循环中有效'))
    if (w.P !== undefined && !has(4) && !inCycle)
      fail(tr('P はドウェルまたは穴あけ用です', 'P 仅用于暂停或钻孔循环'))
    if (has(53) && (!state.absolute || inCycle || circular))
      fail(tr('G53 は G90 と G00 / G01 の組合せで指定してください', 'G53 请与 G90 及 G00 / G01 组合使用'))
    if (has(4)) {
      if (axes.length || w.P === undefined || drill)
        fail(tr('G04 P のみを別の行に指定してください', '请单独一行仅指定 G04 P'))
      if (dwell) add('dwell', p, dwell)
    } else if (has(28)) {
      if (inCycle) fail(tr('G28 の前にサイクルを解除してください', '请在 G28 前取消固定循环'))
      if (axes.length) move(next())
      const end = { ...p }
      for (const a of axes.length ? axes : AXES) end[a] = HOME[a]
      move(end)
    } else if (inCycle && (axes.length || drill || w.L !== undefined)) {
      if (state.plane !== 17 || g.some((c) => c <= 3))
        fail(tr('穴あけは G17 平面で単独指定してください', '钻孔循环请在 G17 平面单独指定'))
      if (drill) {
        if (w.Z === undefined || w.R === undefined)
          fail(tr('穴あけの Z と R を指定してください', '请指定钻孔的 Z 与 R'))
        const r = target('z', w.R!)
        const z = state.absolute ? target('z', w.Z!) : r + w.Z! * scale
        const peck = (w.Q ?? 0) * scale
        if (drill === 83 && peck < 0.001)
          fail(tr('G83 の切込み量 Q を指定してください', '请指定 G83 的啄钻深度 Q'))
        if (z >= r)
          fail(tr('穴あけ終点 Z は R 点より下に指定してください', '钻孔终点 Z 需低于 R 点'))
        state.cycle = { code: drill, initial: p.z, r, z, peck, dwell }
      } else if (w.Z !== undefined || w.R !== undefined || w.Q !== undefined || w.P !== undefined) {
        fail(tr('穴あけ条件を変える場合は G81〜G83 を再指定してください', '如需修改钻孔条件请重新指定 G81–G83'))
      }
      const c = state.cycle!
      if ((w.Q !== undefined && c.code !== 83) || (w.P !== undefined && c.code === 81))
        fail(tr('穴あけ条件を確認してください', '请检查钻孔参数'))
      const n = w.L ?? 1
      if (n > 10000) fail(tr('繰返し数 L が大きすぎます', '重复次数 L 过大'))
      for (let repeat = 0; repeat < n; repeat++) {
        if (p.z < c.r) move({ ...p, z: c.r })
        move({ ...next(), z: p.z })
        move({ ...p, z: c.r })
        if (c.code === 83) {
          for (let z = c.r - c.peck; z > c.z + 1e-6; z -= c.peck) {
            move({ ...p, z }, false)
            move({ ...p, z: c.r })
            move({ ...p, z: Math.min(c.r, z + 0.5) })
          }
        }
        move({ ...p, z: c.z }, false)
        if (c.dwell) add('dwell', p, c.dwell)
        move({ ...p, z: state.retractInitial ? Math.max(c.initial, c.r) : c.r })
      }
    } else if (axes.length || center || (circular && w.R !== undefined)) {
      if (circular) geometry = arc(p, next(), state, w, scale, (to) => move(to, false), fail)
      else move(next(), state.motion === 0)
    }

    const stop = m === 0 ? 'pause' : m === 1 ? 'optional' : m === 2 || m === 30 ? 'end' : null
    blocks.push({ line, modal: { ...state }, segments, stop, m, arc: geometry })
    if (leaveComp && compStart >= 0) {
      const span = blocks.slice(compStart)
      const { code, d } = span[0].modal.comp!
      const register = start.offsets.tools[d - 1]
      const offset = (register.diameter + register.diaWear) * (code === 41 ? 0.5 : -0.5)
      const originalCount = span.reduce((n, b) => n + b.segments.length, 0)
      count -= originalCount
      compensate(
        span,
        offset,
        (b, msg) => {
          throw new ProgramError(b.line, msg)
        },
        MAX_SEGMENTS - count,
      )
      count += span.reduce((n, b) => n + b.segments.length, 0)
      compStart = -1
    }
    if (stop === 'end') break
  }
  if (compStart >= 0)
    throw new ProgramError(blocks[compStart].line, tr('G40 による工具径補正の解除が必要です', '需要使用 G40 取消刀具半径补偿'))
  if (!blocks.length) throw new ProgramError(0, tr('実行するブロックがありません', '没有可执行的程序段'))
  let seconds = 0
  for (const b of blocks) for (const seg of b.segments) seconds += seg.seconds
  return { blocks, seconds, end: p }
}

export function activeCodes(m: Modal) {
  return [
    'G' + pad(m.cycle?.code ?? m.motion),
    'G' + m.plane,
    m.metric ? 'G21' : 'G20',
    m.absolute ? 'G90' : 'G91',
    'G' + m.wcs,
    m.h ? 'G43 H' + pad(m.h) : 'G49',
    m.spindle > 0 ? 'M03' : m.spindle < 0 ? 'M04' : 'M05',
    m.coolant ? 'M08' : 'M09',
    m.comp ? 'G' + m.comp.code + ' D' + pad(m.comp.d) : 'G40',
    m.retractInitial ? 'G98' : 'G99',
    'G94',
  ]
}

import type { Controller } from '../cnc/controller'
import { activeCodes } from '../cnc/planner'
import { AXES, clock, fmt, pad, TOOLS } from '../cnc/machine'
import {
  cursorKeys,
  displayKeys,
  functions,
  jogs,
  letters,
  modes,
  numbers,
  overrides,
  arrow,
} from '../panel/keys'
import { canvasMap } from './parts'

export type MachineState = Controller & {
  readonly source: string
  readonly fileName: string
  readonly cursor: number
  readonly input: string
}

// The small in-scene monitor reads the same values as the large interactive
// screen. Cache line splitting for long files and skip redraws when hidden.
export function cabinetMonitor() {
  const map = canvasMap(640, 460, () => {})
  const c = (map.image as HTMLCanvasElement).getContext('2d')!
  let lastKey = '',
    source = '',
    lines: string[] = []
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  const text = (str: string, x: number, y: number, size = 16, color = '#1c283e', limit = 620) => {
    c.fillStyle = color
    c.font = 'bold ' + size + 'px monospace'
    c.fillText(str, x, y, limit)
  }
  const bar = (label: string, x: number, y: number, w: number, blue = false) => {
    rect(blue ? '#2156a7' : '#2b3553', x, y, w, 26)
    text(label, x + 8, y + 19, 18, 'white', w - 16)
  }
  function update(s: MachineState) {
    const index = s.active || s.alarmLine !== null ? s.line : s.cursor
    const p = s.work
    const key = [
      s.powered,
      s.mode,
      s.display,
      s.fileName,
      s.input,
      index,
      s.status,
      s.rpm,
      s.feed,
      s.modal.tool,
      s.modal.coolant,
      s.modal.wcs,
      p.x,
      p.y,
      p.z,
      s.doorOpen,
      s.parts,
      s.message,
      Math.floor(s.elapsed),
    ].join('|')
    if (lastKey === key && s.source === source) return
    lastKey = key
    if (s.source !== source) {
      source = s.source
      lines = source.split('\n')
    }
    map.needsUpdate = true
    if (!s.powered) {
      rect('#141b23', 0, 0, 640, 460)
      return
    }
    rect('#e4e9f4', 0, 0, 640, 460)
    bar(s.mode + '   ' + s.fileName, 4, 4, 258, true)
    bar(s.display.toUpperCase() + '       L' + (index + 1), 266, 4, 370)
    rect('#fff', 4, 33, 258, 251)
    const start = Math.max(0, Math.min(index - 4, lines.length - 12))
    lines.slice(start, start + 12).forEach((line, i) => {
      if (i + start === index) rect('#ffe566', 5, 36 + 20 * i, 256, 20)
      text(line.slice(0, 28), 8, 52 + 20 * i, 16, '#18243b', 250)
    })
    bar('Active Codes', 266, 33, 170)
    bar('Tool', 440, 33, 111)
    bar('Coolant', 555, 33, 81)
    activeCodes(s.modal)
      .slice(0, 10)
      .forEach((code, i) => text(code, 274, 80 + 20 * i, 17))
    text('T' + pad(s.modal.tool), 450, 82, 22)
    text('H' + pad(s.modal.h), 450, 108)
    const t = TOOLS[s.modal.tool - 1]
    if (t) {
      text(t.kind, 450, 138, 16, '#1c283e', 94)
      text('Ø ' + t.diameter, 450, 165)
    }
    text(s.modal.coolant ? 'ON' : 'OFF', 579, 83)
    rect('#fff', 577, 110, 38, 153)
    rect('#39b958', 579, 135, 34, 126)
    bar('Main Spindle', 4, 288, 207)
    bar('Positions G' + s.modal.wcs, 215, 288, 246)
    bar('Timers', 465, 288, 171)
    text(s.rpm + ' RPM', 16, 339, 20)
    text(fmt(s.feed, 1) + ' mm/min', 16, 363, 17)
    text('F ' + s.feedOverride + '%  S ' + s.spindleOverride + '%', 16, 389, 17)
    AXES.forEach((a, i) => {
      text(a.toUpperCase() + ' ' + fmt(p[a]).padStart(9), 222, 338 + i * 25, 21)
      rect('#52ba62', 370, 327 + i * 25, 72, 8)
      rect('#ffcc41', 420, 327 + i * 25, 15, 8)
      rect('#d64e43', 435, 327 + i * 25, 8, 8)
    })
    text(clock(s.elapsed), 477, 341, 20)
    text('Parts  ' + s.parts, 477, 370)
    bar(
      s.status.toUpperCase() + '   ' + (s.doorOpen ? 'DOOR OPEN' : 'LOCKED') + '   ' + (s.message || ''),
      4,
      397,
      632,
    )
    rect('#76ceee', 4, 427, 260, 29)
    text('Input ' + s.input.slice(-18), 9, 448)
    text(
      s.emergency ? 'EMERGENCY STOP' : s.alarm ? 'ALARM' : 'Simulator · MM',
      272,
      448,
      16,
      s.emergency || s.alarm ? '#b71027' : '#192035',
    )
  }
  return { map, update }
}

export function cabinetKeys() {
  return canvasMap(1350, 886, (c) => {
    const group = (keys: string[], cols: number, x: number, y: number, w: number, h: number) => {
      const dx = w / cols,
        dy = h / Math.ceil(keys.length / cols)
      keys.forEach((key, i) => {
        const px = x + (i % cols) * dx,
          py = y + Math.floor(i / cols) * dy
        if (!key) return
        const blue =
          key.startsWith('CHIP') ||
          key.startsWith('CLNT') ||
          ['HOME', 'END', 'PAGE UP', 'PAGE DOWN', 'POWER UP', 'RECOVER'].includes(key)
        c.fillStyle = '#31373f'
        c.beginPath()
        c.roundRect(px + 2, py + 4, dx - 5, dy - 5, 9)
        c.fill()
        const gradient = c.createLinearGradient(px, py, px, py + dy)
        gradient.addColorStop(0, '#fff')
        gradient.addColorStop(0.16, blue ? '#89dcff' : key === 'RESET' ? '#ffb461' : '#e2e5e7')
        gradient.addColorStop(1, blue ? '#3582a9' : key === 'RESET' ? '#e77e28' : '#9ea4a9')
        c.fillStyle = gradient
        c.beginPath()
        c.roundRect(px + 4, py + 3, dx - 9, dy - 10, 7)
        c.fill()
        const words = (arrow[key] ?? key).split(' ')
        c.fillStyle = '#111920'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.font = 'bold ' + (key.length === 1 ? 34 : words.length === 1 ? 23 : 17) + 'px sans-serif'
        words.forEach((word, n) =>
          c.fillText(word, px + dx / 2, py + dy / 2 - 2 + (n - (words.length - 1) / 2) * 17, dx - 15),
        )
      })
    }
    group(functions.slice(0, 3), 3, 0, 0, 384, 80)
    group(functions.slice(3), 4, 0, 82, 384, 152)
    group(displayKeys, 4, 399, 27, 384, 177)
    group(cursorKeys, 3, 399, 229, 384, 243)
    group(modes.flat(), 5, 799, 0, 550, 472)
    group(jogs, 5, 0, 251, 384, 251)
    group(overrides, 4, 0, 538, 384, 344)
    group(letters, 6, 399, 499, 599, 383)
    group(numbers, 3, 1013, 499, 336, 383)
  })
}

import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { Pendant } from '../src/panel/pendant'
import {
  modes,
  letters,
  functions,
  overrides,
  displayKeys,
  cursorKeys,
  numbers,
  jogs,
} from '../src/panel/keys'
import { ORIGIN, point, tip } from '../src/cnc/machine'

function panel() {
  return new Pendant([{ name: 'O100.nc', text: 'O100\nG00 Z20\nM30' }])
}
function keys(s: Pendant, ...names: string[]) {
  for (const name of names) s.press(name)
}
test('Keypad has unique keys', () => {
  const keys = [
    ...modes.flat(),
    ...letters,
    ...functions,
    ...overrides,
    ...displayKeys,
    ...cursorKeys,
    ...numbers,
    ...jogs,
  ].filter(Boolean)
  assert.equal(keys.length, new Set(keys).size)
})
test('Type MDI with the faceplate, save a modal feed, reuse it and erase', () => {
  const s = panel()
  keys(s, 'MDI', 'G', '0', '1', 'X', '2', 'F', '1', '2', '0', ';', 'CYCLE START')
  assert.equal(s.mdi, 'G01X2F120')
  s.tick(4)
  assert.equal(s.work.x, 2)
  assert.equal(s.modal.feed, 120)
  keys(s, 'ERASE PROGRAM')
  assert.equal(s.dialog, 'erase')
  s.erase()
  assert.equal(s.mdi, '')
  keys(s, 'Y', '5', 'ENTER', 'CYCLE START')
  s.tick(4)
  assert.equal(s.work.y, 5)
})
test('Axis motion and handle override are distinct', () => {
  const s = panel()
  keys(s, 'HANDLE JOG', '.01 10.', '-Y')
  s.rotate(11)
  assert.ok(Math.abs(s.work.y - 1) < 1e-7)
  keys(s, 'HANDLE FEED')
  s.rotate(-22)
  assert.equal(s.feedOverride, 78)
  assert.ok(Math.abs(s.work.y - 1) < 1e-7)
  keys(s, 'HANDLE SPINDLE')
  s.rotate(11)
  assert.equal(s.spindleOverride, 111)
  keys(s, 'S', '3', '0', '0', '0', 'FWD')
  assert.equal(s.rpm, 3330)
  keys(s, 'STOP')
  assert.equal(s.rpm, 0)
})
test('Work and tool register entry with physical tip unaffected', () => {
  const s = panel()
  const physical = { ...s.physical }
  keys(s, 'OFFSET', '1', '1', '0', 'ENTER')
  assert.equal(s.offsets.tools[0].length, 110)
  assert.equal(s.work.z, physical.z - 10)
  keys(s, 'OFFSET', 'RIGHT', '-', '2', '0', '0', 'ENTER')
  assert.equal(s.offsets.work[0].y, -200)
  keys(s, 'PART ZERO SET')
  assert.equal(s.offsets.work[0].y, ORIGIN.y)
  keys(s, 'RIGHT', 'PART ZERO SET')
  assert.equal(s.work.z, 0)
  assert.deepEqual(s.physical, physical)
})
test('Edit keys operate on the selected program, undo and re-run', () => {
  const s = panel()
  keys(s, 'EDIT', 'G', '0', 'X', '3', 'INSERT', 'G', '0', 'X', '6', 'ALTER')
  assert.equal(s.lines[1], 'G0X6')
  keys(s, 'UNDO')
  assert.equal(s.lines[1], 'G0X3')
  keys(s, 'MEMORY', 'CYCLE START')
  s.tick(4)
  assert.deepEqual(s.work, point(3, 0, 20))
})
test('ATC during feed hold resumes from same pocket, e-stop interrupts', () => {
  const s = panel()
  keys(s, 'ATC FWD')
  s.tick(2)
  assert.equal(s.modal.tool, 1)
  assert.ok(s.toolChange > 0)
  s.press('FEED HOLD')
  const f = s.toolChange
  s.tick(3)
  assert.equal(s.toolChange, f)
  s.press('CYCLE START')
  s.tick(7)
  assert.equal(s.modal.tool, 2)
  assert.equal(s.modal.h, 2)
  assert.deepEqual(s.work, tip(s.machine, 2))
  keys(s, 'ATC REV')
  s.tick(0.5)
  s.press('EMERGENCY STOP')
  s.tick(10)
  assert.equal(s.toolChange, 0)
  assert.equal(s.status, 'estop')
  assert.equal(s.modal.tool, 2)
})
test('Short jog taps emit a single step and held or latched jog has a clear stop', () => {
  const s = panel()
  keys(s, 'HANDLE JOG', '.01 10.')
  s.selectAxis('z', 1)
  s.tick(0.08)
  s.tick(0.08)
  s.releaseAxis()
  assert.ok(Math.abs(s.work.z - 70.1) < 1e-9)
  s.selectAxis('z', -1)
  s.tick(0.2)
  s.tick(0.1)
  s.releaseAxis()
  assert.ok(Math.abs(s.work.z - (70 - (0.07 * 254) / 60)) < 1e-9)
  keys(s, 'JOG LOCK', '-Z')
  s.tick(0.1)
  assert.ok(s.jogDir)
  s.press('OFFSET')
  const stopped = s.work.z
  s.tick(3)
  assert.equal(s.work.z, stopped)
  assert.equal(s.jogLock, false)
})
test('Stock exchange will not embed a tool. Setup restore preserves files and respects the stop latch', () => {
  const s = panel()
  s.addFile({ name: 'O123.nc', text: 'S2400 M3\nG1 Z-5. F600\nM30' })
  s.press('CYCLE START')
  s.tick(8)
  assert.ok(s.stock.removed > 0)
  assert.match(s.setupBlock(), /工具が現在のワーク/)
  assert.equal(s.toggleVise(), false)
  assert.equal(s.replaceStock(s.stock.blank), false)
  assert.ok(s.stock.removed > 0)
  s.eStop()
  s.restore()
  assert.ok(s.emergency && s.stock.removed > 0)
  s.eStop(false)
  s.restore()
  assert.equal(s.status, 'alarm')
  s.reset()
  s.restore()
  assert.equal(s.status, 'ready')
  assert.equal(s.stock.removed, 0)
  assert.deepEqual(s.work, point(0, 0, 70))
  assert.equal(s.fileName, 'O123.nc')
  assert.equal(s.parts, 0)
  assert.equal(s.rpm, 0)
})
test('Opening tool offsets after an exchange defaults to the new tool', () => {
  const s = panel()
  keys(s, 'ATC FWD')
  s.tick(8)
  s.press('OFFSET')
  assert.equal(s.row, 1)
  assert.equal(s.offsetValue(), 120)
})

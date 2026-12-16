import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { Controller } from '../src/cnc/controller'
import { planProgram } from '../src/cnc/planner'
import { point, tip, ORIGIN, distance, HOME, VF2, DEFAULT_POS } from '../src/cnc/machine'

const example = (id = 1) => readFileSync('examples/O0100' + id + '.nc', 'utf8')
function finish(sim: Controller, dt = 0.1) {
  for (let i = 0; i < 10000 && sim.running; i++) sim.tick(dt)
  assert.notEqual(sim.status, 'run')
  assert.equal(sim.alarm, '')
}
function near(value: number, expected: number, err = 1e-6) {
  assert.ok(Math.abs(value - expected) < err, value + ' != ' + expected)
}
for (const i of [1, 2, 3, 4])
  test('Example ' + i + ': finishes and removes stock at different frame rates', () => {
    const volumes = []
    for (const dt of [0.013, 0.16, 1.25]) {
      const sim = new Controller()
      assert.ok(sim.start(example(i)), sim.alarm)
      const seconds = sim.plan!.seconds
      finish(sim, dt)
      assert.equal(sim.parts, 1)
      assert.equal(sim.rpm, 0)
      assert.equal(sim.modal.coolant, false)
      assert.equal(sim.status, 'complete')
      assert.equal(sim.progress, 1)
      assert.ok(sim.stock.removed > 1000)
      near(sim.elapsed, seconds)
      volumes.push(sim.stock.removed)
    }
    near(volumes[0], volumes[1], 0.0001)
    near(volumes[0], volumes[2], 0.0001)
  })

test('Full circles in either direction, short and long R arcs, helical Z', () => {
  const sim = new Controller()
  for (const g of ['G02', 'G03']) {
    const circle = planProgram(g + ' I10 J0 Z60 F600', sim)
    near(circle.seconds, Math.hypot(20 * Math.PI, 10) / 10, 0.01)
    const s = circle.blocks[0].segments
    assert.equal(Math.sign(s[0].to.y - ORIGIN.y), g === 'G02' ? 1 : -1)
    const small = planProgram(g + ' X10 Y10 R10 F600', sim)
    const large = planProgram(g + ' X10 Y10 R-10 F600', sim)
    near(small.seconds, Math.PI / 2, 0.01)
    near(large.seconds, Math.PI * 1.5, 0.01)
  }
})
test('Absolute, incremental, machine and WCS, independent of the physical tip', () => {
  const sim = new Controller()
  sim.offsets.work[1].x += 40
  sim.offsets.tools[0].wear = -2
  const end = planProgram('G55 G20 G90 G00 X1.\nG21 G91 Z-10.\nG90 G53 Y-100.\nG43 H1 Z0.', sim).end
  near(end.x, ORIGIN.x + 65.4)
  near(tip(end, 1).z, -2)
  near(end.y, -100)
  assert.deepEqual(sim.machine, DEFAULT_POS)
})
test('Unsupported instructions or impossible moves abort before machine changes', () => {
  for (const source of [
    'G91 G1 X-800 F10',
    'G00Z5000',
    'G41 X1',
    'M42',
    'M03 S12000',
    'X1 X1',
    'G02 I3 X100 F300',
    'G90 G91',
    'G81 Z-2 F100',
    'G01 X1',
    'G00X5.2.6',
    'G00Z[3]',
    'T0 M06',
  ]) {
    const sim = new Controller()
    assert.equal(sim.start('M08\n' + source), false, source)
    assert.equal(sim.alarmLine, 1)
    assert.equal(sim.modal.coolant, false)
    assert.equal(sim.status, 'alarm')
    assert.deepEqual(sim.machine, DEFAULT_POS)
  }
})
test('Feed hold, door and emergency never auto resume', () => {
  const sim = new Controller()
  sim.start(example())
  sim.tick(2)
  assert.ok(sim.rpm)
  sim.hold()
  const pos = { ...sim.machine }
  sim.tick(1)
  assert.deepEqual(sim.machine, pos)
  assert.ok(sim.rpm)
  sim.toggleDoor()
  sim.tick(1)
  assert.equal(sim.rpm, 0)
  assert.equal(sim.start(example()), false)
  sim.toggleDoor()
  sim.tick(2)
  assert.deepEqual(sim.machine, pos)
  sim.start(example())
  sim.tick(1)
  assert.ok(distance(pos, sim.machine) > 0)
  sim.eStop()
  const halted = { ...sim.machine }
  sim.tick(3)
  assert.equal(sim.rpm, 0)
  assert.equal(sim.modal.coolant, false)
  assert.equal(sim.reset(), false)
  sim.eStop(false)
  assert.equal(sim.start(example()), false)
  sim.reset()
  sim.tick(2)
  assert.deepEqual(sim.machine, halted)
  assert.equal(sim.status, 'ready')
})
test('Graphics, single block and M01, skip lines', () => {
  const sim = new Controller()
  sim.start(example(), true)
  finish(sim)
  assert.equal(sim.stock.removed, 0)
  assert.deepEqual(sim.machine, DEFAULT_POS)
  sim.optionalStop = sim.blockDelete = sim.singleBlock = true
  const text = 'G00 X10\n/G00 X500\nM01\nG00 Y13\nM30'
  sim.start(text)
  sim.tick(10)
  near(sim.work.x, 10)
  assert.equal(sim.status, 'hold')
  sim.singleBlock = false
  sim.start(text)
  sim.tick(10)
  assert.equal(sim.holdReason, 'M01 選択停止')
  sim.start(text)
  finish(sim)
  near(sim.work.y, 13)
})
test('Power cycle requires reference return, jog limits do not wrap', () => {
  const sim = new Controller()
  sim.power(false)
  sim.power(true)
  assert.equal(sim.start(example()), false)
  sim.home()
  finish(sim)
  assert.deepEqual(sim.machine, HOME)
  sim.mode = 'JOG'
  sim.step = 3
  sim.spin(-900)
  assert.equal(sim.machine.x, -VF2.travel.x)
  sim.selectAxis('y', -1)
  sim.tick(0.2)
  sim.releaseAxis()
  assert.ok(sim.machine.y < 0)
  sim.jog(300)
  assert.deepEqual(sim.machine, point(-762, 0, 0))
})
test('Rapid and spindle-off material entry trip an alarm with no stock change', () => {
  for (const cmd of ['G00 Z-10', 'G01 Z-10 F100']) {
    const sim = new Controller()
    sim.start(cmd)
    sim.tick(50)
    assert.equal(sim.status, 'alarm')
    assert.equal(sim.stock.removed, 0)
    assert.ok(sim.physical.z >= -0.02)
  }
})
test('The pocket floor has no islands, and the four corner holes have drill points', async () => {
  const { COLS, HALF_X, HALF_Y, PITCH } = await import('../src/cnc/stock')
  const sim = new Controller()
  sim.start(example())
  finish(sim)
  const height = (x: number, y: number) =>
    sim.stock.heights[((y + HALF_Y) / PITCH) * COLS + (x + HALF_X) / PITCH]
  for (let y = -23.5; y <= 23.5; y += PITCH)
    for (let x = -55.5; x <= 55.5; x += PITCH) {
      if (Math.hypot(Math.max(0, Math.abs(x) - 38), Math.max(0, Math.abs(y) - 6)) < 17.7)
        assert.equal(height(x, y), -5, 'X' + x + ' Y' + y)
    }
  for (const x of [-64, 64])
    for (const y of [-35, 35]) {
      near(height(x, y), -10)
      near(height(x + 6, y), 0)
    }
})
test('M00 and enabled optional stops turn off coolant and spindle, unlike feed hold', () => {
  for (const code of ['M00', 'M01']) {
    const sim = new Controller()
    sim.optionalStop = true
    sim.start('S1000 M03\nM08\n' + code + '\nG00 X15\nM30')
    sim.tick(1)
    assert.equal(sim.status, 'hold')
    assert.equal(sim.rpm, 0)
    assert.equal(sim.modal.coolant, false)
    assert.equal(sim.line, 3)
    sim.start('')
    finish(sim)
    near(sim.work.x, 15)
  }
})
test('Continuous ramps with flat, drill and ball cutters are invariant to segment subdivision', () => {
  for (const tool of [1, 2, 4]) {
    const a = new Controller().stock
    const b = new Controller().stock
    const segment = (t: number) => point(-18 + t * 50, -5 + t * 30, 2 - t * 14)
    a.sweep(segment(0), segment(1), tool, true)
    for (let i = 0; i < 80; i++) b.sweep(segment(i / 80), segment((i + 1) / 80), tool, true)
    assert.ok(a.removed > 100)
    near(a.removed, b.removed, 1e-4)
  }
})
test('Clamp collision point is independent of the presentation frame', () => {
  const sim = new Controller()
  const hit = sim.stock.sweep(point(0, 0, -15), point(0, 110, -15), 1, true)
  assert.ok(hit)
  near(hit.at * 110, 44, 0.0001)
  const rapid = sim.stock.sweep(point(24, 0, 2), point(24, 0, -9), 1, false)
  assert.ok(rapid)
  near(rapid.at, 2 / 11)
})
test('The inspection cursor snaps to stock samples and reads pocket depth and drill tip', () => {
  const sim = new Controller()
  sim.start(example())
  finish(sim)
  assert.deepEqual(sim.stock.sample(0.1, -0.12), point(0, 0, -5))
  assert.deepEqual(sim.stock.sample(-64.09, 35.01), point(-64, 35, -10))
  assert.deepEqual(sim.stock.sample(80, 50), point(80, 50, 0))
  assert.equal(sim.stock.sample(80.1, 0), undefined)
  assert.equal(sim.stock.sample(NaN, 1), undefined)
})

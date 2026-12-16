import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { Controller } from '../src/cnc/controller'
import { ORIGIN, distance, subtract, tip } from '../src/cnc/machine'
import { planProgram, ProgramError, type Plan } from '../src/cnc/planner'

function close(a: number, b: number) {
  assert.ok(Math.abs(a - b) < 1e-6, a + ' != ' + b)
}
function continuous(plan: Plan) {
  const s = plan.blocks.flatMap((b) => b.segments)
  for (let i = 1; i < s.length; i++) close(distance(s[i - 1].to, s[i].from), 0)
  close(distance(s.at(-1)!.to, plan.end), 0)
  close(
    s.reduce((total, seg) => total + seg.seconds, 0),
    plan.seconds,
  )
}
const at = (p: Plan, i: number) => subtract(p.blocks[i].segments.at(-1)!.to, ORIGIN)
const sample = readFileSync('examples/O01004.nc', 'utf8')

test('G41 and G42 use half the registered diameter plus wear, with either sign', () => {
  const sim = new Controller()
  for (const [side, sign] of [
    [41, 1],
    [42, -1],
  ])
    for (const wear of [0, 1.2, -8, -6]) {
      sim.offsets.tools[2].diaWear = wear
      const p = planProgram('G01 G' + side + ' D03 X10 F200\nX30\nG40 X50', sim)
      close(at(p, 0).y, (sign * (6 + wear)) / 2)
      close(at(p, 1).y, (sign * (6 + wear)) / 2)
      close(at(p, 2).y, 0)
      assert.equal(p.blocks[1].modal.comp?.d, 3)
      assert.equal(p.blocks[2].modal.comp, undefined)
      continuous(p)
    }
})
test('Inside 90 degree corner is trimmed and outside rolls around the nominal vertex', () => {
  const sim = new Controller()
  for (const code of [41, 42]) {
    const plan = planProgram('G1 G' + code + ' D01 X10 F600\nX30\nY30\nG40 Y45', sim)
    continuous(plan)
    const first = plan.blocks[1].segments
    if (code === 41) {
      close(at(plan, 1).x, 24)
      close(at(plan, 1).y, 6)
      close(at(plan, 2).x, 24)
    } else {
      assert.ok(first.length > 6)
      for (const s of first) {
        const v = tip(s.to, 1)
        close(Math.hypot(v.x - 30, v.y), 6)
      }
      close(at(plan, 1).x, 36)
      close(at(plan, 1).y, 0)
    }
  }
})
test('Compensated full circles and tangent lines use concentric radii', () => {
  for (const code of [41, 42]) {
    const plan = planProgram('G01 G' + code + ' D01 X10 F600\nG03 I0 J20\nG01 G40 X25', new Controller())
    continuous(plan)
    for (const seg of plan.blocks[1].segments) {
      const p = tip(seg.to, 1)
      close(Math.hypot(p.x - 10, p.y - 20), code === 41 ? 14 : 26)
    }
  }
  const p = planProgram(sample, new Controller())
  continuous(p)
  const first = p.blocks.find((b) => b.arc)!
  for (const seg of first.segments) {
    const pos = tip(seg.to, 3)
    close(Math.hypot(pos.x - 36, pos.y + 8), 18)
  }
})
test('Inside line to arc intersection is trimmed on the finite paths', () => {
  const p = planProgram('G01 G41 D03 X10 F500\nX30\nG03 X10 Y20 I-20 J0\nG01 G40 X0', new Controller())
  close(at(p, 1).x, 10 + Math.sqrt(17 ** 2 - 3 ** 2))
  close(at(p, 1).y, 3)
  continuous(p)
})
test('Compensation rejects interference, missing cancellation, invalid registers and overtravel before execution', () => {
  const lead = 'G01 G41 D01 X20 F600\n'
  for (const source of [
    'G01 G41 X20 F600',
    'G01 G41 D21 X20 F600',
    'G1 G42 D01 X1 F100\nX20\nG40 X30',
    lead + 'X30',
    lead + 'X30\nM30',
    lead + 'X30\nZ-1\nG40 X50',
    lead + 'G03 I0 J4\nG01 G40 X40',
    lead + 'X22\nY30\nG40 Y50',
    lead + 'X30\nX10\nG40 X0',
    lead + 'X30\nG40',
    lead + 'X30\nG42 D3 X40',
    'G00 Y200\n' + lead + 'X30\nG40 X50',
  ]) {
    assert.throws(() => planProgram(source, new Controller()), ProgramError, source)
  }
})
test('Diameter wear changes stock removal without changing the physical tool', () => {
  const results = []
  for (const wear of [0, 4]) {
    const sim = new Controller()
    sim.offsets.tools[2].diaWear = wear
    assert.ok(sim.start(sample), sim.alarm)
    for (let i = 0; i < 100 && sim.running; i++) sim.tick(1)
    assert.equal(sim.status, 'complete', sim.alarm)
    assert.equal(sim.physical.z, 70)
    results.push(sim.stock.removed)
  }
  assert.ok(results[1] > results[0])
})

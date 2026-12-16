import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Group } from 'three'
import { Controller } from '../src/cnc/controller'
import { DEFAULT_BLANK, ORIGIN, VISE, point, type Blank } from '../src/cnc/machine'
import { blankError, PITCH, Stock } from '../src/cnc/stock'
import { Pendant } from '../src/panel/pendant'
import { stockMesh } from '../src/scene/table'

const custom: Blank = { width: 181.3, depth: 94.2, height: 40, material: 'brass' }
const panel = () => new Pendant([{ name: 'O100.nc', text: 'O100\nG00 Z20\nM30' }])
function install(s: Controller, blank: Blank = custom) {
  assert.ok(s.toggleVise(), s.message)
  assert.ok(s.replaceStock(blank), s.message)
  assert.equal(s.viseOpen, false)
}

test('A new blank changes only physical stock, leaving machine, WCS, H/D and modal state intact', () => {
  const s = panel()
  s.modal.wcs = 56
  s.modal.h = 4
  s.modal.selected = 7
  s.modal.feed = 400
  s.feedOverride = 87
  s.offsets.work.forEach((p, i) => {
    p.x += i / 3
    p.y -= 5
    p.z += i + 1
  })
  s.offsets.tools[3] = { length: 98, wear: 0.2, diameter: 9.95, diaWear: -0.045 }
  s.mdi = 'G00 X10'
  const snapshot = () =>
    structuredClone([
      s.offsets,
      s.modal,
      s.machine,
      s.work,
      s.operatorZero,
      s.feedOverride,
      s.current,
      s.mdi,
      s.preview,
    ])
  const before = snapshot()
  const tip = s.physical
  install(s)
  assert.deepEqual(snapshot(), before)
  assert.deepEqual(s.stock.blank, custom)
  assert.deepEqual(s.physical, { ...tip, z: tip.z - 8 })
  assert.deepEqual(s.stock.origin, { ...ORIGIN, z: ORIGIN.z + 8 })
  assert.equal(s.stock.top, VISE.bed + 40)
  assert.equal(s.stock.sample(0, 0)!.z, 0)
  s.press('RESET')
  assert.deepEqual(s.stock.blank, custom)
  assert.deepEqual(s.offsets, before[0])
  s.restore()
  assert.deepEqual(s.stock.blank, DEFAULT_BLANK)
  assert.deepEqual(s.offsets.work[0], ORIGIN)
  assert.equal(s.stock.generation, 2)
})

test('Cut depth follows actual height, with manual work offsets as a separate operation', () => {
  for (const [height, offset, depth] of [
    [32, 0, 5],
    [36, 0, 9],
    [36, 4, 5],
    [25, 0, 0],
  ]) {
    const s = new Controller()
    install(s, { ...custom, height })
    s.offsets.work[0].z += offset
    assert.ok(s.start('S2400 M3\nG01 Z-5 F600\nM30'))
    s.tick(20)
    assert.equal(s.status, 'complete')
    assert.equal(s.work.z, -5)
    assert.equal(s.physical.z, -5 + offset - (height - 32))
    assert.equal(s.stock.sample(0, 0)!.z + depth, 0)
  }
  const s = new Controller()
  install(s)
  assert.ok(s.start('G00 Z5\nM30'))
  s.tick(20)
  assert.match(s.alarm, /ワークに接触/)
  assert.ok(Math.abs(s.physical.z) < 0.001)
  assert.equal(s.stock.removed, 0)
})

test('O01001 on a taller blank cuts 1 mm deeper until the operator enters the new G54 Z', () => {
  const name = 'O01001.nc'
  const s = new Pendant([{ name, text: readFileSync('examples/' + name, 'utf8') }])
  const blank = { ...custom, height: 33, depth: 109.7 }
  for (const depth of [6, 5]) {
    install(s, blank)
    assert.equal(s.offsets.work[0].z, -466)
    if (depth === 5) {
      for (const key of ['OFFSET', 'OFFSET', 'RIGHT', 'RIGHT', '-', '4', '6', '5', 'ENTER', 'MEMORY'])
        s.press(key)
      assert.equal(s.offsets.work[0].z, -465)
    }
    s.press('CYCLE START')
    s.tick(120)
    assert.equal(s.status, 'complete', s.message)
    assert.equal(s.stock.sample(0, 0)!.z, -depth)
    assert.equal(s.fileName, name)
  }
  assert.equal(s.parts, 2)
})

test('An overhanging edge stops losing material at the underside of the blank', () => {
  const stock = new Stock({ ...custom, width: 240, height: 20 })
  const through = () => stock.sweep(point(113, 0, 1), point(113, 0, -30), 1, true)
  assert.equal(through(), undefined)
  assert.equal(stock.sample(113, 0)!.z, -20)
  const before = stock.removed
  through()
  assert.equal(stock.removed, before)
  assert.equal(stock.cutting, false)
})

test('Closing the vise preserves the machined surface. Exchanging clears only the old stock and progress', () => {
  const s = new Controller()
  s.start('S2000 M3\nG1 Z-4 F600\nG00 Z50\nM30')
  s.tick(30)
  const machined = s.stock
  assert.ok(machined.removed > 0)
  assert.equal(s.replaceStock(custom), false)
  s.toggleVise()
  s.toggleVise()
  assert.equal(s.stock, machined)
  assert.equal(s.stock.sample(0, 0)!.z, -4)
  assert.equal(s.progress, 1)
  const lastTime = s.lastTime
  install(s, DEFAULT_BLANK)
  assert.notEqual(s.stock, machined)
  assert.equal(s.stock.removed, 0)
  assert.equal(s.stock.sample(0, 0)!.z, 0)
  assert.equal(s.parts, 1)
  assert.equal(s.lastTime, lastTime)
  assert.equal(s.status, 'ready')
  assert.equal(s.progress, 0)
  assert.equal(s.plan, null)
})

test('Vise interlock covers physical modes, reboots and the pendant. Closing never starts motion', () => {
  const s = panel()
  const pos = { ...s.machine }
  s.toggleVise()
  assert.equal(s.start(s.source), false)
  assert.equal(s.changeTool(2), false)
  assert.equal(s.home(), false)
  assert.equal(s.manualSpindle(1), false)
  s.toggleCoolant()
  s.press('HANDLE JOG')
  for (const key of ['CHIP FWD', 'JOG LOCK', '+X', 'TOOL RELEASE']) s.press(key)
  s.rotate(10)
  s.tick(4)
  assert.equal(s.modal.coolant, false)
  assert.equal(s.jogLock, false)
  assert.equal(s.auger, 0)
  assert.equal(s.dialog, null)
  assert.equal(s.statusText, 'バイス開放')
  assert.deepEqual(s.machine, pos)
  assert.ok(s.start(s.source, true))
  s.tick(4)
  assert.deepEqual(s.machine, pos)
  s.power(false)
  assert.equal(s.toggleVise(), false)
  s.power(true)
  s.press('POWER UP')
  assert.equal(s.running, false)
  assert.ok(s.toggleVise())
  s.tick(10)
  assert.deepEqual(s.machine, pos)
  assert.ok(s.home())
})

test('A blocked setup is inspectable during hold, stop and alarms, but cannot change the part', () => {
  const s = panel()
  const part = s.stock
  s.start(s.source)
  assert.equal(s.toggleVise(), false)
  s.open('setup')
  assert.equal(s.dialog, 'setup')
  assert.equal(s.status, 'hold')
  assert.match(s.setupBlock(), /一時停止/)
  assert.equal(s.replaceStock(custom), false)
  s.close()
  s.reset()
  s.manualSpindle(1)
  assert.match(s.setupBlock(), /主軸/)
  s.manualSpindle(0)
  s.toggleCoolant()
  assert.equal(s.toggleVise(), false)
  s.toggleCoolant()
  s.toggleVise()
  s.eStop()
  assert.match(s.setupBlock(), /非常停止/)
  assert.equal(s.replaceStock(custom), false)
  s.eStop(false)
  assert.match(s.setupBlock(), /アラーム/)
  assert.equal(s.replaceStock(custom), false)
  s.reset()
  assert.equal(s.viseOpen, true)
  assert.equal(s.stock, part)
  assert.ok(s.toggleVise())
})

test('Candidate clearance checks actual tip, diameter and the swept jaws before committing', () => {
  const s = new Controller()
  const stock = s.stock
  s.machine.z -= 65
  s.offsets.work[0].z -= 25
  s.modal.h = 0
  assert.ok(s.toggleVise())
  assert.match(s.setupBlock(custom), /新しいワーク/)
  assert.equal(s.replaceStock(custom), false)
  assert.equal(s.stock, stock)
  assert.equal(s.viseOpen, true)
  s.toggleVise()
  s.machine.x += 90
  s.machine.z -= 7
  assert.equal(s.setupBlock(), '')
  assert.match(s.setupBlock({ ...custom, width: 170 }), /新しいワーク/)
  s.machine.z -= 14
  s.machine.y += 36
  assert.match(s.setupBlock({ ...custom, width: 120, depth: 70 }), /バイス/)
})

test('Out-of-range sizes, invalid material, NaN and unsupported precision are rejected atomically', () => {
  const s = new Controller()
  const stock = s.stock
  s.toggleVise()
  for (const overrides of [
    { width: NaN },
    { depth: 0 },
    { height: 19.9 },
    { width: 240.1 },
    { depth: 141 },
    { height: 81 },
    { width: Infinity },
    { depth: 50.05 },
    { material: 'toString' },
  ]) {
    const spec = { ...custom, ...overrides } as Blank
    assert.ok(blankError(spec))
    assert.equal(s.replaceStock(spec), false)
    assert.throws(() => new Stock(spec), RangeError)
    assert.equal(s.stock, stock)
    assert.equal(s.viseOpen, true)
  }
})

test('Jaw contacts track depth and the fixed support, for both narrow and wide blanks', () => {
  for (const blank of [
    { ...custom, depth: 30, height: 20 },
    { ...custom, depth: 140, height: 80 },
  ]) {
    const stock = new Stock(blank)
    const z = VISE.grip - blank.height
    assert.equal(stock.sweep(point(0, 0, z + 0.1), point(0, 100, z + 0.1), 1, true), undefined)
    const hit = stock.sweep(point(0, 0, z - 0.1), point(0, 100, z - 0.1), 1, true)
    assert.match(hit!.reason, /バイス/)
    assert.ok(Math.abs(hit!.at * 100 - (blank.depth / 2 - 6)) < 0.0001)
    const bed = stock.sweep(point(), point(0, 0, -100), 1, true)
    assert.ok(Math.abs(bed!.at * 100 - blank.height) < 0.0001)
  }
})

test('Fractional dimensions keep edge samples and clipped mesh tiles within the allocated grid', () => {
  const parent = new Group()
  for (const blank of [
    custom,
    { ...custom, width: 40, depth: 30, height: 20 },
    { ...custom, width: 240, depth: 140, height: 80 },
  ]) {
    const stock = new Stock(blank)
    const { halfX, halfY, cols, rows } = stock
    assert.ok(stock.pitchX <= PITCH && stock.pitchY <= PITCH)
    assert.equal(stock.sample(halfX + 0.001, 0), undefined)
    assert.equal(stock.sample(-halfX, -halfY)!.z, 0)
    const view = stockMesh(parent, stock)
    view.update()
    assert.equal(view.surface.position.y, stock.top)
    stock.sweep(point(halfX, halfY, 1), point(halfX, halfY, -1), 1, true)
    assert.equal(stock.sample(halfX, halfY)!.z, -1)
    assert.ok(Math.abs(stock.removed - Math.PI * 9) < 1)
    view.update()
    const geometry = view.surface.geometry
    const index = geometry.getIndex()!
    const count = geometry.drawRange.count
    assert.ok(count > 0 && count <= index.count && count % 6 === 0)
    let area = 0
    for (let i = 0; i < count; i += 6) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2),
        d = index.getX(i + 5)
      assert.ok(a < b && b < c && c < cols * rows && b % cols > a % cols)
      area += ((b - a) * (d - a)) / cols
    }
    assert.equal(area, (cols - 1) * (rows - 1))
    let released = 0
    view.surface.geometry.addEventListener('dispose', () => {
      released++
    })
    view.dispose()
    assert.equal(released, 1)
    assert.equal(parent.children.length, 0)
  }
})

test('SETTING cannot select or trigger a fifth row', () => {
  const s = panel()
  s.press('SETTING')
  s.press('END')
  assert.equal(s.settingIndex, 3)
  s.press('ENTER')
  assert.equal(s.sound, true)
  s.toggleSetting(4)
  assert.equal(s.dialog, null)
  assert.deepEqual(s.stock.blank, DEFAULT_BLANK)
})

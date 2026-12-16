import * as T from 'three'
import type { Controller } from '../cnc/controller'
import { STOCK, TOOLS, clamp } from '../cnc/machine'
import { COLS, HALF_X, HALF_Y, PITCH } from '../cnc/stock'
import { metal } from './parts'

// Visual chips only. Geometry removal and volume measurements live in Stock.
export function chips(parent: T.Group) {
  const capacity = 120
  const strip = new T.TorusGeometry(0.84, 0.22, 4, 8, Math.PI * 1.44)
  const batch = new T.InstancedMesh(strip, metal(0xe1ebf5, 0.85, 0.26), capacity)
  batch.frustumCulled = false
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
  parent.add(batch)
  const particles = Array.from({ length: capacity }, () => ({
    x: 0,
    y: 0,
    z: 0,
    x0: 0,
    z0: 0,
    dx: 0,
    dy: 0,
    dz: 0,
    age: Infinity,
    size: 1,
    spin: 0,
  }))
  const obj = new T.Object3D()
  let next = 0,
    seen = 0,
    generation = -1
  return (s: Controller, dt: number) => {
    if (generation !== s.stock.generation) {
      generation = s.stock.generation
      seen = 0
      for (const chip of particles) chip.age = Infinity
    }
    const amount = s.stock.removed - seen
    seen = s.stock.removed
    if (amount > 0 && s.rpm && (s.running || s.jogDir)) {
      const p = s.physical
      for (let i = 0; i < clamp(Math.ceil(amount / 4), 1, 22); i++) {
        const chip = particles[next]
        next = (next + 1) % capacity
        const a = next * 2.4
        const r = TOOLS[s.modal.tool - 1].diameter * 0.5
        chip.x0 = chip.x = p.x + Math.cos(a) * r
        chip.y = STOCK.top + 0.2
        chip.z0 = chip.z = -p.y + Math.sin(a) * r
        chip.dx = 115 * Math.cos(a + 0.4) * s.modal.spindle
        chip.dy = 325 + 94 * Math.cos(a * 4)
        chip.dz = 130 * Math.sin(a + 0.4) * s.modal.spindle
        chip.age = -(next % 5) * 0.012
        chip.spin = next * 9.87
        chip.size = 1 + Math.sin(a * 23) * 0.38
      }
    }
    let count = 0
    for (const chip of particles) {
      if (chip.age > 2) continue
      if (s.powered && !s.emergency) {
        chip.age = chip.age <= 0 ? -chip.age + 0.002 : chip.age + dt
        const time = Math.min(chip.age, 0.125)
        const x = chip.x0 + chip.dx * time,
          z = chip.z0 + chip.dz * time
        const above = Math.abs(x) < HALF_X && Math.abs(z) < HALF_Y
        const cell = Math.round((HALF_Y - z) / PITCH) * COLS + Math.round((x + HALF_X) / PITCH)
        const floor = above ? STOCK.top + s.stock.heights[cell] : 118
        if (chip.y > floor + 0.09) {
          chip.x = x
          chip.z = z
          chip.y = Math.max(floor, STOCK.top + 0.2 + chip.dy * time - 4905 * time * time)
          chip.spin += time * 4.1
        }
      }
      obj.position.set(chip.x, chip.y + 0.4, chip.z)
      obj.rotation.set(Math.PI / 2 + 0.4 * Math.sin(chip.spin), chip.spin * 0.2, chip.spin)
      obj.scale.setScalar(chip.size * clamp((2 - chip.age) * 2, 0, 1))
      obj.updateMatrix()
      batch.setMatrixAt(count++, obj.matrix)
    }
    batch.count = count
    batch.visible = count > 0
    batch.instanceMatrix.needsUpdate = true
    return count > 0 && s.powered && !s.emergency
  }
}

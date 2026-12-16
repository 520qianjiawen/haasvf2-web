import * as T from 'three'
import { tip, TABLE_CENTER } from '../cnc/machine'
import type { Plan } from '../cnc/planner'

export function previewLines(parent: T.Group) {
  const paths = [0xd36a0b, 0x0089d8].map((color, i) => {
    const mat = new T.LineBasicMaterial({
      color,
      transparent: true,
      opacity: i ? 0.93 : 0.6,
      depthWrite: false,
      depthTest: false,
    })
    const line = new T.LineSegments(new T.BufferGeometry(), mat)
    line.position.y = 0.8
    line.renderOrder = 7
    line.frustumCulled = false
    parent.add(line)
    return line
  })
  let previous: Plan | null = null
  return (plan: Plan | null, visible: boolean) => {
    for (const line of paths) line.visible = !!plan && visible
    if (!visible || !plan || plan === previous) return
    previous = plan
    const coords: number[][] = [[], []]
    for (const b of plan.blocks)
      for (const s of b.segments) {
        if (s.kind !== 'feed' && s.kind !== 'rapid') continue
        for (const p of [s.from, s.to]) {
          const q = tip(p, s.tool, TABLE_CENTER)
          coords[Number(s.kind === 'feed')].push(q.x, q.z, -q.y)
        }
      }
    paths.forEach((line, i) => {
      line.geometry.dispose()
      line.geometry = new T.BufferGeometry()
      line.geometry.setAttribute('position', new T.Float32BufferAttribute(coords[i], 3))
    })
  }
}

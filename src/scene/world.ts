import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { enclosure } from './enclosure'
import { interior, table } from './table'
import { spindle } from './spindle'
import { studio } from './studio'
import { previewLines } from './toolpath'
import { chips } from './chips'
import { group, ring } from './parts'
import { VF2, TOOLS, clamp, type Point } from '../cnc/machine'
import type { MachineState } from './monitor'
import type { View } from '../cnc/types'
import type { Plan } from '../cnc/planner'
import { tr } from '../i18n'

export function createWorld(
  host: HTMLDivElement,
  s: MachineState,
  action: (name: string) => void,
  triad: SVGSVGElement,
  markers: SVGSVGElement,
  onProbe: (p: Point) => void,
) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  const gl = renderer.getContext() as WebGL2RenderingContext
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const software =
    !!ext && /swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
  const resolution = Math.min(software ? 1.25 : 2, window.devicePixelRatio || 1)
  renderer.setPixelRatio(resolution)
  let fence: WebGLSync | null = null
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.NeutralToneMapping
  renderer.toneMappingExposure = 1.03
  const canvas = renderer.domElement
  canvas.setAttribute('aria-label', tr('VF-2 3D ビュー', 'VF-2 3D 视图'))
  host.prepend(canvas)
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(30, 1, 2, 29000)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.dampingFactor = 0.14
  controls.maxPolarAngle = Math.PI * 0.492
  controls.minDistance = 44
  controls.maxDistance = 13400
  controls.zoomSpeed = 1.28
  controls.zoomToCursor = true
  controls.target.set(0, 1180, 0)
  const studioScene = studio(scene, renderer, software)
  const body = group(scene)
  const outer = enclosure(body)
  const inside = group(body)
  const auger = interior(inside)
  const work = table(inside, s.stock)
  const head = spindle(inside)
  const path = previewLines(work.slide)
  const updateChips = chips(work.slide)
  let drifting = false
  const indicator = ring(
    body,
    new T.MeshBasicMaterial({ color: 0xeb252e, depthTest: false, transparent: true }),
    1,
    0.085,
  )
  indicator.rotation.x = -Math.PI / 2
  indicator.renderOrder = 10

  let view: View = 'machine'
  let dirty = true,
    automated = true
  let transition = 0,
    elapsed = 0
  const fromPos = new T.Vector3(),
    fromTarget = new T.Vector3()
  let width = 0,
    height = 0
  let planned: Plan | null = null,
    trace = false
  const setDirty = () => {
    dirty = true
  }
  let renderedState = '',
    lastSource = ''
  const unsubscribe = s.subscribe(() => {
    const state = [
      s.machine.x,
      s.machine.y,
      s.machine.z,
      s.stock.generation,
      s.stock.revision,
      s.viseOpen,
      s.modal.tool,
      s.modal.spindle,
      s.modal.coolant,
      s.auger,
      s.door,
      s.powered,
      s.emergency,
      s.status,
      s.mode,
      s.display,
      s.light,
      s.line,
      s.fileName,
      s.input,
      s.cursor,
      s.wheel,
      s.rpm,
      s.feedOverride,
      s.spindleOverride,
      s.work.x,
      s.work.y,
      s.work.z,
    ].join()
    if (state !== renderedState || s.source !== lastSource) dirty = true
    lastSource = s.source
    renderedState = state
  })
  const axes = [new T.Vector3(1, 0, 0), new T.Vector3(0, 0, -1), new T.Vector3(0, 1, 0)]
  const arms = Array.from(triad.querySelectorAll('[data-axis]'))
  const q = new T.Quaternion(),
    dir = new T.Vector3()
  function orientation() {
    q.copy(camera.quaternion).invert()
    axes.forEach((axis, i) => {
      const v = dir.copy(axis).applyQuaternion(q)
      const factor = Math.min(58, 36 / Math.max(0.001, Math.hypot(v.x, v.y)))
      const x = factor * v.x,
        y = -factor * v.y
      const arm = arms[i]
      arm.firstElementChild!.setAttribute('x2', x.toFixed(2))
      arm.firstElementChild!.setAttribute('y2', y.toFixed(2))
      arm.lastElementChild!.setAttribute('transform', 'translate(' + x.toFixed(2) + ' ' + y.toFixed(2) + ')')
      arm.setAttribute('opacity', x * x + y * y < 50 ? '0' : '1')
    })
  }
  controls.addEventListener('change', setDirty)
  controls.addEventListener('start', () => {
    transition = 0
    automated = false
  })
  let lastIdle = 0
  const lastWork = new T.Vector3()

  function preset() {
    const p = s.physical
    const stockY = VF2.tableHeight + s.stock.top
    const offset = new T.Vector3()
    const target = new T.Vector3()
    let v, h
    if (view === 'machine') {
      offset.set(0.42, 0.246, 1)
      target.set(-21, 1145, 0)
      v = 2810
      h = 3030
    } else if (view === 'inside') {
      offset.set(0.46, 0.37, 1)
      target.set(0, 1067, 0)
      v = 905
      h = 1400
    } else if (view === 'tool') {
      offset.set(0.4, 0.51, 1)
      target.set(-p.x * 0.57, stockY + 23, p.y * 0.57)
      v = Math.max(240, 160 + s.stock.blank.height + (s.stock.blank.depth - 100) / 2)
      h = Math.max(322, s.stock.blank.width + 135)
    } else {
      offset.set(0, 1, 0.00001)
      target.set(-p.x, stockY, p.y)
      v = Math.max(186, s.stock.blank.depth + 86)
      h = Math.max(269, s.stock.blank.width + 96)
    }
    const margin = height < 420 ? 0.82 : 0.84
    const size = Math.max(v / margin, h / (camera.aspect * 0.936))
    const dist = size / (2 * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
    const pos = offset.normalize().multiplyScalar(dist).add(target)
    return { pos, target }
  }
  function setView(next: View, animate = true) {
    fromPos.copy(camera.position)
    fromTarget.copy(controls.target)
    view = next
    automated = true
    transition = animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.55 : 0
    elapsed = 0
    dirty = true
    lastWork.set(s.physical.x, 0, s.physical.y)
    outer.group.visible = view === 'machine'
    head.moving.visible = view !== 'top'
    indicator.visible = view === 'top'
    if (!transition) snapView(1)
  }
  function snapView(t: number) {
    const { pos, target } = preset()
    camera.position.lerpVectors(fromPos, pos, t)
    controls.target.lerpVectors(fromTarget, target, t)
    controls.update()
  }
  function resize() {
    width = host.clientWidth
    height = host.clientHeight
    if (!width || !height) return
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    renderer.setSize(width, height, false)
    if (automated) snapView(1)
    dirty = true
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  setView('machine', false)
  const hit = new T.Raycaster()
  let points: Point[] | null = null
  const pins = markers.querySelectorAll('g')
  const line = markers.querySelector('line')!
  function projectPins() {
    if (!points?.length) return
    for (const [i, p] of points.entries()) {
      const v = work.slide.localToWorld(new T.Vector3(p.x, s.stock.top + p.z, -p.y)).project(camera)
      const x = ((v.x + 1) * width) / 2,
        y = ((1 - v.y) * height) / 2
      pins[i].setAttribute('transform', 'translate(' + x + ' ' + y + ')')
      line.setAttribute('x' + (i + 1), String(x))
      line.setAttribute('y' + (i + 1), String(y))
    }
  }
  let down = [0, 0]
  function press(ev: PointerEvent) {
    down = [ev.clientX, ev.clientY]
  }
  function click(ev: MouseEvent) {
    if (Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) > 5) return
    const rect = canvas.getBoundingClientRect()
    hit.setFromCamera(
      new T.Vector2(((ev.clientX - rect.left) / width) * 2 - 1, 1 - ((ev.clientY - rect.top) / height) * 2),
      camera,
    )
    if (view === 'top' && points && !s.running && !s.jogDir) {
      const p = hit.intersectObject(work.surface)[0]?.point
      if (p) {
        const local = work.slide.worldToLocal(p)
        const value = s.stock.sample(local.x, -local.z)
        if (value) onProbe(value)
      }
      return
    }
    if (view !== 'machine') return
    const selection = hit.intersectObject(outer.group)[0]
    let obj: T.Object3D | null | undefined = selection?.object
    while (obj && !obj.userData.action) obj = obj.parent
    if (obj?.userData.action === 'panel') {
      const p = obj.worldToLocal(selection.point)
      if (p.z >= 0 && p.y < 0) return action('keypad')
    }
    if (obj) action(obj.userData.action)
  }
  canvas.addEventListener('pointerdown', press)
  canvas.addEventListener('click', click)
  function frame(dt: number) {
    if (!width || !height) return
    // Limit the GPU queue to a single outstanding frame. On a slow renderer this
    // leaves the event loop available for the stop button and controller clock.
    if (fence) {
      if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
        elapsed += dt
        return
      }
      gl.deleteSync(fence)
      fence = null
    }
    if (transition > 0) {
      elapsed += dt
      const t = T.MathUtils.smoothstep(elapsed, 0, transition)
      snapView(t)
      dirty = true
      if (t >= 1) transition = 0
    } else if (view === 'top' || view === 'tool') {
      const p = s.physical,
        k = view === 'top' ? 1 : 0.57
      const move = new T.Vector3((lastWork.x - p.x) * k, 0, (p.y - lastWork.z) * k)
      if (move.lengthSq()) {
        controls.target.add(move)
        camera.position.add(move)
        dirty = true
      }
    }
    lastWork.set(s.physical.x, 0, s.physical.y)
    controls.update()
    if (!dirty && !s.running && !s.jogDir) {
      if (!s.rpm && !s.modal.coolant && !s.auger && !drifting) return
      if (software && performance.now() - lastIdle < 650) return
    }
    const interval = Math.min(1, (performance.now() - lastIdle) / 1000)
    lastIdle = performance.now()
    dirty = false
    // Keep the depth buffer precise enough for decals even in the full view.
    camera.near = clamp(controls.getDistance() * 0.022, 0.5, 160)
    camera.updateProjectionMatrix()
    orientation()
    for (const l of studioScene.lights) l.visible = s.light && s.powered
    indicator.visible = view === 'top' && !points && !!s.modal.tool
    indicator.position.y = VF2.tableHeight + s.stock.top + 1
    indicator.scale.setScalar((TOOLS[s.modal.tool - 1]?.diameter ?? 12) * 0.5)
    outer.update(s)
    work.update(s)
    drifting = updateChips(s, interval)
    head.update(s, dt)
    auger.rotation.x += s.auger * dt * 2.5
    path(s.plan ?? planned, trace)
    if (software) {
      const moving = s.running || !!s.jogDir || transition > 0
      const ratio = moving ? Math.min(resolution, Math.max(0.51, 465 / Math.max(width, height))) : resolution
      if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio)
      renderer.shadowMap.enabled = view === 'machine' || view === 'inside'
    }
    renderer.render(scene, camera)
    projectPins()
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
  }
  frame(0)
  return {
    frame,
    setView,
    measure(p: Point[] | null) {
      points = p
      dirty = true
    },
    setPath(plan: Plan | null, on: boolean) {
      planned = plan
      trace = on
      dirty = true
    },
    zoom(delta: number) {
      automated = false
      transition = 0
      const d = camera.position.clone().sub(controls.target)
      camera.position
        .copy(controls.target)
        .add(d.setLength(clamp(d.length() * delta, controls.minDistance, controls.maxDistance)))
      controls.update()
      dirty = true
    },
    dispose() {
      if (fence) gl.deleteSync(fence)
      unsubscribe()
      observer.disconnect()
      controls.dispose()
      canvas.removeEventListener('pointerdown', press)
      canvas.removeEventListener('click', click)
      scene.traverse((obj) => {
        if (obj instanceof T.Mesh || obj instanceof T.Points || obj instanceof T.Line) {
          obj.geometry.dispose()
          obj.material.map?.dispose()
          obj.material.dispose()
        }
      })
      studioScene.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}
export type World = ReturnType<typeof createWorld>

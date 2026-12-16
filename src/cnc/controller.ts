import {
  AXES,
  clamp,
  DEFAULT_BLANK,
  DEFAULT_POS,
  initialModal,
  initialOffsets,
  JOG_FEEDS,
  point,
  STEPS,
  subtract,
  tip,
  VF2,
  workOrigin,
  type Axis,
  type Blank,
  type Modal,
  type Point,
} from './machine'
import { planProgram, ProgramError, type Plan, type Segment } from './planner'
import { blankError, setupCollision, Stock } from './stock'
import type { Mode, Status, Handle, Display } from './types'

const HOLD = {
  feed: '送り一時停止',
  block: 'シングルブロック停止',
  optional: 'M01 選択停止',
  pause: 'M00 プログラム停止',
  hidden: '画面を離れたため停止',
  door: 'ドア開放で停止',
}

export const STATUS: Record<Status, string> = {
  ready: '待機中',
  run: '運転中',
  hold: '一時停止',
  complete: '加工完了',
  alarm: 'アラーム',
  off: '電源オフ',
  estop: '非常停止',
  unhomed: '原点復帰待ち',
}

export class Controller {
  status: Status = 'ready'
  mode: Mode = 'MEM'
  display: Display = 'program'
  powered = true
  emergency = false
  homed = true
  doorOpen = false
  door = 0
  modal = initialModal()
  machine = { ...DEFAULT_POS }
  offsets = initialOffsets()
  stock = new Stock()
  viseOpen = false
  operatorZero = { ...DEFAULT_POS }
  axis: Axis = 'x'
  step = 2
  handle: Handle = 'axis'
  wheel = 0
  jogLock = false
  jogDir = 0
  private jogDelay = 0
  feedOverride = 100
  spindleOverride = 100
  rapidOverride = 100
  singleBlock = false
  blockDelete = false
  optionalStop = false
  speed = 1
  auger = 0
  light = true
  autoCamera = true
  elapsed = 0
  lastTime = 0
  parts = 0
  alarm = ''
  alarmLine: number | null = null
  history: { message: string; time: string }[] = []
  holdReason = ''
  notice = ''
  noticeUntil = 0
  plan: Plan | null = null
  blockIndex = 0
  segmentIndex = 0
  fraction = 0
  nominalElapsed = 0
  runKind: 'program' | 'mdi' | 'home' | 'atc' | 'graphics' = 'program'
  graphicsPos = point()
  private blockStarted = false
  private doorSpindle: Modal['spindle'] | null = null
  private returnHomed = false
  private pendingCoolant = false
  private coolantOverride: boolean | null = null
  private readonly listeners = new Set<() => void>()
  private version = 0
  private lastTickUpdate = 0

  snapshot = () => this.version
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  changed = () => {
    this.version++
    for (const fn of this.listeners) fn()
  }

  get active() {
    return this.status === 'run' || this.status === 'hold'
  }
  get running() {
    return this.status === 'run'
  }
  get ok() {
    return this.powered && !this.emergency && !this.alarm && this.homed
  }
  get block() {
    return this.plan?.blocks[this.blockIndex]
  }
  get segment() {
    return this.block?.segments[this.segmentIndex]
  }
  get isGraphics() {
    return this.runKind === 'graphics' && this.active
  }
  get toolChange() {
    return !this.isGraphics && this.segment?.kind === 'atc' ? this.fraction : 0
  }
  get line() {
    return this.alarmLine ?? this.block?.line ?? 0
  }
  get rpm() {
    return this.modal.spindle
      ? Math.min(VF2.maxRpm, Math.round((this.modal.rpm * this.spindleOverride) / 100))
      : 0
  }
  get feed() {
    if (this.jogDir) return JOG_FEEDS[this.step]
    if (!this.running || this.isGraphics) return 0
    return this.segment?.kind === 'feed'
      ? Math.min(VF2.maxFeed, (this.modal.feed * this.feedOverride) / 100)
      : this.segment?.kind === 'rapid'
        ? (VF2.rapid * this.rapidOverride) / 100
        : 0
  }
  get work() {
    return subtract(this.machine, workOrigin(this.offsets, this.modal))
  }
  get physical() {
    return tip(this.machine, this.modal.tool, this.stock.origin)
  }
  get toGo() {
    const target = this.block?.arc ? this.block.segments.at(-1) : this.segment
    return this.active && target
      ? subtract(target.to, this.isGraphics ? this.graphicsPos : this.machine)
      : point()
  }
  get progress() {
    if (this.status === 'complete') return 1
    if (!this.plan) return 0
    return clamp(
      this.plan.seconds ? this.nominalElapsed / this.plan.seconds : this.blockIndex / this.plan.blocks.length,
      0,
      1,
    )
  }
  get statusText() {
    if (this.running) {
      if (this.runKind === 'home') return '原点復帰中'
      if (this.isGraphics) return '軌跡確認中'
      if (this.segment?.kind === 'atc') return '工具交換中'
    }
    if (this.jogDir) return 'ジョグ中'
    if (!this.active && this.ok && this.viseOpen) return 'バイス開放'
    if (!this.active && this.ok && this.doorOpen) return 'ドア開放'
    if (!this.active && this.ok && this.modal.spindle) return '主軸回転中'
    return STATUS[this.status]
  }
  get message() {
    if (this.emergency) return '非常停止中 · ボタンを解除し RESET'
    if (!this.powered) return 'POWER ON で電源を入れます'
    if (this.alarm) return this.alarm
    if (this.notice) return this.notice
    if (this.status === 'hold') return this.holdReason
    if (this.viseOpen && !this.active) return '「段取り」でバイスを閉じてください'
    if (this.status === 'unhomed') return 'POWER UP で原点復帰'
    return ''
  }
  inform(message: string) {
    this.notice = message
    this.noticeUntil = Date.now() + 3000
    this.changed()
    return false
  }
  private stopOutputs() {
    this.modal.spindle = 0
    this.modal.coolant = false
    this.auger = 0
    this.stock.cutting = false
    this.jogDir = 0
    this.jogLock = false
    this.doorSpindle = null
    this.coolantOverride = null
  }
  private clearRun() {
    this.plan = null
    this.blockIndex = this.segmentIndex = this.fraction = this.nominalElapsed = 0
    this.blockStarted = false
    this.holdReason = ''
    this.notice = ''
    this.alarmLine = null
  }
  fault(message: string, line: number | null = null) {
    this.stopOutputs()
    this.clearRun()
    this.status = 'alarm'
    this.alarm = message
    this.alarmLine = line
    this.history.unshift({ message, time: new Date().toLocaleTimeString('ja-JP', { hour12: false }) })
    this.history.length = Math.min(30, this.history.length)
    this.display = 'alarms'
    this.changed()
    return false
  }
  reset() {
    if (!this.powered || this.emergency) return false
    this.stopOutputs()
    this.clearRun()
    this.status = this.homed ? 'ready' : 'unhomed'
    this.alarm = ''
    this.elapsed = 0
    this.modal = {
      ...initialModal(),
      tool: this.modal.tool,
      h: this.modal.h,
      selected: this.modal.selected,
      wcs: this.modal.wcs,
    }
    this.feedOverride = this.spindleOverride = this.rapidOverride = 100
    this.handle = 'axis'
    if (this.display === 'alarms' || this.display === 'graphics') this.display = 'program'
    this.changed()
    return true
  }
  // Validate again on each action. The dialog can be opened even when
  // changing the setup is blocked, so it can explain what is preventing it.
  setupBlock(blank: Blank = this.stock.blank) {
    if (this.emergency) return '非常停止中です。解除して RESET を押してください。'
    if (!this.powered) return '電源がオフです。POWER ON を押してください。'
    if (this.alarm) return 'アラーム中です。内容を確認して RESET を押してください。'
    if (this.active)
      return (this.running ? '運転中' : '一時停止中') + 'です。運転を終了するか、RESET で中止してください。'
    if (this.jogDir || this.jogLock) return 'ジョグを停止してください。'
    if (this.modal.spindle || this.modal.coolant || this.auger)
      return '主軸・クーラント・チップコンベアを停止してください。'
    const error = blankError(blank)
    if (error) return error
    const collision = setupCollision(this.machine, this.modal.tool, this.stock.blank, blank)
    if (!collision) return ''
    const close = this.viseOpen ? '「バイスを閉じる」で固定してから、' : ''
    return (
      collision +
      close +
      (this.homed ? 'HANDLE JOG の +Z で工具を上げてください。' : 'POWER UP で原点復帰してください。')
    )
  }
  toggleVise() {
    const reason = this.setupBlock()
    if (reason) return this.inform(reason)
    this.viseOpen = !this.viseOpen
    this.notice = ''
    this.changed()
    return true
  }
  replaceStock(blank: Blank) {
    const reason = this.setupBlock(blank)
    if (reason) return this.inform(reason)
    if (!this.viseOpen) return this.inform('先にバイスを開いてください')
    this.stock = new Stock(blank, this.stock.generation + 1)
    this.viseOpen = false
    this.clearRun()
    this.elapsed = 0
    this.status = this.homed ? 'ready' : 'unhomed'
    this.changed()
    return true
  }
  // Explicit simulator action, separate from the pendant RESET key. It must
  // not bypass the E-stop, a powered-off controller or a suspended program.
  protected restoreSetup() {
    if (this.active || this.emergency || !this.powered) return false
    this.reset()
    this.homed = true
    this.status = 'ready'
    this.modal = initialModal()
    this.machine = { ...DEFAULT_POS }
    this.operatorZero = { ...DEFAULT_POS }
    this.offsets = initialOffsets()
    this.stock = new Stock(DEFAULT_BLANK, this.stock.generation + 1)
    this.viseOpen = false
    this.singleBlock = this.blockDelete = this.optionalStop = false
    this.doorOpen = false
    this.door = this.wheel = 0
    this.step = 2
    this.axis = 'x'
    this.parts = this.lastTime = 0
    this.runKind = 'program'
    return true
  }
  power(on: boolean) {
    if (on === this.powered) return
    this.stopOutputs()
    this.clearRun()
    this.homed = false
    this.powered = on
    this.status = !on ? 'off' : this.emergency ? 'estop' : 'unhomed'
    this.alarm = ''
    this.display = on ? 'position' : 'program'
    this.mode = 'MEM'
    if (on && !this.emergency) this.reset()
    this.changed()
  }
  eStop(pressed = true) {
    if (pressed === this.emergency) return
    this.stopOutputs()
    this.clearRun()
    this.emergency = pressed
    if (!pressed && this.powered) return this.fault('非常停止を解除しました。RESET を押してください')
    this.status = this.powered ? 'estop' : 'off'
    this.changed()
  }
  toggleDoor() {
    this.doorOpen = !this.doorOpen
    this.jogDir = 0
    this.jogLock = false
    if (this.doorOpen) {
      if (this.running && !this.isGraphics) this.hold('door')
      if (this.active && this.doorSpindle === null) {
        this.doorSpindle = this.modal.spindle
        this.pendingCoolant = this.modal.coolant
      }
      this.modal.spindle = 0
      this.modal.coolant = false
      this.auger = 0
    }
    this.changed()
  }
  hold(reason: keyof typeof HOLD = 'feed') {
    this.jogDir = 0
    this.jogLock = false
    this.stock.cutting = false
    if (this.running) {
      this.status = 'hold'
      this.holdReason = HOLD[reason]
      this.notice = ''
    }
    this.changed()
  }
  private canMove(graphics = false, home = false) {
    if (!this.powered || this.emergency || this.alarm) return false
    if (!graphics && this.viseOpen) return this.inform('「段取り」でバイスを閉じてください')
    if (!home && !this.homed) return this.inform('POWER UP で原点復帰してください')
    if (!graphics && (this.doorOpen || this.door > 0)) return this.inform('ドアを閉じてください')
    return true
  }
  private begin(plan: Plan, kind: Controller['runKind']) {
    this.clearRun()
    this.runKind = kind
    this.plan = plan
    this.jogDir = 0
    this.jogLock = false
    this.status = 'run'
    this.elapsed = 0
    this.graphicsPos = { ...this.machine }
    this.coolantOverride = null
    this.changed()
    return true
  }
  start(source: string, graphics = false) {
    if (this.running) return false
    if (this.status === 'hold') {
      if (!this.canMove(this.isGraphics, this.runKind === 'home')) return false
      if (this.doorSpindle !== null) {
        this.modal.spindle = this.doorSpindle
        this.modal.coolant = this.pendingCoolant
        this.doorSpindle = null
      }
      this.status = 'run'
      this.notice = ''
      this.changed()
      return true
    }
    if (!this.canMove(graphics)) return false
    if (!graphics && this.mode !== 'MEM' && this.mode !== 'MDI')
      return this.inform('MEMORY または MDI で実行してください')
    try {
      return this.begin(
        planProgram(source, this),
        graphics ? 'graphics' : this.mode === 'MDI' ? 'mdi' : 'program',
      )
    } catch (e) {
      if (e instanceof ProgramError) return this.fault('L' + (e.line + 1) + ' · ' + e.message, e.line)
      throw e
    }
  }
  home(axis?: Axis, initialize = false) {
    if (this.active || !this.canMove(false, true)) return false
    this.stopOutputs()
    this.returnHomed = !axis || this.homed
    this.mode = initialize ? 'MEM' : 'ZERO'
    this.display = 'position'
    const source = axis
      ? 'G90 G80 G00 G53 ' + axis.toUpperCase() + '0.'
      : 'G90 G80 G53 G00 Z0.\nG53 G00 X0. Y0.'
    return this.begin(planProgram(source, this), 'home')
  }
  changeTool(index: number) {
    if (this.active || !this.canMove()) return false
    if (index < 1 || index > VF2.pockets || !Number.isInteger(index))
      return this.inform('T1〜T20 を選択してください')
    if (index === this.modal.tool) return this.inform('T' + index + ' は装着済みです')
    this.stopOutputs()
    return this.begin(planProgram('T' + index + ' M06', this), 'atc')
  }
  manualSpindle(direction: Modal['spindle'], rpm = this.modal.rpm || 1000) {
    if (this.active) return this.inform('運転を終了するには RESET を押してください')
    if (direction && !this.canMove()) return false
    if (direction && !this.modal.tool) return this.inform('工具を装着してください')
    if (direction && (!(rpm > 0) || rpm > VF2.maxRpm)) return this.inform('回転数は 1〜8100 rpm です')
    if (direction) this.modal.rpm = rpm
    this.modal.spindle = direction
    this.changed()
    return true
  }
  toggleCoolant() {
    if (!this.canMove() || this.toolChange || this.isGraphics) return
    this.modal.coolant = !this.modal.coolant
    if (this.active) this.coolantOverride = this.modal.coolant
    this.changed()
  }
  selectAxis(axis: Axis, direction: number) {
    if (this.mode !== 'JOG' || this.active) return this.inform('HANDLE JOG を選択してください')
    this.axis = axis
    this.handle = 'axis'
    if (!this.canMove()) return false
    this.jogDir = direction
    this.jogDelay = this.jogLock ? 0 : 0.23
    const result = this.jog(STEPS[this.step] * direction)
    this.changed()
    return result
  }
  releaseAxis() {
    if (this.jogLock) return
    this.jogDir = 0
    this.stock.cutting = false
    this.changed()
  }
  jog(delta: number) {
    if (this.mode !== 'JOG' || this.active || !this.canMove()) return false
    const a = this.axis
    const value = this.machine[a] + delta
    const end = clamp(value, -VF2.travel[a], 0)
    const result = this.travel({ ...this.machine, [a]: end }, true)
    if (value !== end) {
      this.jogDir = 0
      this.jogLock = false
      this.inform(a.toUpperCase() + ' 軸の移動限界です')
    }
    return result
  }
  spin(steps: number) {
    if (!this.powered || this.emergency) return
    this.wheel += steps
    if (this.handle === 'feed') this.feedOverride = clamp(this.feedOverride + steps, 1, 200)
    else if (this.handle === 'spindle') this.spindleOverride = clamp(this.spindleOverride + steps, 1, 150)
    else if (this.handle === 'axis' && this.mode === 'JOG') this.jog(steps * STEPS[this.step])
    this.changed()
  }
  private travel(to: Point, feed: boolean) {
    const result = this.stock.sweep(
      this.physical,
      tip(to, this.modal.tool, this.stock.origin),
      this.modal.tool,
      feed && !!this.rpm,
    )
    if (result) {
      for (const a of AXES) this.machine[a] += (to[a] - this.machine[a]) * result.at
      return this.fault(
        result.reason + (feed ? ' · 工具と主軸を確認' : ' · 早送りを確認'),
        this.block?.line ?? null,
      )
    }
    this.machine = { ...to }
    return true
  }
  private enterBlock() {
    const b = this.block!
    if (!this.isGraphics) {
      const toolChange = b.segments.some((s) => s.kind === 'atc')
      const { tool, h } = this.modal
      if (b.m === 6 || b.m === 8 || b.m === 9) this.coolantOverride = null
      this.modal = { ...b.modal, coolant: this.coolantOverride ?? b.modal.coolant }
      if (toolChange) Object.assign(this.modal, { tool, h })
    }
    this.blockStarted = true
  }
  private finishBlock() {
    const stop = this.block!.stop
    this.blockStarted = false
    this.segmentIndex = 0
    this.fraction = 0
    this.stock.cutting = false
    if (stop === 'end' || this.blockIndex + 1 === this.plan!.blocks.length) {
      if (this.runKind === 'home') this.homed = this.returnHomed
      if (this.runKind === 'program' || (this.runKind === 'mdi' && stop === 'end')) {
        this.stopOutputs()
        this.modal.cycle = undefined
        this.lastTime = this.elapsed
        if (this.runKind === 'program' && stop === 'end') this.parts++
      }
      this.status = !this.homed ? 'unhomed' : this.runKind === 'program' ? 'complete' : 'ready'
      if (this.runKind !== 'program') this.clearRun()
      return
    }
    this.blockIndex++
    if (this.runKind === 'program' || this.runKind === 'mdi' || this.isGraphics) {
      if (stop === 'pause' || (stop === 'optional' && this.optionalStop)) {
        if (!this.isGraphics) {
          this.modal.spindle = 0
          this.modal.coolant = false
          this.coolantOverride = null
        }
        this.hold(stop)
      } else if (this.singleBlock) this.hold('block')
    }
  }
  private advance(segment: Segment, dt: number) {
    const rate =
      segment.kind === 'rapid'
        ? this.rapidOverride / 100
        : segment.kind === 'feed'
          ? Math.min(this.feedOverride / 100, VF2.maxFeed / this.block!.modal.feed)
          : 1
    const duration = segment.seconds / rate
    const used = Math.min(dt, (1 - this.fraction) * duration)
    this.nominalElapsed += used * rate
    this.elapsed += used
    this.fraction = Math.min(1, this.fraction + used / duration)
    const done = this.fraction >= 1 - 1e-9
    if (segment.kind === 'feed' || segment.kind === 'rapid') {
      const pos = { ...segment.to }
      if (!done)
        for (const a of AXES) pos[a] = segment.from[a] + (segment.to[a] - segment.from[a]) * this.fraction
      if (this.isGraphics) this.graphicsPos = pos
      else if (!this.travel(pos, segment.kind === 'feed')) return 0
    }
    if (done) {
      if (!this.isGraphics && segment.kind === 'atc') this.modal.tool = this.modal.h = segment.tool
      this.segmentIndex++
      this.fraction = 0
    }
    return used
  }
  // Advance the simulation clock. The caller supplies real time, excluding hidden tabs.
  tick(seconds: number) {
    let dirty = false
    if (this.notice && Date.now() > this.noticeUntil) {
      this.notice = ''
      dirty = true
    }
    if (this.door !== Number(this.doorOpen)) {
      this.door = clamp(this.door + (this.doorOpen ? 1 : -1) * seconds * 1.65, 0, 1)
      dirty = true
    }
    if (this.jogDir) {
      // One pulse immediately, then continuous feed only after a held key.
      const held = Math.max(0, seconds - this.jogDelay)
      this.jogDelay = Math.max(0, this.jogDelay - seconds)
      if (held) this.jog((this.jogDir * JOG_FEEDS[this.step] * Math.min(held, 0.12)) / 60)
      dirty = true
    }
    if (this.running) {
      let dt = seconds * this.speed
      // A bounded batch also handles long sequences of non-motion commands.
      for (let i = 0; i < 4000 && dt > 0 && this.running; i++) {
        if (!this.blockStarted) this.enterBlock()
        if (this.segment) dt -= this.advance(this.segment, dt)
        if (this.running && !this.segment) this.finishBlock()
      }
      dirty = true
    }
    if (dirty && (!this.running || performance.now() - this.lastTickUpdate > 45)) {
      this.lastTickUpdate = performance.now()
      this.changed()
    }
  }
}

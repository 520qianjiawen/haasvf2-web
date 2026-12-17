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
import { getLocale, onLocaleChange, tr } from '../i18n'

const HOLD = {
  feed: () => tr('送り一時停止', '进给暂停'),
  block: () => tr('シングルブロック停止', '单段停止'),
  optional: () => tr('M01 選択停止', 'M01 选择性停止'),
  pause: () => tr('M00 プログラム停止', 'M00 程序停止'),
  hidden: () => tr('画面を離れたため停止', '切换页面已暂停'),
  door: () => tr('ドア開放で停止', '防护门打开已停止'),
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
const statusLabel = (s: Status) =>
  ({
    ready: tr('待機中', '待机中'),
    run: tr('運転中', '运行中'),
    hold: tr('一時停止', '已暂停'),
    complete: tr('加工完了', '加工完成'),
    alarm: tr('アラーム', '报警'),
    off: tr('電源オフ', '已关机'),
    estop: tr('非常停止', '急停'),
    unhomed: tr('原点復帰待ち', '待回零'),
  })[s]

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

  constructor() {
    onLocaleChange(() => this.changed())
  }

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
      if (this.runKind === 'home') return tr('原点復帰中', '回零中')
      if (this.isGraphics) return tr('軌跡確認中', '路径预览中')
      if (this.segment?.kind === 'atc') return tr('工具交換中', '换刀中')
    }
    if (this.jogDir) return tr('ジョグ中', '点动中')
    if (!this.active && this.ok && this.viseOpen) return tr('バイス開放', '台虎钳已打开')
    if (!this.active && this.ok && this.doorOpen) return tr('ドア開放', '防护门已打开')
    if (!this.active && this.ok && this.modal.spindle) return tr('主軸回転中', '主轴旋转中')
    return statusLabel(this.status)
  }
  get message() {
    if (this.emergency) return tr('非常停止中 · ボタンを解除し RESET', '急停中 · 请解除急停并按 RESET')
    if (!this.powered) return tr('POWER ON で電源を入れます', '按 POWER ON 开启电源')
    if (this.alarm) return this.alarm
    if (this.notice) return this.notice
    if (this.status === 'hold') return this.holdReason
    if (this.viseOpen && !this.active) return tr('「段取り」でバイスを閉じてください', '请在「装夹」中关闭台虎钳')
    if (this.status === 'unhomed') return tr('POWER UP で原点復帰', '按 POWER UP 执行回零')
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
    this.history.unshift({ message, time: new Date().toLocaleTimeString(getLocale(), { hour12: false }) })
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
    if (this.emergency) return tr('非常停止中です。解除して RESET を押してください。', '处于急停状态。请解除急停并按 RESET。')
    if (!this.powered) return tr('電源がオフです。POWER ON を押してください。', '电源已关闭。请按 POWER ON。')
    if (this.alarm) return tr('アラーム中です。内容を確認して RESET を押してください。', '处于报警状态。请查看原因并按 RESET。')
    if (this.active)
      return this.running
        ? tr('運転中です。運転を終了するか、RESET で中止してください。', '正在运行。请等待完成或按 RESET 中止。')
        : tr('一時停止中です。運転を終了するか、RESET で中止してください。', '已暂停。请完成运行或按 RESET 中止。')
    if (this.jogDir || this.jogLock) return tr('ジョグを停止してください。', '请停止点动。')
    if (this.modal.spindle || this.modal.coolant || this.auger)
      return tr('主軸・クーラント・チップコンベアを停止してください。', '请停止主轴、冷却液和排屑器。')
    const error = blankError(blank)
    if (error) return error
    const collision = setupCollision(this.machine, this.modal.tool, this.stock.blank, blank)
    if (!collision) return ''
    const close = this.viseOpen ? tr('「バイスを閉じる」で固定してから、', '请先点击「关闭台虎钳」夹紧后，') : ''
    return (
      collision +
      close +
      (this.homed
        ? tr('HANDLE JOG の +Z で工具を上げてください。', '使用 HANDLE JOG 的 +Z 抬高刀具。')
        : tr('POWER UP で原点復帰してください。', '按 POWER UP 执行回零。'))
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
    if (!this.viseOpen) return this.inform(tr('先にバイスを開いてください', '请先打开台虎钳'))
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
    if (!pressed && this.powered)
      return this.fault(tr('非常停止を解除しました。RESET を押してください', '已解除急停，请按 RESET'))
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
      this.holdReason = HOLD[reason]()
      this.notice = ''
    }
    this.changed()
  }
  private canMove(graphics = false, home = false) {
    if (!this.powered || this.emergency || this.alarm) return false
    if (!graphics && this.viseOpen) return this.inform(tr('「段取り」でバイスを閉じてください', '请在「装夹」中关闭台虎钳'))
    if (!home && !this.homed) return this.inform(tr('POWER UP で原点復帰してください', '请按 POWER UP 执行回零'))
    if (!graphics && (this.doorOpen || this.door > 0)) return this.inform(tr('ドアを閉じてください', '请关闭防护门'))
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
      return this.inform(tr('MEMORY または MDI で実行してください', '请在 MEMORY 或 MDI 模式下执行'))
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
      return this.inform(tr('T1〜T20 を選択してください', '请选择 T1–T20'))
    if (index === this.modal.tool)
      return this.inform('T' + index + tr(' は装着済みです', ' 已安装'))
    this.stopOutputs()
    return this.begin(planProgram('T' + index + ' M06', this), 'atc')
  }
  manualSpindle(direction: Modal['spindle'], rpm = this.modal.rpm || 1000) {
    if (this.active) return this.inform(tr('運転を終了するには RESET を押してください', '请按 RESET 结束运行'))
    if (direction && !this.canMove()) return false
    if (direction && !this.modal.tool) return this.inform(tr('工具を装着してください', '请先安装刀具'))
    if (direction && (!(rpm > 0) || rpm > VF2.maxRpm))
      return this.inform(tr('回転数は 1〜8100 rpm です', '转速范围为 1–8100 rpm'))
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
    if (this.mode !== 'JOG' || this.active)
      return this.inform(tr('HANDLE JOG を選択してください', '请选择 HANDLE JOG'))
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
      this.inform(a.toUpperCase() + tr(' 軸の移動限界です', ' 轴已到达行程极限'))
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
        result.reason + (feed ? tr(' · 工具と主軸を確認', ' · 请检查刀具与主轴') : tr(' · 早送りを確認', ' · 请检查快速移动')),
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

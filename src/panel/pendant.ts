import { Controller } from '../cnc/controller'
import { AXES, VF2, clamp, toolLength, type Axis, type ToolOffset } from '../cnc/machine'
import { MAX_CHARS, planProgram, type Plan } from '../cnc/planner'
import type { NCProgram } from '../cnc/programs'
import type { Dialog, Display, Mode, View } from '../cnc/types'
import { modes, shifted } from './keys'
import { tr } from '../i18n'

const storageKey = 'vf2-programs-v1'
export const offsetFields = ['length', 'wear', 'diameter', 'diaWear'] as const
const displayMap: Record<string, Display> = {
  PROGRAM: 'program',
  POSITION: 'position',
  OFFSET: 'offset',
  'CURRENT COMMANDS': 'current',
  ALARMS: 'alarms',
  DIAGNOSTIC: 'diagnostic',
  SETTING: 'setting',
  GRAPHICS: 'graphics',
}
function readFiles(): NCProgram[] {
  if (typeof window === 'undefined') return []
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || '[]')
    if (Array.isArray(value))
      return value.filter(
        (item) =>
          typeof item?.name === 'string' && typeof item?.text === 'string' && item.text.length <= MAX_CHARS,
      )
  } catch {
    /* local storage may be unavailable in private browsing */
  }
  return []
}
export class Pendant extends Controller {
  library: NCProgram[]
  index = 0
  listIndex = 0
  mdi = ''
  input = ''
  shift = false
  cursor = 0
  offsetTab: 'tool' | 'work' = 'tool'
  row = 0
  column = 0
  posTab = 0
  settingIndex = 0
  dialog: Dialog = null
  returnDialog: Dialog = null
  view: View = 'machine'
  viewId = 0
  showPath = false
  sound = false
  hidePanel = false
  showControls = true
  tempFile: NCProgram | null = null
  private follow = false
  private back: Display = 'position'
  private undoStack: { text: string; cursor: number }[] = []
  private cache: { key: string; text: string; plan: Plan | null } | null = null

  constructor(public readonly samples: NCProgram[]) {
    super()
    this.library = [...samples.map((p) => ({ ...p })), ...readFiles()]
  }
  get current() {
    return this.library[this.index]
  }
  get source() {
    return this.mode === 'MDI' ? this.mdi : this.current.text
  }
  get fileName() {
    return this.mode === 'MDI' ? 'MDI' : this.current.name
  }
  get lines() {
    return this.source.split('\n')
  }
  get preview() {
    if (this.plan && (this.active || this.status === 'complete')) return this.plan
    if (this.jogDir) return this.cache?.plan ?? null
    const text = this.source
    const key = JSON.stringify([this.machine, this.modal, this.offsets, this.blockDelete])
    if (!this.cache || this.cache.key !== key || this.cache.text !== text) {
      let plan: Plan | null = null
      try {
        plan = planProgram(text, this)
      } catch {
        /* Report errors on check/start. */
      }
      this.cache = { key, text, plan }
    }
    return this.cache.plan
  }
  private persist() {
    if (typeof window === 'undefined') return
    try {
      localStorage.setItem(storageKey, JSON.stringify(this.library.slice(this.samples.length)))
    } catch {
      this.inform(tr('ブラウザに保存できないため、このセッションのみ有効です', '无法保存到浏览器，仅在当前会话有效'))
    }
  }
  setView(view: View) {
    this.follow = false
    this.view = view
    this.viewId++
    this.changed()
  }
  override tick(dt: number) {
    super.tick(dt)
    if (!this.active) this.follow = false
    if (this.follow && this.autoCamera && this.running && this.speed <= 10) {
      const next = this.physical.z > 137 || this.segment?.kind === 'atc' ? 'inside' : 'tool'
      if (next !== this.view) {
        this.view = next
        this.viewId++
        this.changed()
      }
    }
  }
  open(dialog: Dialog) {
    this.cancelJog()
    if (dialog && dialog !== 'screen' && dialog !== 'keypad' && this.running) this.hold()
    this.dialog = dialog
    this.changed()
  }
  close() {
    this.cancelJog()
    this.tempFile = null
    this.dialog = this.returnDialog
    this.returnDialog = null
    this.changed()
  }
  cancelJog() {
    if (!this.jogLock && !this.jogDir) return
    this.jogLock = false
    this.releaseAxis()
  }
  get locked() {
    if (this.active) return !this.inform(tr('運転終了後または RESET 後に操作してください', '请在运行结束或按 RESET 后操作'))
    return false
  }
  setMode(mode: Mode) {
    if (this.locked) return
    if (this.status === 'complete') this.reset()
    this.jogDir = 0
    this.jogLock = false
    this.handle = 'axis'
    this.mode = mode
    this.cursor = mode === 'MDI' ? Math.max(0, this.lines.length - 1) : 0
    this.input = ''
    this.undoStack = []
    this.back = this.display
    this.display = mode === 'LIST' ? 'list' : mode === 'ZERO' || mode === 'JOG' ? 'position' : 'program'
    if (mode === 'LIST') this.listIndex = this.index
    this.changed()
  }
  select(index: number) {
    if (this.locked || !this.library[index]) return
    this.index = this.listIndex = index
    this.setMode('MEM')
    this.close()
  }
  saveEdited(text: string) {
    this.current.text = text
    this.persist()
  }
  addFile(file: NCProgram) {
    if (this.locked) return
    let name = file.name.trim() || 'O00001.nc'
    if (!/\.(nc|tap|gcode|txt|cnc|ngc)$/i.test(name)) name += '.nc'
    const unique = name
    for (let i = 2; this.library.some((p) => p.name === name); i++)
      name = unique.replace(/\.[^.]+$/, ' (' + i + ')$&')
    this.library.push({ name, text: file.text })
    this.persist()
    this.select(this.library.length - 1)
  }
  erase() {
    if (this.locked) return
    if (this.mode === 'MDI') {
      this.mdi = ''
      this.cursor = 0
      this.input = ''
      this.close()
      return
    }
    if (this.listIndex < this.samples.length) return this.inform(tr('サンプルは削除できません', '示例程序不可删除'))
    this.library.splice(this.listIndex, 1)
    this.persist()
    this.select(this.index === this.listIndex ? 0 : this.index > this.listIndex ? this.index - 1 : this.index)
  }
  show(display: Display) {
    this.cancelJog()
    this.input = ''
    if (display === 'graphics' && this.active && !this.isGraphics)
      return this.inform(tr('運転中はグラフィックモードに入れません', '运行中无法进入图形预览模式'))
    if (this.display === display) {
      if (display === 'offset') this.switchOffset(this.offsetTab === 'work' ? 'tool' : 'work')
      if (display === 'position') this.posTab = (this.posTab + 1) % 4
    } else {
      this.back = this.display
      this.display = display
      if (display === 'offset') this.switchOffset(this.offsetTab)
    }
    this.changed()
  }
  switchOffset(tab: 'work' | 'tool') {
    this.offsetTab = tab
    this.row = tab === 'work' ? this.modal.wcs - 54 : Math.max(0, this.modal.tool - 1)
    this.column = 0
    this.input = ''
    this.changed()
  }
  offsetValue() {
    return this.offsetTab === 'work'
      ? this.offsets.work[this.row][AXES[this.column]]
      : this.offsets.tools[this.row][offsetFields[this.column]]
  }
  putOffset(value: number) {
    if (this.locked) return
    if (!Number.isFinite(value) || Math.abs(value) > 9999)
      return this.inform(tr('有効な補正値を入力してください', '请输入有效的偏置值'))
    if (this.status === 'complete') this.reset()
    if (this.offsetTab === 'work') this.offsets.work[this.row][AXES[this.column]] = value
    else {
      const field: keyof ToolOffset = offsetFields[this.column]
      if ((field === 'length' || field === 'diameter') && value < 0)
        return this.inform(tr('長さと径は 0 以上で入力してください', '长度与直径须大于或等于 0'))
      this.offsets.tools[this.row][field] = value
    }
    this.input = ''
    this.changed()
  }
  measure(part: boolean) {
    if (this.locked || !this.homed) return
    this.cancelJog()
    const inTable = this.display === 'offset'
    this.display = 'offset'
    if (part) {
      if (!inTable || this.offsetTab !== 'work') {
        this.switchOffset('work')
        this.column = AXES.indexOf(this.axis)
      }
      const a = AXES[this.column]
      this.putOffset(this.machine[a] - (a === 'z' ? toolLength(this.offsets, this.modal.h) : 0))
      this.inform('G' + (54 + this.row) + ' ' + a.toUpperCase() + tr(' 原点を登録しました', ' 原点已设置'))
    } else {
      if (!this.modal.tool) return this.inform(tr('工具がありません', '当前没有刀具'))
      if (!inTable || this.offsetTab !== 'tool') this.switchOffset('tool')
      this.column = 0
      this.putOffset(this.machine.z - this.offsets.work[this.modal.wcs - 54].z)
    }
  }
  moveCursor(amount: number, horizontal = false) {
    const next = (v: number, max: number) => clamp(v + amount, 0, max)
    if (this.display === 'list') this.listIndex = next(this.listIndex, this.library.length - 1)
    else if (this.display === 'offset') {
      const work = this.offsetTab === 'work'
      if (horizontal) this.column = next(this.column, work ? 2 : 3)
      else this.row = next(this.row, work ? 5 : 19)
    } else if (this.display === 'setting') this.settingIndex = next(this.settingIndex, 3)
    else if (this.display === 'position') {
      if (horizontal) this.posTab = next(this.posTab, 3)
      else this.axis = AXES[next(AXES.indexOf(this.axis), 2)]
    } else this.cursor = next(this.cursor, this.lines.length - 1)
    this.changed()
  }
  rotate(steps: number) {
    if (!this.powered || this.emergency) return
    if (this.handle === 'scroll' || (this.handle === 'axis' && this.mode !== 'JOG')) {
      this.wheel += steps
      this.moveCursor(steps)
    } else this.spin(steps)
  }
  type(text: string) {
    if (!this.powered || this.emergency || this.active) return
    if (this.display === 'position' && /^[XYZ]$/i.test(text)) this.axis = text.toLowerCase() as Axis
    this.input = (this.input + text).slice(0, 512)
    this.shift = false
    this.changed()
  }
  private edit(action: string) {
    if (this.locked || (this.mode !== 'EDIT' && this.mode !== 'MDI'))
      return this.inform(tr('EDIT または MDI を選択してください', '请选择 EDIT 或 MDI'))
    const lines = this.lines
    if (action === 'UNDO') {
      const prev = this.undoStack.pop()
      if (!prev) return this.inform(tr('これ以上戻せません', '无法继续撤销'))
      if (this.mode === 'MDI') this.mdi = prev.text
      else this.current.text = prev.text
      this.cursor = prev.cursor
    } else {
      if (!this.input && action !== 'DELETE') return this.inform(tr('入力行にコードを入力してください', '请先在输入栏输入代码'))
      this.undoStack.push({ text: this.source, cursor: this.cursor })
      if (this.undoStack.length > 40) this.undoStack.shift()
      if (action === 'DELETE') lines.splice(this.cursor, 1)
      else if (action === 'ALTER' || !this.source) lines[this.cursor] = this.input
      else lines.splice(++this.cursor, 0, this.input)
      this.cursor = clamp(this.cursor, 0, Math.max(lines.length - 1, 0))
      if (this.mode === 'MDI') this.mdi = lines.join('\n')
      else this.current.text = lines.join('\n')
    }
    if (this.mode === 'EDIT' && this.index >= this.samples.length) this.persist()
    this.input = ''
    this.changed()
  }
  confirm() {
    if (this.display === 'offset') {
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(this.input.trim())) return this.inform(tr('数値を入力してください', '请输入数值'))
      return this.putOffset(Number(this.input))
    }
    if (this.display === 'setting') return this.toggleSetting(this.settingIndex)
    if (this.display === 'list') return this.select(this.listIndex)
    if (this.input) this.edit('INSERT')
  }
  toggleSetting(i: number) {
    if (i === 0) this.autoCamera = !this.autoCamera
    if (i === 1) this.showPath = !this.showPath
    if (i === 2) this.light = !this.light
    if (i === 3) this.sound = !this.sound
    this.changed()
  }
  cycle() {
    if (this.mode === 'MDI' && this.input && !this.active && this.display !== 'offset') this.edit('INSERT')
    const isNew = !this.active
    const graphic = this.display === 'graphics'
    if (!this.start(this.source, graphic)) return
    if (isNew && this.autoCamera && this.mode === 'MEM' && !graphic && this.view === 'machine') {
      this.setView(this.physical.z > 137 && this.speed <= 10 ? 'inside' : 'tool')
      this.follow = true
    }
  }
  get canRestore() {
    return this.powered && !this.active && !this.emergency && !this.alarm
  }
  restore() {
    if (!this.canRestore || !this.restoreSetup()) return
    this.follow = false
    this.shift = false
    this.posTab = this.row = this.column = this.settingIndex = 0
    this.offsetTab = 'tool'
    this.listIndex = this.index
    this.setMode('MEM')
    this.setView('machine')
    this.close()
    this.inform(tr('機械とワークを初期状態に戻しました', '已将机床与工件恢复为初始状态'))
  }
  press(key: string) {
    this.notice = ''
    if (key === 'POWER ON' || key === 'POWER OFF') {
      this.power(key === 'POWER ON')
      this.input = ''
      return
    }
    if (key === 'EMERGENCY STOP') {
      this.dialog = null
      this.eStop(!this.emergency)
      return
    }
    if (key === 'HELP') return this.open('help')
    if (!this.powered || this.emergency) return this.inform('')
    if (key === 'RESET') {
      this.input = ''
      this.shift = false
      this.cursor = 0
      this.reset()
      return
    }
    if (key === 'FEED HOLD') return this.hold()
    if (key === 'CYCLE START') return this.cycle()
    if (key === 'POWER UP') return this.home(undefined, true)
    if (key === 'RECOVER') return this.show('diagnostic')
    if (key === 'F1' && this.display === 'offset') return this.confirm()
    if (key === 'F1') return this.open('programs')
    if (key === 'F2' && !this.locked) return this.open('editor')
    if (key === 'F3') return this.toggleSetting(1)
    if (key === 'F4') return this.open('screen')
    if (key === 'TOOL OFFSET MEASURE' || key === 'PART ZERO SET') return this.measure(key.startsWith('PART'))
    if (key === 'NEXT TOOL' || key === 'ATC FWD' || key === 'ATC REV') {
      const n = this.modal.tool || this.modal.selected || VF2.pockets
      const next = ((n + (key === 'ATC REV' ? -2 : 0) + VF2.pockets) % VF2.pockets) + 1
      if (this.changeTool(this.input ? Number(this.input.toUpperCase().replace(/^T/, '')) : next))
        this.input = ''
      return
    }
    if (this.viseOpen && ['TOOL RELEASE', 'JOG LOCK', 'CHIP FWD', 'CHIP REV'].includes(key))
      return this.inform(tr('「段取り」でバイスを閉じてください', '请在「装夹」中关闭台虎钳'))
    if (key === 'TOOL RELEASE') {
      if (this.active || this.rpm || !this.ok || !['MDI', 'JOG', 'ZERO'].includes(this.mode))
        return this.inform(tr('MDI / JOG / ZERO で主軸を停止してください', '请在 MDI / JOG / ZERO 模式下停止主轴'))
      if (this.modal.tool) return this.open('release')
      return this.changeTool(this.modal.selected)
    }
    if (displayMap[key]) return this.show(displayMap[key])
    const modeIndex = modes.findIndex((row) => row[0] === key)
    if (modeIndex >= 0)
      return this.setMode((['EDIT', 'MEM', 'MDI', 'JOG', 'ZERO', 'LIST'] as Mode[])[modeIndex])
    if (['INSERT', 'ALTER', 'DELETE', 'UNDO'].includes(key)) return this.edit(key)
    if (key === 'BLOCK DELETE' && this.active)
      return this.inform(tr('ブロック削除は運転開始前に設定してください', '请在运行开始前设置程序段跳过'))
    if (key === 'SINGLE BLOCK') this.singleBlock = !this.singleBlock
    else if (key === 'OPTION STOP') this.optionalStop = !this.optionalStop
    else if (key === 'BLOCK DELETE') this.blockDelete = !this.blockDelete
    else if (key === 'COOLANT') return this.toggleCoolant()
    else if (key === 'HANDLE SCROLL' || key === 'HANDLE FEED' || key === 'HANDLE SPINDLE') {
      const next = key === 'HANDLE FEED' ? 'feed' : key === 'HANDLE SPINDLE' ? 'spindle' : 'scroll'
      this.handle = this.handle === next ? 'axis' : next
    } else if (modes[3].includes(key)) {
      if (this.mode !== 'JOG') return this.inform(tr('HANDLE JOG を選択してください', '请选择 HANDLE JOG'))
      this.step = modes[3].indexOf(key) - 1
      this.handle = 'axis'
    } else if (key === 'ALL' || key === 'HOME G28' || key === 'SINGLE') {
      if (this.mode !== 'ZERO' && key !== 'HOME G28') return this.inform(tr('ZERO RETURN を選択してください', '请选择 ZERO RETURN'))
      const axis =
        key === 'SINGLE' || (key === 'HOME G28' && /^[XYZ]$/i.test(this.input)) ? this.axis : undefined
      this.input = ''
      return this.home(axis)
    } else if (key === 'ORIGIN') {
      if (this.display === 'offset') return this.putOffset(0)
      this.operatorZero = { ...this.machine }
      this.display = 'position'
      this.posTab = 1
    } else if (key === 'SELECT PROGRAM') return this.select(this.listIndex)
    else if (key === 'BACK' || key === 'FORWARD') return this.show(this.back)
    else if (key === 'ERASE PROGRAM') {
      if (this.locked) return
      if (this.mode !== 'MDI' && (this.display !== 'list' || this.listIndex < this.samples.length))
        return this.inform(tr('MDI または一覧で保存したプログラムを選択してください', '请选择 MDI 或列表中已保存的程序'))
      return this.open('erase')
    } else if (key === 'SHIFT') this.shift = !this.shift
    else if (key === 'CANCEL') {
      this.input = this.input.slice(0, -1)
      this.shift = false
    } else if (key === 'ENTER' || (key === ';' && !this.shift)) return this.confirm()
    else if (key.length === 1 || key === 'SPACE')
      return this.type(key === 'SPACE' ? ' ' : this.shift ? (shifted[key] ?? key.toLowerCase()) : key)
    else if (['UP', 'DOWN', 'PAGE UP', 'PAGE DOWN', 'HOME', 'END', 'LEFT', 'RIGHT'].includes(key)) {
      const jump = key.startsWith('PAGE') ? 8 : key === 'HOME' || key === 'END' ? Infinity : 1
      return this.moveCursor(
        ['UP', 'PAGE UP', 'LEFT', 'HOME'].includes(key) ? -jump : jump,
        key === 'LEFT' || key === 'RIGHT',
      )
    } else if (key.startsWith('CHIP')) {
      if (!this.ok || this.doorOpen) return this.inform(tr('ドアと機械状態を確認してください', '请检查防护门与机床状态'))
      this.auger = key === 'CHIP FWD' ? 1 : key === 'CHIP REV' ? -1 : 0
    } else if (key === 'JOG LOCK') {
      if (this.mode !== 'JOG' || !this.ok || this.doorOpen)
        return this.inform(tr('ドアを閉じて HANDLE JOG を選択してください', '请关闭防护门并选择 HANDLE JOG'))
      this.jogLock = !this.jogLock
      if (!this.jogLock) this.releaseAxis()
    } else if (/^[+-][XYZ]$/.test(key)) {
      this.selectAxis(key[1].toLowerCase() as Axis, key[0] === '+' ? 1 : -1)
      this.releaseAxis()
    } else if (key === 'FWD' || key === 'REV' || key === 'STOP') {
      if (
        this.manualSpindle(
          key === 'STOP' ? 0 : key === 'FWD' ? 1 : -1,
          this.input ? Number(this.input.replace(/^S/i, '')) : undefined,
        )
      )
        this.input = ''
    } else if (key.includes('%')) {
      const pct = parseInt(key)
      if (key.includes('RAPID')) this.rapidOverride = pct
      else if (key.includes('SPINDLE'))
        this.spindleOverride = pct === 100 ? 100 : clamp(this.spindleOverride + pct, 1, 150)
      else this.feedOverride = pct === 100 ? 100 : clamp(this.feedOverride + pct, 1, 200)
    } else return this.inform(tr('この3軸モデルでは未装備です', '当前三轴机型未配备此功能'))
    this.changed()
  }
  keyActive(key: string) {
    if (!this.powered || this.emergency) return false
    if (displayMap[key]) return displayMap[key] === this.display
    if (key === modes[['EDIT', 'MEM', 'MDI', 'JOG', 'ZERO', 'LIST'].indexOf(this.mode)][0]) return true
    if (key === 'SHIFT') return this.shift
    if (key === 'SINGLE BLOCK') return this.singleBlock
    if (key === 'OPTION STOP') return this.optionalStop
    if (key === 'BLOCK DELETE') return this.blockDelete
    if (key === 'COOLANT') return this.modal.coolant
    if (key === 'JOG LOCK') return this.jogLock
    if (key === 'HANDLE SCROLL') return this.handle === 'scroll'
    if (key === 'HANDLE FEED') return this.handle === 'feed'
    if (key === 'HANDLE SPINDLE') return this.handle === 'spindle'
    if (key === 'CHIP FWD') return this.auger === 1
    if (key === 'CHIP REV') return this.auger === -1
    if (key === 'FWD') return this.modal.spindle === 1
    if (key === 'REV') return this.modal.spindle === -1
    if (
      this.mode === 'JOG' &&
      (key === modes[3][this.step + 1] || (/^[+-][XYZ]$/.test(key) && key[1].toLowerCase() === this.axis))
    )
      return true
    return false
  }
}

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  CirclePause,
  CirclePlay,
  Droplets,
  LockKeyhole,
  Maximize2,
  MoveHorizontal,
  Square,
  Unplug,
  Usb,
} from 'lucide-react'
import { type Pendant, offsetFields } from './pendant'
import { activeCodes, type Plan } from '../cnc/planner'
import { AXES, fmt, clock, pad, point, STEPS, subtract, tip, TOOLS, type Point } from '../cnc/machine'
import { tr } from '../i18n'
import './screen.css'

type Props = { s: Pendant }
const titles = {
  program: 'Active Program',
  position: 'Positions',
  current: 'Current Commands',
  offset: 'Offsets',
  alarms: 'Alarms',
  diagnostic: 'Diagnostics',
  list: 'List Program',
  graphics: 'Graphics',
  setting: 'Settings',
}
const modes = {
  MEM: 'Operation: MEM',
  MDI: 'Edit: MDI',
  JOG: 'Setup: JOG',
  ZERO: 'Setup: ZERO',
  EDIT: 'Edit: EDIT',
  LIST: 'Edit: LIST',
}
const desc: Record<string, string> = {
  G00: 'Rapid Motion',
  G01: 'Linear Feed',
  G02: 'CW Arc',
  G03: 'CCW Arc',
  G17: 'XY Plane',
  G18: 'XZ Plane',
  G19: 'YZ Plane',
  G20: 'Inches',
  G21: 'Metric',
  G90: 'Absolute',
  G91: 'Incremental',
  G49: 'Length Cancel',
  G81: 'Drill',
  G82: 'Spot Drill',
  G83: 'Peck Drill',
}
function Time() {
  const [value, setValue] = useState(new Date())
  useEffect(() => {
    const id = setInterval(() => setValue(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return <span>{value.toLocaleTimeString('en-GB')}</span>
}
function Bar({
  children,
  onClick,
  blue = false,
}: {
  children: ReactNode
  onClick?: () => void
  blue?: boolean
}) {
  return (
    <button className={'lcd-bar' + (blue ? ' blue' : '')} onClick={onClick} disabled={!onClick}>
      {children}
    </button>
  )
}
function Program({ s }: Props) {
  const lines = useMemo(() => s.lines, [s.source])
  const edit = s.mode === 'EDIT' || s.mode === 'MDI'
  const index = s.active || s.alarmLine !== null ? s.line : s.cursor
  const start = Math.max(0, Math.min(lines.length - 13, index - 4))
  return (
    <div className="lcd-program pane">
      <Bar blue={s.display === 'program'} onClick={() => s.show('program')}>
        <b>{s.mode === 'MDI' ? 'MDI' : 'MEM'}</b>
        <span>{s.mode === 'MDI' ? 'Manual Input' : s.fileName}</span>
        <b>L{index + 1}</b>
      </Bar>
      <div className="source">
        {s.mode === 'MDI' && !s.source && (
          <div className="mdi-hint">
            {tr('下の入力欄に指令を入力', '在下方输入栏输入指令')}
            <br />
            {tr('ENTER で行を追加', '按 ENTER 添加程序行')}
            <br />
            {tr('CYCLE START で実行', '按 CYCLE START 执行')}
          </div>
        )}
        {lines.slice(start, start + 13).map((line, i) => {
          const idx = i + start,
            active = index === idx
          return (
            <button
              key={idx}
              title={line}
              disabled={s.active}
              className={'block-line' + (active ? ' selected' : '') + (line.includes('(') ? ' comment' : '')}
              onClick={() => {
                s.cursor = idx
                s.changed()
              }}
              onDoubleClick={() => {
                if (edit) {
                  s.input = line
                  s.changed()
                } else s.open('editor')
              }}
            >
              {line || '\u00a0'}
            </button>
          )
        })}
        {lines.length > 13 && (
          <i
            className="lcd-scroll"
            style={{ top: (100 * start) / lines.length + '%', height: (13 * 100) / lines.length + '%' }}
          />
        )}
      </div>
    </div>
  )
}
function EndMill({ index }: { index: number }) {
  return (
    <svg className="tool-illustration" viewBox="0 0 25 80" aria-hidden="true">
      <defs>
        <linearGradient id="cutter" x1="0%" x2="100%">
          <stop stopColor="#283747" />
          <stop offset=".27" stopColor="#cfd8e2" />
          <stop offset=".5" stopColor="#f9fcff" />
          <stop offset=".7" stopColor="#68798c" />
          <stop offset="1" stopColor="#243445" />
        </linearGradient>
      </defs>
      <path d="M5 3H20V73L12 79L5 73Z" fill="url(#cutter)" stroke="#545d6c" />
      {[0, 1, 2, 3].map((i) => (
        <path
          key={i}
          d="M5 41Q17 45 20 54V47Q10 40 5 37Z"
          transform={'translate(0 ' + i * 7 + ')'}
          fill={TOOLS[index - 1]?.kind === 'Drill' ? '#9c690b' : '#3c526c'}
        />
      ))}
      {TOOLS[index - 1]?.kind === 'End Mill' && <path d="M5 72H20V80H5Z" fill="url(#cutter)" />}
    </svg>
  )
}
function ProgramInfo({ s }: Props) {
  const m = s.modal,
    t = TOOLS[m.tool - 1],
    codes = activeCodes(m)
  return (
    <div className="program-info">
      <div className="pane active-codes">
        <Bar onClick={() => s.show('current')}>Active Codes</Bar>
        <div className="code-list">
          {codes.slice(0, 6).map((code) => (
            <div key={code}>
              <b>{code}</b>
              <span>{desc[code] ?? (code.includes('H') ? 'Length' : 'Work Offset')}</span>
            </div>
          ))}
          <div>
            <b>{codes[6]}</b>
            <b>{codes[7]}</b>
            <b>T{pad(m.tool)}</b>
          </div>
        </div>
      </div>
      <div className="pane active-tool">
        <Bar onClick={() => s.show('offset')}>Active Tool</Bar>
        <section>
          <b>Tool&nbsp; {pad(m.tool)}</b>
          <span>H{pad(m.h)}</span>
          <span>{t?.kind ?? 'Empty'}</span>
          {t && (
            <>
              <b>Ø{t.diameter}</b>
              <EndMill index={m.tool} />
            </>
          )}
        </section>
      </div>
      <div className="pane coolant">
        <Bar onClick={() => s.press('COOLANT')}>Coolant</Bar>
        <b>{m.coolant ? 'ON' : 'OFF'}</b>
        <small>85%</small>
        <div className="gauge">
          <div />
        </div>
      </div>
      <div className="info-spacer">
        {s.mode === 'JOG' ? (
          <b>
            JOG &nbsp; {s.axis.toUpperCase()} &nbsp; {STEPS[s.step]} mm
          </b>
        ) : (
          <span>
            {m.comp
              ? 'G' +
                m.comp.code +
                ' D' +
                pad(m.comp.d) +
                ' · Ø' +
                fmt(s.offsets.tools[m.comp.d - 1].diameter + s.offsets.tools[m.comp.d - 1].diaWear)
              : s.active && s.segment?.kind === 'atc'
                ? 'ATC  ·  T' + s.segment.tool
                : s.singleBlock
                  ? 'SINGLE BLOCK'
                  : s.blockDelete
                    ? 'BLOCK DELETE'
                    : s.optionalStop
                      ? 'OPTION STOP'
                      : ''}
          </span>
        )}
        <span>
          <kbd>F3</kbd> Toolpath
        </span>
      </div>
    </div>
  )
}
function Data({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="lcd-data">
      {rows.map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  )
}
function meter(n: number) {
  return (
    <div className="load">
      <i style={{ left: Math.min(98, n) + '%' }} />
    </div>
  )
}
function Monitor({ s }: Props) {
  const p = s.work
  return (
    <div className="monitor">
      <div className="pane spindle">
        <Bar onClick={() => s.show('current')}>Main Spindle</Bar>
        <Data
          rows={[
            [s.modal.spindle === -1 ? 'CCW RPM' : 'Speed', s.rpm + ' RPM'],
            ['Feedrate', fmt(s.feed, 1) + ' mm/min'],
          ]}
        />
        <div className="ratios">
          <span>F {s.feedOverride}%</span>
          <span>S {s.spindleOverride}%</span>
          <span>R {s.rapidOverride}%</span>
        </div>
        {meter(s.rpm / 81)}
      </div>
      <div className="pane readout">
        <Bar onClick={() => s.show('position')}>
          Positions &nbsp; G{s.modal.wcs} {s.modal.h ? 'G43 H' + s.modal.h : ''}
        </Bar>
        <div className="readout-axes">
          {AXES.map((a) => (
            <div key={a}>
              <strong>{a.toUpperCase()}</strong>
              <b>{fmt(p[a])}</b>
              {meter(Math.abs(s.machine[a]) / { x: 7.62, y: 4.06, z: 5.08 }[a])}
            </div>
          ))}
        </div>
      </div>
      <div className="pane timers">
        <Bar onClick={() => s.show('current')}>Timers</Bar>
        <Data
          rows={[
            ['Cycle', clock(s.elapsed)],
            ['Last', clock(s.lastTime)],
            ['Parts', s.parts],
            ['Done', Math.floor(s.progress * 100) + '%'],
          ]}
        />
      </div>
    </div>
  )
}
function Positions({ s }: Props) {
  const sets: [string, Point][] = [
    ['Work G' + s.modal.wcs, s.work],
    ['Operator', subtract(s.machine, s.operatorZero)],
    ['Machine', s.machine],
    ['Dist To Go', s.toGo],
  ]
  return (
    <>
      <div className="lcd-tabs">
        {sets.map(([name], i) => (
          <button
            key={name}
            className={s.posTab === i ? 'here' : ''}
            onClick={() => {
              s.posTab = i
              s.changed()
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="position-title">
        mm <span>{s.mode === 'JOG' ? 'JOG ' + STEPS[s.step] + ' mm / div' : 'Actual Position'}</span>
      </div>
      {AXES.map((a) => (
        <button
          className={'axis-read' + (s.axis === a ? ' here' : '')}
          key={a}
          onClick={() => {
            s.axis = a
            s.changed()
          }}
        >
          <b>{a.toUpperCase()}</b>
          <span>{fmt(sets[s.posTab][1][a])}</span>
        </button>
      ))}
    </>
  )
}
function Offsets({ s }: Props) {
  const work = s.offsetTab === 'work'
  const rows = work ? s.offsets.work : s.offsets.tools
  const start = work ? 0 : Math.max(0, Math.min(s.row - 3, rows.length - 9))
  return (
    <>
      <div className="lcd-tabs">
        <button className={!work ? 'here' : ''} onClick={() => s.switchOffset('tool')}>
          Tool Offsets
        </button>
        <button className={work ? 'here' : ''} onClick={() => s.switchOffset('work')}>
          Work Offsets
        </button>
      </div>
      <table className="offsets">
        <thead>
          <tr>
            {(work ? ['WCS', 'X', 'Y', 'Z'] : ['Tool', 'Length', 'Wear', 'Dia', 'Wear']).map((name, i) => (
              <th key={i}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(start, start + 9).map((_, i) => {
            const r = i + start
            const fields = work
              ? AXES.map((k) => s.offsets.work[r][k])
              : offsetFields.map((k) => s.offsets.tools[r][k])
            return (
              <tr key={r} className={r === s.row ? 'row-current' : ''}>
                <th>{work ? 'G' + (54 + r) : 'T' + pad(r + 1)}</th>
                {fields.map((value, j) => (
                  <td key={j}>
                    <button
                      onClick={() => {
                        s.row = r
                        s.column = j
                        s.input = ''
                        s.changed()
                      }}
                      className={r === s.row && j === s.column ? 'here' : ''}
                    >
                      {fmt(value)}
                    </button>
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="offset-foot">
        mm &nbsp; <kbd>ENTER</kbd> {tr('値を設定', '设置数值')} &nbsp; <kbd>OFFSET</kbd> {tr('切替', '切换')}
      </div>
    </>
  )
}
function Traces({ plan }: { plan: Plan }) {
  const paths = useMemo(() => {
    const output = ['', '']
    for (const b of plan.blocks)
      for (const seg of b.segments) {
        if (seg.kind !== 'feed' && seg.kind !== 'rapid') continue
        const from = tip(seg.from, seg.tool),
          to = tip(seg.to, seg.tool)
        output[Number(seg.kind === 'feed')] +=
          'M' +
          from.x.toFixed(2) +
          ',' +
          (-from.y).toFixed(2) +
          'L' +
          to.x.toFixed(2) +
          ',' +
          (-to.y).toFixed(2)
      }
    return output
  }, [plan])
  return (
    <>
      {paths.map((d, i) => (
        <path
          key={i}
          d={d}
          stroke={i ? '#0b54a1' : '#d88000'}
          strokeDasharray={i ? '' : '3 2'}
          fill="none"
          strokeWidth="1.1"
        />
      ))}
    </>
  )
}
function Graphics({ s }: Props) {
  const p = s.isGraphics ? tip(s.graphicsPos, s.block?.modal.tool ?? s.modal.tool) : point()
  const preview = s.preview
  const { halfX, halfY, blank } = s.stock
  const w = Math.max(100, halfX + 20)
  const h = Math.max(67, halfY + 17)
  return (
    <div className="graphics-view">
      <svg viewBox={[-w, -h, 2 * w, 2 * h].join(' ')}>
        <rect
          x={-halfX}
          y={-halfY}
          width={blank.width}
          height={blank.depth}
          fill="#eef3f7"
          stroke="#9eacba"
          strokeWidth=".7"
        />
        <path d={`M${-w} 0H${w} M0 ${-h}V${h}`} stroke="#a2afbc" strokeDasharray="1 1" strokeWidth=".6" />
        {preview && <Traces plan={preview} />}
        {s.isGraphics && <circle cx={p.x} cy={-p.y} r="3" fill="#db3040" />}
      </svg>
      <b>{preview ? tr('CYCLE START で描画 · XY', '按 CYCLE START 预览 · XY') : tr('プログラムを確認してください', '请检查程序')}</b>
    </div>
  )
}
function PaneContent({ s }: Props) {
  if (s.display === 'program') return <ProgramInfo s={s} />
  if (s.display === 'position') return <Positions s={s} />
  if (s.display === 'offset') return <Offsets s={s} />
  if (s.display === 'graphics') return <Graphics s={s} />
  if (s.display === 'current')
    return (
      <>
        <Bar>Active G &amp; M Codes</Bar>
        <div className="modal-codes">
          {activeCodes(s.modal).map((code) => (
            <b key={code}>{code}</b>
          ))}
        </div>
        <Data
          rows={[
            ['S command', s.modal.rpm + ' RPM'],
            ['F command', s.modal.feed + ' mm/min'],
            ['Tool', s.modal.tool],
            ['Removed', fmt(s.stock.removed / 1000, 2) + ' cm³'],
          ]}
        />
      </>
    )
  if (s.display === 'diagnostic')
    return (
      <Data
        rows={[
          ['Axis reference', s.homed ? 'OK' : 'NOT ZEROED'],
          ['Door', s.doorOpen ? 'OPEN' : 'CLOSED'],
          ['Servo', s.ok ? 'ENABLED' : 'OFF'],
          ['Spindle', s.rpm + ' RPM'],
          ['ATC', s.toolChange ? 'CHANGING' : 'READY'],
          ['Pocket', 'T' + pad(s.modal.tool) + ' / 20'],
          ['Chip auger', s.auger === 1 ? 'FWD' : s.auger === -1 ? 'REV' : 'OFF'],
          ['Coolant', s.modal.coolant ? 'ON' : 'OFF'],
          ['Control', 'SIMULATION'],
        ]}
      />
    )
  if (s.display === 'list') {
    const start = Math.max(0, s.listIndex - 6)
    return (
      <>
        <Bar>Memory</Bar>
        {s.library.slice(start, start + 8).map((file, i) => (
          <button
            key={i}
            className={'list-line' + (i + start === s.listIndex ? ' here' : '')}
            onClick={() => {
              s.listIndex = i + start
              s.changed()
            }}
            onDoubleClick={() => s.select(i + start)}
          >
            {s.index === i + start ? '✓ ' : '　'}
            {file.name}
          </button>
        ))}
        <button className="lcd-link" onClick={() => s.select(s.listIndex)}>
          SELECT PROGRAM ↵
        </button>
      </>
    )
  }
  if (s.display === 'setting')
    return (
      <>
        {[
          tr('加工時に工具へズーム', '加工时自动拉近至刀具'),
          tr('工具経路を表示', '显示刀具路径'),
          tr('機内照明', '机内照明'),
          tr('操作音と主軸音', '操作音与主轴音'),
        ].map((title, i) => (
          <button
            key={title}
            className={'list-line' + (i === s.settingIndex ? ' here' : '')}
            onClick={() => {
              s.settingIndex = i
              s.toggleSetting(i)
            }}
          >
            {title}
            <b>{[s.autoCamera, s.showPath, s.light, s.sound][i] ? 'ON' : 'OFF'}</b>
          </button>
        ))}
      </>
    )
  return (
    <div className="alarm-page">
      <strong>{s.alarm || 'No Active Alarms'}</strong>
      <Bar>Alarm History</Bar>
      {s.history.slice(0, 5).map(({ message, time }, i) => (
        <div key={i}>
          {time} &nbsp; {message}
        </div>
      ))}
    </div>
  )
}
export function Screen({ s, expanded = false }: Props & { expanded?: boolean }) {
  if (!s.powered) return <div className="lcd off" />
  const message = s.message
  return (
    <div className="lcd">
      <div className="lcd-grid">
        <div className="lcd-status">
          <b>{modes[s.mode]}</b>
          <div>
            <Unplug />
            <Usb />
          </div>
          <Time />
        </div>
        <div className="display-header">
          <Bar blue={s.display !== 'program'}>{titles[s.display]}</Bar>
          {!expanded && (
            <button
              className="lcd-expand"
              title={tr('画面を拡大（F4）', '放大屏幕（F4）')}
              aria-label={tr('画面を拡大', '放大屏幕')}
              onClick={() => s.open('screen')}
            >
              <Maximize2 />
            </button>
          )}
        </div>
        <Program s={s} />
        <div className={'display-content ' + s.display}>
          <PaneContent s={s} />
        </div>
        <Monitor s={s} />
        <div className="lcd-icons">
          <span>
            <LockKeyhole /> {s.doorOpen ? 'Door Open' : 'Locked'}
          </span>
          <span>
            {s.running ? <CirclePlay /> : s.status === 'hold' ? <CirclePause /> : <Square />}
            {s.statusText}
          </span>
          <span>
            <MoveHorizontal />
            {s.mode === 'JOG' ? 'Jog' : s.feed ? 'Feed' : 'Idle'}
          </span>
          <span className="right">
            <Droplets />
            Coolant {s.modal.coolant ? 'On' : 'Off'}
          </span>
        </div>
        <div className="input-row">
          <button
            className="input-strip"
            title={s.input}
            onClick={() => {
              if (s.mode === 'MDI' || s.mode === 'EDIT') s.open('editor')
              else s.show('program')
            }}
          >
            Input: <b>{s.input.length > 19 ? '…' + s.input.slice(-18) : s.input}</b>
            <i />
          </button>
          <div className={s.alarm || s.emergency ? 'fault' : ''}>
            {message ||
              (s.shift
                ? 'SHIFT'
                : s.handle === 'feed'
                  ? 'HANDLE FEED'
                  : s.handle === 'spindle'
                    ? 'HANDLE SPINDLE'
                    : s.handle === 'scroll'
                      ? 'HANDLE SCROLL'
                      : s.mode === 'MDI'
                        ? 'Manual Data Input'
                        : 'Simulator · MM')}
          </div>
        </div>
        {s.emergency && (
          <div className="alarm-overlay">
            <b>EMERGENCY STOP</b>
            <span>{tr('非常停止ボタンを解除し、RESET を押してください', '请解除急停按钮，然后按 RESET')}</span>
          </div>
        )}
      </div>
    </div>
  )
}

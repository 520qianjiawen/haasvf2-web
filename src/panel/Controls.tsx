import { memo, useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  arrow,
  cursorKeys,
  displayKeys,
  explanation,
  functions,
  jogs,
  letters,
  modes,
  numbers,
  overrides,
  shifted,
} from './keys'
import { type Pendant } from './pendant'
import { type Axis, pad } from '../cnc/machine'
import { Screen } from './Screen'
import { getLocale, tr } from '../i18n'
import './controls.css'

type Props = { s: Pendant }
export function HMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 112 76">
      <path
        fill="currentColor"
        d="M6 38 45 38 65 4H82L44 70H26L36 53Q19 52 0 55ZM55 38Q64 37 66 41L87 4H105L67 70H49Q60 52 46 53Z"
      />
    </svg>
  )
}
const scales = Array.from({ length: 100 }, (_, i) => i)
function Wheel({ s }: Props) {
  const last = useRef<{ angle: number; fraction: number } | null>(null)
  const jog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = jog.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      s.rotate(-Math.sign(e.deltaY))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [s])
  const angle = (e: PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return Math.atan2(e.clientY - rect.y - rect.height / 2, e.clientX - rect.x - rect.width / 2)
  }
  return (
    <div className="wheel-area">
      <div className="engraved">HANDLE JOG</div>
      <svg viewBox="0 0 160 45" className="direction" aria-hidden="true">
        <path d="M12 42Q78 -27 148 42" fill="none" stroke="currentColor" strokeWidth="1.25" />
        <path d="M10 44 19 29 25 35ZM150 44 142 29 135 35Z" />
      </svg>
      <button className="dial-step" aria-label={tr('ジョグ −1目盛', '手轮 −1 格')} onClick={() => s.rotate(-1)}>
        −
      </button>
      <button className="dial-step plus" aria-label={tr('ジョグ +1目盛', '手轮 +1 格')} onClick={() => s.rotate(1)}>
        +
      </button>
      <div
        className="mpg"
        ref={jog}
        role="slider"
        tabIndex={0}
        aria-label={tr('ジョグハンドル', '电子手轮')}
        aria-valuemin={0}
        aria-valuemax={99}
        aria-valuenow={((s.wheel % 100) + 100) % 100}
        title={tr('ドラッグ・ホイールで回転', '拖动或滚轮旋转')}
        onKeyDown={(e) => {
          if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
            e.preventDefault()
            e.stopPropagation()
            s.rotate(e.key === 'ArrowLeft' ? -1 : 1)
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          last.current = { angle: angle(e), fraction: 0 }
        }}
        onPointerMove={(e) => {
          if (!last.current) return
          const a = angle(e),
            diff = a - last.current.angle
          const steps = last.current.fraction + (Math.atan2(Math.sin(diff), Math.cos(diff)) * 50) / Math.PI
          const n = Math.trunc(steps)
          if (n) s.rotate(n)
          last.current = { angle: a, fraction: steps - n }
        }}
        onLostPointerCapture={() => {
          last.current = null
        }}
      >
        <div className="mpg-face" style={{ transform: 'rotate(' + s.wheel * 3.6 + 'deg)' }}>
          <svg viewBox="-100 -100 200 200" aria-hidden="true">
            {scales.map((i) => (
              <g key={i} transform={'rotate(' + -3.6 * i + ')'}>
                <path
                  d={'M0 -97V-' + (i % 10 === 0 ? 84 : i % 5 === 0 ? 87 : 91)}
                  stroke="#20252a"
                  strokeWidth={i % 5 === 0 ? 1.55 : 1}
                />
                {i % 10 === 0 && (
                  <text y="-73" textAnchor="middle" fontSize="12" fontWeight="600">
                    {pad(i)}
                  </text>
                )}
              </g>
            ))}
          </svg>
          <div className="mpg-wheel">
            <div>
              <HMark />
            </div>
          </div>
          <span className="crank" />
        </div>
      </div>
    </div>
  )
}
function RoundButton({ s, name, color }: { s: Pendant; name: string; color: string }) {
  const start = name === 'CYCLE START',
    on = name === 'POWER ON'
  const lit = start ? s.running : on ? s.powered : name === 'FEED HOLD' && s.status === 'hold'
  return (
    <button
      aria-label={name}
      title={explanation(name)}
      className={'round-switch ' + color + (lit ? ' lit' : '')}
      onClick={() => s.press(name)}
    >
      <span className="engraved">{name}</span>
      <span
        className={'symbol ' + (start || on ? 'start' : 'stop') + (name.startsWith('POWER') ? ' power' : '')}
      />
      <span className="switch-ring">
        <span />
      </span>
    </button>
  )
}
function Hardware({ s }: Props) {
  return (
    <div className="hardware">
      <div className="badge">
        <div />
        <HMark />
      </div>
      <div className="switches power-group">
        <RoundButton s={s} name="POWER ON" color="green" />
        <RoundButton s={s} name="POWER OFF" color="red" />
      </div>
      <button
        className={'emergency' + (s.emergency ? ' latched' : '')}
        title={explanation('EMERGENCY STOP')}
        aria-label="EMERGENCY STOP"
        aria-pressed={s.emergency}
        onClick={() => s.press('EMERGENCY STOP')}
      >
        <span className="engraved">EMERGENCY STOP</span>
        <span className="collar">
          <span className="mushroom">
            <svg aria-hidden="true" viewBox="0 0 100 100">
              <path
                fill="none"
                d="M18 50A32 32 0 0 1 76 31M82 50A32 32 0 0 1 24 69"
                stroke="currentColor"
                strokeWidth="3"
              />
              <path fill="currentColor" d="M80 38 68 32 78 25ZM20 62 32 68 22 75Z" />
            </svg>
          </span>
        </span>
      </button>
      <Wheel s={s} />
      <div className="switches cycle-group">
        <RoundButton s={s} name="CYCLE START" color="green" />
        <RoundButton s={s} name="FEED HOLD" color="red" />
      </div>
    </div>
  )
}

const Key = memo(function Key({
  s,
  name,
  active,
  kind,
  locale: _locale,
}: {
  s: Pendant
  name: string
  active: boolean
  kind: string
  locale: string
}) {
  if (!name) return <span className="key-label">{kind === 'cursor' ? 'CURSOR' : 'SPINDLE'}</span>
  const axis = /^[+-][XYZ]$/.test(name)
  const mode = modes.some((row) => row[0] === name)
  const blue =
    ['POWER UP', 'RECOVER', 'HOME', 'PAGE UP', 'PAGE DOWN', 'END'].includes(name) ||
    name.startsWith('CLNT') ||
    name.startsWith('CHIP') ||
    name === 'AUX CLNT'
  const white = axis || name === 'JOG LOCK' || name.includes('A/C') || kind === 'cursor'
  const label = arrow[name] ?? name
  const color = blue ? 'blue' : white ? 'ivory' : name === 'RESET' ? 'amber' : mode ? 'modekey' : ''
  const big = /^F\d$|^RESET$|^FWD$|^STOP$|^REV$|^SHIFT$/.test(name)
  const title = explanation(name)
  return (
    <button
      className={[
        'key',
        color,
        big ? 'large' : '',
        active ? 'selected' : '',
        arrow[name] ? 'arrow' : '',
        axis ? 'axis' : '',
        name === 'SHIFT' ? 'shift' : '',
      ].join(' ')}
      data-name={name}
      aria-label={name}
      aria-pressed={active}
      title={title === name ? undefined : title}
      onPointerDown={
        axis
          ? (e) => {
              if (e.button !== 0) return
              e.currentTarget.setPointerCapture(e.pointerId)
              s.selectAxis(name[1].toLowerCase() as Axis, name[0] === '+' ? 1 : -1)
            }
          : undefined
      }
      onLostPointerCapture={axis ? () => s.releaseAxis() : undefined}
      onClick={(e) => {
        if (!axis || e.detail === 0) s.press(name)
      }}
    >
      {shifted[name] && <span className="shift-symbol">{shifted[name]}</span>}
      {axis && <span className={'axis-mark dir-' + name[1] + '-' + (name[0] === '+' ? 'p' : 'n')} />}
      {label.split(' ').map((word, i) => (
        <span key={i}>{word}</span>
      ))}
    </button>
  )
})
function Keys({ s, kind, keys }: { s: Pendant; kind: string; keys: string[] }) {
  return (
    <div className={'key-group ' + kind}>
      {keys.map((name) => (
        <Key key={name} name={name} s={s} active={s.keyActive(name)} kind={kind} locale={getLocale()} />
      ))}
    </div>
  )
}
const screws = [
  [2, 1.7],
  [34, 1.7],
  [66, 1.7],
  [98, 1.7],
  [2, 34.5],
  [98, 34.5],
  [2, 67],
  [98, 67],
  [2, 98.2],
  [34, 98.2],
  [66, 98.2],
  [98, 98.2],
  [49, 51.5],
  [76, 51.5],
]

export function Controls({ s }: Props) {
  return (
    <div className="case" aria-label={tr('Haas NGC 操作盤', 'Haas NGC 操作面板')}>
      <div className="metal-face">
        {screws.map(([x, y], i) => (
          <i
            key={i}
            className="screw"
            style={{ left: x + '%', top: y + '%', transform: 'rotate(' + i * 79 + 'deg)' }}
          />
        ))}
        <Hardware s={s} />
        <div className="bezel">
          <Screen s={s} />
        </div>
        <div className="keypad">
          <Keys s={s} kind="functions" keys={functions} />
          <div className="key-caption display-caption">DISPLAY</div>
          <Keys s={s} kind="display-keys" keys={displayKeys} />
          <Keys s={s} kind="cursor" keys={cursorKeys} />
          <Keys s={s} kind="modes" keys={modes.flat()} />
          <Keys s={s} kind="jogs" keys={jogs} />
          <div className="key-caption overrides-caption">OVERRIDES</div>
          <Keys s={s} kind="overrides" keys={overrides} />
          <Keys s={s} kind="letters" keys={letters} />
          <Keys s={s} kind="numbers" keys={numbers} />
        </div>
      </div>
    </div>
  )
}

const getSections = () => [
  { name: tr('モード', '模式'), groups: ['modes'] },
  { name: tr('表示', '显示'), groups: ['display-keys', 'cursor'] },
  { name: tr('ジョグ', '点动'), groups: ['jogs'] },
  { name: tr('文字', '字母'), groups: ['letters'] },
  { name: tr('数字', '数字'), groups: ['numbers'] },
  { name: tr('機能', '功能'), groups: ['functions', 'overrides'] },
]
const layouts: Record<string, string[]> = {
  modes: modes.flat(),
  'display-keys': displayKeys,
  cursor: cursorKeys,
  jogs,
  letters,
  numbers,
  functions,
  overrides,
}
export function KeypadView({ s }: Props) {
  const [tab, setTab] = useState(0)
  const sections = getSections()
  const section = sections[tab]
  return (
    <div className="large-panel">
      <div className="expanded-lcd">
        <Screen s={s} expanded />
      </div>
      <nav>
        {sections.map(({ name }, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => setTab(i)}>
            {name}
          </button>
        ))}
      </nav>
      <div className="large-keypad metal-face">
        {section.groups.map((kind) => (
          <Keys s={s} key={kind} kind={kind} keys={layouts[kind]} />
        ))}
        {tab === 2 && (
          <div className="touch-jog">
            <button onClick={() => s.rotate(-1)}>−</button>
            <span>
              {s.axis.toUpperCase()} &nbsp; {s.work[s.axis].toFixed(3)} mm
            </span>
            <button onClick={() => s.rotate(1)}>+</button>
          </div>
        )}
        {tab === 3 && (
          <div className="touch-input">
            <button onClick={() => s.press('CANCEL')}>CANCEL</button>
            <button onClick={() => s.press('SPACE')}>SPACE</button>
            <button onClick={() => s.press('ENTER')}>ENTER</button>
          </div>
        )}
      </div>
      <div className="large-actions">
        {['RESET', 'CYCLE START', 'FEED HOLD', 'EMERGENCY STOP'].map((key) => (
          <button key={key} onClick={() => s.press(key)}>
            {key === 'EMERGENCY STOP'
              ? s.emergency
                ? tr('停止解除', '解除急停')
                : tr('非常停止', '急停')
              : key}
          </button>
        ))}
      </div>
    </div>
  )
}

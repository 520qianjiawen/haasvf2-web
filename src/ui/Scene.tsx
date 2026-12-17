import { useEffect, useRef, useState } from 'react'
import {
  Box,
  Cuboid,
  LockKeyholeOpen,
  Keyboard,
  Scan,
  Crosshair,
  Layers2,
  Plus,
  Minus,
  Focus,
  DoorClosed,
  DoorOpen,
  Route,
  Lightbulb,
  PanelRightClose,
  PanelRightOpen,
  FileCode2,
  ChevronDown,
  Pause,
  Play,
  RotateCcw,
  Pencil,
  CircleAlert,
  OctagonAlert,
  Ruler,
  X,
} from 'lucide-react'
import type { Pendant } from '../panel/pendant'
import { createWorld, type World } from '../scene/world'
import { clock, fmt, AXES, type Point } from '../cnc/machine'
import type { View } from '../cnc/types'
import { programTitle } from '../cnc/programs'
import { tr } from '../i18n'

type Props = { s: Pendant }
const getViews = () =>
  [
    { id: 'machine', icon: Box, name: tr('全体', '整机') },
    { id: 'inside', icon: Scan, name: tr('機内', '机内') },
    { id: 'tool', icon: Crosshair, name: tr('加工部', '加工区') },
    { id: 'top', icon: Layers2, name: tr('上面', '俯视') },
  ] as const

function Playback({ s }: Props) {
  const mdi = s.mode === 'MDI'
  const duration = s.preview?.seconds ?? 0
  const title = mdi ? 'MDI' : s.fileName
  const begin = () => {
    if (!s.active && s.display !== 'graphics' && !mdi && s.mode !== 'MEM') s.setMode('MEM')
    s.press('CYCLE START')
  }
  return (
    <div className="playback soft">
      <button className="file-button" title={tr('プログラム選択・読み込み', '选择 / 导入程序')} onClick={() => s.open('programs')}>
        <FileCode2 className="file-icon" size={20} />
        <span>
          <b>{title}</b>
          <small>{mdi ? tr('手動データ入力', '手动数据输入') : programTitle(s.source) || tr('NC プログラム', 'NC 程序')}</small>
        </span>
        <ChevronDown size={15} />
      </button>
      <button
        aria-label={tr('プログラムを編集', '编辑程序')}
        disabled={s.active}
        className="edit-button icon-btn"
        title={tr('プログラムを編集（F2）', '编辑程序（F2）')}
        onClick={() => s.open('editor')}
      >
        <Pencil size={16} />
      </button>
      <span className="separator" />
      <div className="transport">
        <button
          aria-label={s.status === 'hold' ? tr('再開', '继续运行') : tr('運転開始', '开始运行')}
          disabled={s.running || s.emergency || !s.powered}
          title={tr('運転開始・再開（Ctrl + Enter）', '开始 / 继续运行（Ctrl + Enter）')}
          className="run-btn"
          onClick={begin}
        >
          <Play fill="currentColor" size={18} />
        </button>
        <button
          className="icon-btn"
          aria-label={tr('一時停止', '暂停')}
          disabled={!s.running && !s.jogDir}
          title={tr('一時停止（Space）', '暂停（Space）')}
          onClick={() => s.hold()}
        >
          <Pause fill="currentColor" size={18} />
        </button>
        <button
          className="icon-btn"
          aria-label={tr('リセット', '复位')}
          title={tr('リセット（Esc）', '复位（Esc）')}
          onClick={() => s.press('RESET')}
        >
          <RotateCcw size={18} />
        </button>
      </div>
      <div className="timeline">
        <div>
          <b>{clock(s.elapsed)}</b>
          <span>/</span>
          <span>{clock(duration)}</span>
        </div>
        <progress aria-label={tr('運転進捗', '运行进度')} value={s.progress} max="1" />
      </div>
    </div>
  )
}
export function Scene({ s }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const world = useRef<World | null>(null)
  const triad = useRef<SVGSVGElement>(null)
  const markers = useRef<SVGSVGElement>(null)
  const [points, measure] = useState<Point[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let prev = performance.now(),
      id = 0
    const container = host.current!
    const action = (what: string) => {
      if (what === 'door') s.toggleDoor()
      else if (what === 'panel') s.open('screen')
      else if (what === 'keypad') s.open('keypad')
    }
    const pick = (p: Point) => measure((previous) => (previous?.length === 1 ? [previous[0], p] : [p]))
    try {
      world.current = createWorld(container, s, action, triad.current!, markers.current!, pick)
    } catch (e) {
      console.error(e)
      setError(true)
    }
    const loss = (e: Event) => {
      e.preventDefault()
      s.hold()
      setError(true)
    }
    const restore = () => {
      setError(false)
      s.changed()
    }
    const canvas = container.querySelector('canvas')
    canvas?.addEventListener('webglcontextlost', loss)
    canvas?.addEventListener('webglcontextrestored', restore)
    const frame = (now: number) => {
      const dt = Math.max(0, Math.min(0.5, (now - prev) / 1000))
      prev = now
      if (!document.hidden) {
        s.tick(dt)
        if (!s.dialog || (s.dialog === 'setup' && !s.active && !s.rpm) || s.running || s.jogDir)
          world.current?.frame(dt)
      }
      id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(id)
      canvas?.removeEventListener('webglcontextlost', loss)
      canvas?.removeEventListener('webglcontextrestored', restore)
      world.current?.dispose()
      world.current = null
    }
  }, [s])
  const path = s.showPath ? s.preview : null
  useEffect(() => {
    world.current?.setPath(path, s.showPath)
  }, [s.showPath, path])
  useEffect(() => {
    world.current?.setView(s.view, s.viewId > 0)
  }, [s.viewId, s.view, s])
  useEffect(() => {
    measure(null)
  }, [s.view, s.running, s.jogDir, s.stock.generation, s.stock.revision, s.viseOpen])
  useEffect(() => {
    world.current?.measure(points)
  }, [points])
  const [a, b] = points ?? []
  return (
    <section aria-label={tr('機械シミュレーター', '机床模拟器')} className={'workspace view-' + s.view}>
      <div className={'world' + (points ? ' measuring' : '')} ref={host} />
      <svg ref={markers} className="probe-markers" aria-hidden="true">
        <line stroke="#bc172a" strokeWidth="2" strokeDasharray="4 3" visibility={b ? 'visible' : 'hidden'} />
        {['A', 'B'].map((label, i) => (
          <g key={label} visibility={points?.[i] ? 'visible' : 'hidden'}>
            <circle r="4" fill="#c41b30" stroke="white" strokeWidth="1.5" />
            <path d="M1 -3L9 -14" stroke="#c41b30" />
            <circle cx="12" cy="-19" r="10" fill="#bb2034" stroke="#fff" />
            <text x="12" y="-15" fill="white" fontSize="11" textAnchor="middle" fontWeight="bold">
              {label}
            </text>
          </g>
        ))}
      </svg>
      <div className="view-row">
        <div className="view-switch soft">
          {getViews().map(({ id, icon: Icon, name }) => (
            <button key={id} aria-pressed={s.view === id} onClick={() => s.setView(id as View)}>
              <Icon size={16} />
              <span>{name}</span>
            </button>
          ))}
        </div>
        <button
          className={'soft setup-button' + (s.viseOpen ? ' vise-open' : '')}
          title={tr('ワークの交換・バイスの開閉', '更换工件 / 开闭台虎钳')}
          aria-haspopup="dialog"
          onClick={() => s.open('setup')}
        >
          {s.viseOpen ? <LockKeyholeOpen size={17} /> : <Cuboid size={18} />}
          {tr('段取り', '装夹')}
        </button>
        <div className="panel-options">
          <button
            title={tr('キーを拡大', '放大按键面板')}
            aria-label={tr('キーを拡大', '放大按键面板')}
            className="soft panel-toggle"
            onClick={() => s.open('keypad')}
          >
            <Keyboard size={18} />
          </button>
          <button
            title={s.hidePanel ? tr('操作盤を表示', '显示操作面板') : tr('操作盤を隠す', '隐藏操作面板')}
            aria-label={s.hidePanel ? tr('操作盤を表示', '显示操作面板') : tr('操作盤を隠す', '隐藏操作面板')}
            className="soft panel-toggle"
            onClick={() => {
              s.hidePanel = !s.hidePanel
              s.changed()
            }}
          >
            {s.hidePanel ? <PanelRightOpen size={18} /> : <PanelRightClose size={18} />}
          </button>
        </div>
      </div>
      {s.showControls && (
        <div className="dro">
          <small>
            G{s.modal.wcs} <span>mm</span>
          </small>
          {AXES.map((a) => (
            <div key={a}>
              <b className={a}>{a.toUpperCase()}</b>
              <span>{fmt(s.work[a])}</span>
            </div>
          ))}
        </div>
      )}
      <div className="view-tools">
        <div className="tool-stack soft">
          <button title={tr('ズームイン', '放大')} aria-label={tr('ズームイン', '放大')} onClick={() => world.current?.zoom(0.8)}>
            <Plus />
          </button>
          <button title={tr('ズームアウト', '缩小')} aria-label={tr('ズームアウト', '缩小')} onClick={() => world.current?.zoom(1.25)}>
            <Minus />
          </button>
          <button title={tr('視点をリセット', '重置视角')} aria-label={tr('視点をリセット', '重置视角')} onClick={() => s.setView(s.view)}>
            <Focus />
          </button>
        </div>
        <div className="tool-stack soft">
          <button
            title={s.doorOpen ? tr('ドアを閉じる', '关闭防护门') : tr('ドアを開く', '打开防护门')}
            aria-label={s.doorOpen ? tr('ドアを閉じる', '关闭防护门') : tr('ドアを開く', '打开防护门')}
            aria-pressed={s.doorOpen}
            onClick={() => {
              if (s.view !== 'machine') s.setView('machine')
              s.toggleDoor()
            }}
          >
            {s.doorOpen ? <DoorOpen /> : <DoorClosed />}
          </button>
          <button
            title={tr('工具経路（F3）', '刀具路径（F3）')}
            aria-label={tr('工具経路', '刀具路径')}
            aria-pressed={s.showPath}
            onClick={() => s.toggleSetting(1)}
          >
            <Route />
          </button>
          {s.view === 'top' && (
            <button
              title={tr('加工面の座標・深さと2点間距離', '测量加工面坐标、深度与两点距离')}
              aria-label={tr('加工面を測定', '测量加工面')}
              aria-pressed={!!points}
              disabled={s.running || !!s.jogDir}
              onClick={() => measure(points ? null : [])}
            >
              <Ruler />
            </button>
          )}
          <button
            title={tr('機内照明', '机内照明')}
            aria-label={tr('機内照明', '机内照明')}
            aria-pressed={s.light}
            onClick={() => s.toggleSetting(2)}
          >
            <Lightbulb />
          </button>
        </div>
      </div>
      <svg ref={triad} className="triad" aria-hidden="true" viewBox="-47 -47 94 94">
        {['#d4313c', '#11895a', '#216fd0'].map((color, i) => (
          <g key={color} data-axis={i}>
            <line stroke={color} strokeWidth="2.55" strokeLinecap="round" />
            <g>
              <circle r="9.2" fill={color} />
              <text y="3.85" fill="white" fontSize="11" fontWeight="700" textAnchor="middle">
                {'XYZ'[i]}
              </text>
            </g>
          </g>
        ))}
        <circle r="4" fill="#596577" />
      </svg>
      {error && (
        <div className="view-error">
          {tr(
            '3D 表示には WebGL 2 が必要です。ブラウザのハードウェアアクセラレーションを確認してください。',
            '3D 视图需要 WebGL 2 支持，请检查浏览器的硬件加速设置。',
          )}
        </div>
      )}
      {points && s.view === 'top' && !s.alarm && !s.emergency ? (
        <div className="probe soft" role="status">
          <div>
            <b>{tr('素材上面中心基準 · mm', '以毛坯顶面中心为基准 · mm')}</b>
            <button aria-label={tr('測定を終了', '结束测量')} title={tr('測定を終了', '结束测量')} onClick={() => measure(null)}>
              <X size={16} />
            </button>
          </div>
          {!a && <span>{tr('ワーク上で測る点を選択', '在工件上点击要测量的点')}</span>}
          {points.map((p, i) => (
            <code key={i}>
              {i ? 'B' : 'A'}　X {fmt(p.x, 2)}　Y {fmt(p.y, 2)}　Z {fmt(p.z, 2)}
            </code>
          ))}
          {a && !b && <span>{tr('もう1点選ぶと距離を表示', '再选 1 点以显示距离')}</span>}
          {b && (
            <code className="delta">
              {tr('XY 距離 ', 'XY 距离 ')}
              {fmt(Math.hypot(a.x - b.x, a.y - b.y), 2)}　ΔZ {fmt(b.z - a.z, 2)}
            </code>
          )}
        </div>
      ) : (
        s.message && (
          <div role="status" className={'feedback ' + (s.emergency || s.alarm ? 'error' : '')}>
            <CircleAlert size={17} />
            {s.message}
          </div>
        )
      )}
      {s.hidePanel && (
        <button className="stop-cover soft" onClick={() => s.press('EMERGENCY STOP')}>
          <OctagonAlert />
          {s.emergency ? tr('非常停止解除', '解除急停') : tr('非常停止', '急停')}
        </button>
      )}
      <Playback s={s} />
    </section>
  )
}

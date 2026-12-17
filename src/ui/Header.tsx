import { useEffect, useState } from 'react'
import { ChevronDown, CircleHelp, Gauge, Maximize, Minimize, Settings2, Volume2, VolumeX } from 'lucide-react'
import { type Pendant } from '../panel/pendant'
import { getLocale, setLocale, tr } from '../i18n'

export function Header({ s }: { s: Pendant }) {
  const [full, setFull] = useState(false)
  useEffect(() => {
    const listener = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', listener)
    return () => document.removeEventListener('fullscreenchange', listener)
  }, [])
  const fullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      s.inform(tr('このブラウザでは全画面表示を利用できません', '当前浏览器不支持全屏显示'))
    }
  }
  return (
    <header className="app-header">
      <div className="identity">
        <svg className="wordmark" viewBox="0 0 105 40" aria-label="Haas">
          <g fill="currentColor" transform="translate(18 3) skewX(-26)">
            <path d="M1 2H9V13H16V2H24V33H16V20H9V33H1V20H-8L-7 13H1Z" />
            <path fillRule="evenodd" d="M25 33L29 2H45L49 33H41L40 26H34L33 33ZM35 20H40L38.5 8H36.5Z" />
            <path fillRule="evenodd" d="M50 33L54 2H70L74 33H66L65 26H59L58 33ZM60 20H65L63.5 8H61.5Z" />
            <path d="M96 2H80Q75 2 75 7V16Q75 20 80 20H87V26H76V33H90Q95 33 95 28V18Q95 13 90 13H83V9H96Z" />
          </g>
        </svg>
        <span className="separator" />
        <h1>
          VF-2 <span>Simulator</span>
        </h1>
      </div>
      <div role="status" className={'state state-' + (s.viseOpen && s.ok && !s.active ? 'hold' : s.status)}>
        <i />
        {s.statusText}
      </div>
      <nav className="utilities" aria-label={tr('シミュレーター', '模拟器')}>
        <label className="speed">
          <Gauge />
          <b>{s.speed}×</b>
          <ChevronDown size={14} />
          <select
            title={tr('シミュレーション速度', '仿真速度')}
            aria-label={tr('シミュレーション速度', '仿真速度')}
            value={s.speed}
            onChange={(e) => {
              s.speed = Number(e.target.value)
              e.currentTarget.blur()
              s.changed()
            }}
          >
            {[0.25, 0.5, 1, 2, 5, 10, 20].map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        </label>
        <button
          className="audio icon-btn"
          title={s.sound ? tr('消音', '静音') : tr('音を有効にする', '开启声音')}
          aria-label={tr('サウンド', '声音')}
          aria-pressed={s.sound}
          onClick={() => s.toggleSetting(3)}
        >
          {s.sound ? <Volume2 /> : <VolumeX />}
        </button>
        <button className="icon-btn" aria-label={tr('設定', '设置')} title={tr('設定', '设置')} onClick={() => s.open('settings')}>
          <Settings2 />
        </button>
        <span className="separator" />
        <div className="lang-switch" role="group" aria-label={tr('表示言語', '显示语言')}>
          <button aria-pressed={getLocale() === 'ja'} onClick={() => setLocale('ja')}>
            日本語
          </button>
          <button aria-pressed={getLocale() === 'zh-CN'} onClick={() => setLocale('zh-CN')}>
            中文
          </button>
        </div>
        <button className="help" aria-label={tr('操作ガイド', '操作指南')} onClick={() => s.open('help')}>
          <CircleHelp />
          <span>{tr('操作ガイド', '操作指南')}</span>
        </button>
        {document.fullscreenEnabled && (
          <button
            className="full-btn icon-btn"
            title={tr('全画面表示', '全屏显示')}
            aria-label={tr('全画面表示', '全屏显示')}
            onClick={fullscreen}
          >
            {full ? <Minimize /> : <Maximize />}
          </button>
        )}
      </nav>
    </header>
  )
}

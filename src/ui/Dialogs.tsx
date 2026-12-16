import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  Check,
  ChevronRight,
  CircleAlert,
  FileCode2,
  FilePlus2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { type Pendant } from '../panel/pendant'
import { KeypadView } from '../panel/Controls'
import { Screen } from '../panel/Screen'
import { programTitle } from '../cnc/programs'
import { MAX_CHARS, planProgram, ProgramError } from '../cnc/planner'
import { clock, fmt } from '../cnc/machine'
import './dialogs.css'

type Props = { s: Pendant }
export async function importFile(s: Pendant, file: File) {
  if (s.locked) return
  if (file.size > MAX_CHARS) return s.inform('上限は 512 KiB です')
  try {
    const text = (await file.text()).replace(/\r\n?/g, '\n').trim()
    if (!text || /\x00|\uFFFD/.test(text)) return s.inform('UTF-8 の NC テキストを指定してください')
    if (s.active) return
    s.tempFile = { name: file.name, text }
    s.open('editor')
  } catch {
    s.inform('ファイルを読み込めませんでした')
  }
}
function Programs({ s }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const load = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0]
    if (selected) void importFile(s, selected)
    e.target.value = ''
  }
  return (
    <>
      <p className="modal-intro">
        プログラムを選ぶと MEMORY に読み込みます。実行には CYCLE START を押してください。
      </p>
      <div className="program-library">
        {s.library.map((program, i) => (
          <div key={i} className={'library-row ' + (i === s.index ? 'current' : '')}>
            <button disabled={s.active} onClick={() => s.select(i)}>
              <FileCode2 />
              <span>
                <b>{program.name}</b>
                <span>{programTitle(program.text) || 'NC プログラム'}</span>
              </span>
              {s.index === i && (
                <small>
                  <Check size={14} />
                  選択中
                </small>
              )}
              <ChevronRight size={17} />
            </button>
            {i >= s.samples.length && (
              <button
                disabled={s.active}
                title="削除"
                aria-label={program.name + ' を削除'}
                onClick={() => {
                  s.setMode('LIST')
                  s.listIndex = i
                  s.returnDialog = 'programs'
                  s.open('erase')
                }}
              >
                <Trash2 size={17} />
              </button>
            )}
          </div>
        ))}
      </div>
      <input type="file" ref={file} onChange={load} accept=".nc,.txt,.cnc,.gcode,.tap,.ngc" hidden />
      <div className="dialog-actions">
        <button
          className="secondary"
          disabled={s.active}
          onClick={() => {
            s.tempFile = { name: 'O00001.nc', text: '%\nO00001\nG90 G21 G54\n\nM30\n%' }
            s.open('editor')
          }}
        >
          <FilePlus2 />
          新規作成
        </button>
        <button className="primary" disabled={s.active} onClick={() => file.current?.click()}>
          <Upload />
          ファイルから読み込む
        </button>
      </div>
      {s.active && (
        <p className="message-note">一時停止中です。選択を変更するには RESET で運転を終了してください。</p>
      )}
      {s.notice && <p className="message-note">{s.notice}</p>}
    </>
  )
}
function Editor({ s }: Props) {
  const file = s.tempFile ?? { name: s.fileName, text: s.source }
  const mdi = !s.tempFile && s.mode === 'MDI'
  const copy = !!s.tempFile || (!mdi && s.index < s.samples.length)
  const [name, setName] = useState(file.name)
  const [value, set] = useState(file.text)
  const [row, setRow] = useState(1)
  const area = useRef<HTMLTextAreaElement>(null)
  const lines = useRef<HTMLDivElement>(null)
  const check = useMemo(() => {
    try {
      const p = planProgram(value, s)
      return { ok: true, msg: p.blocks.length + ' ブロック · 標準時間 ' + clock(p.seconds), line: 0 }
    } catch (e) {
      if (e instanceof ProgramError)
        return { ok: false, msg: 'L' + (e.line + 1) + ' · ' + e.message, line: e.line }
      throw e
    }
  }, [s, value])
  const submit = () => {
    if (s.active || value.length > MAX_CHARS) return
    if (mdi) {
      s.mdi = value.trim()
      s.setMode('MDI')
      s.close()
    } else if (copy) s.addFile({ name, text: value.trim() })
    else {
      s.saveEdited(value.trim())
      s.select(s.index)
    }
  }
  const focusLine = (index: number) => {
    const el = area.current!
    index = Math.min(index, el.value.split('\n').length - 1)
    const offset = el.value
      .split('\n')
      .slice(0, index)
      .reduce((sum, line) => sum + line.length + 1, 0)
    el.focus()
    el.setSelectionRange(offset, offset + el.value.split('\n')[index].length)
    el.scrollTop = Math.max(0, (index - 3) * 22)
  }
  useEffect(() => {
    if (s.alarmLine !== null && !s.tempFile) focusLine(s.alarmLine)
  }, [s])
  return (
    <>
      <label className="file-name">
        ファイル名
        <input value={name} disabled={!copy} onChange={(e) => setName(e.target.value)} maxLength={96} />
      </label>
      <div className="editor">
        <div ref={lines} className="editor-lines" aria-hidden="true">
          {Array.from({ length: Math.min(10000, value.split('\n').length) }, (_, i) => (
            <span key={i} className={!check.ok && check.line === i ? 'bad' : row === i + 1 ? 'focused' : ''}>
              {i + 1}
            </span>
          ))}
        </div>
        <textarea
          ref={area}
          value={value}
          wrap="off"
          autoFocus
          spellCheck={false}
          aria-label="Gコード"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
              e.preventDefault()
              submit()
            }
          }}
          onScroll={(e) => {
            lines.current!.scrollTop = e.currentTarget.scrollTop
          }}
          onSelect={(e) =>
            setRow(e.currentTarget.value.slice(0, e.currentTarget.selectionStart).split('\n').length)
          }
          onChange={(e) => set(e.target.value)}
        />
      </div>
      <button
        className={'validation ' + (check.ok ? 'valid' : 'invalid')}
        disabled={check.ok}
        onClick={() => focusLine(check.line)}
      >
        {check.ok ? <Check size={16} /> : <CircleAlert size={16} />}
        {check.msg}
      </button>
      <p className="modal-intro">
        {mdi ? 'MDI の内容を置き換えます。' : 'このブラウザ内に保存します。'}{' '}
        構文と軸範囲の確認は、実機での加工可否を保証しません。
      </p>
      <div className="dialog-actions">
        <button className="secondary" onClick={() => s.close()}>
          キャンセル
        </button>
        <button
          className="primary"
          disabled={s.active || value.length > MAX_CHARS || !value.trim()}
          onClick={submit}
        >
          <Check />
          {mdi ? 'MDI に反映' : copy ? '新規保存して選択' : '保存して選択'}
        </button>
      </div>
    </>
  )
}
function Settings({ s }: Props) {
  const options = [
    ['運転開始時に加工部を表示', s.autoCamera],
    ['工具経路を重ねて表示', s.showPath],
    ['機内照明', s.light],
    ['操作音・主軸音', s.sound],
    ['3D 上に座標を表示', s.showControls],
  ] as const
  return (
    <>
      <div className="option-list">
        {options.map(([label, value], i) => (
          <button
            key={label}
            role="switch"
            aria-checked={value}
            onClick={() => {
              if (i === 4) {
                s.showControls = !s.showControls
                s.changed()
              } else s.toggleSetting(i)
            }}
          >
            {label}
            <span className="toggle" />
          </button>
        ))}
      </div>
      <div className="material-readout">
        <b>ワーク　160 × 100 × 32 mm</b>
        <span>除去体積　{fmt(s.stock.removed / 1000, 2)} cm³</span>
        <button
          className="secondary"
          disabled={!s.canRestore || s.toolInBlank}
          onClick={() => s.open('reset')}
        >
          <RotateCcw />
          ワークを交換
        </button>
      </div>
      {!s.canRestore ? (
        <p className="message-note">機械を復帰して RESET を押すと、ワーク交換と初期化ができます。</p>
      ) : (
        s.toolInBlank && (
          <p className="message-note">
            工具が新しい素材と重なるため、交換するには工具を上げるか、初期状態に戻してください。
          </p>
        )
      )}
      <button className="secondary" disabled={!s.canRestore} onClick={() => s.open('restore')}>
        <RotateCcw />
        機械とワークを初期状態に戻す
      </button>
      <p className="modal-intro">
        独立した教育用シミュレーターです。実機接続・加工条件の検証には対応していません。
      </p>
    </>
  )
}
const instructions = [
  [
    'サンプルを実行',
    [
      [
        '開始',
        '左下の再生ボタンか、操作盤の緑色の CYCLE START を押します。初期状態は電源オン・原点復帰済みです。',
      ],
      [
        '一時停止',
        'FEED HOLD で送りを止めます。主軸は回転を続け、CYCLE START で再開します。RESET は実行を中止します。',
      ],
      ['非常停止', '赤い非常停止ボタンを押すと主軸も止まります。再度押して解除し、RESET で復帰します。'],
      [
        '観察',
        'ドラッグで回転、右ドラッグで平行移動、ホイールでズーム。視点ボタンで構図を戻せます。設定から材料を交換できます。',
      ],
      [
        '加工面の測定',
        '停止中に上面の定規ボタンを押し、ワーク上で2点を選択。元の素材上面中心を基準に、0.25 mm ごとの格子から座標と深さを読みます。',
      ],
      ['電源再投入', 'POWER OFF → POWER ON の後はドアを閉じ、POWER UP で全軸を原点に戻します。'],
      [
        'やり直し',
        'RESET は軸位置と切削結果を保持します。最初から試すには、設定で「機械とワークを初期状態に戻す」を選びます。',
      ],
    ],
  ],
  [
    'ジョグと補正',
    [
      [
        '手動送り',
        'HANDLE JOG でモードを切り替えます。±X・±Y・±Z を押して軸を選び、ハンドルをドラッグして送ります。軸キーの長押しも使えます。',
      ],
      [
        '目盛り',
        'HANDLE JOG の右4キーは左から 0.001 / 0.01 / 0.1 / 1 mm です。JOG LOCK は再度押すか FEED HOLD で解除します。',
      ],
      [
        '座標と補正',
        'POSITION で座標表、OFFSET で工具長・ワーク補正を表示。セルを選び、数値と ENTER で設定します。初期 G54 は素材上面の中心です。',
      ],
      [
        '工具径補正',
        'G41 / G42 の D 番号に対応する Dia と右端の Wear が経路に反映されます。サンプル O01004 では T03 の値を使います。',
      ],
      [
        '測定',
        'ワーク補正の対象セルで PART ZERO SET、工具補正では TOOL OFFSET MEASURE で現在位置を登録します。工具の実寸は固定です。',
      ],
    ],
  ],
  [
    '編集・手動入力',
    [
      [
        'プログラム',
        '左下のファイル名から選択・新規作成・読み込みができます。鉛筆で編集します。読み込みだけでは動きません。',
      ],
      [
        'MDI',
        'MDI を押し、例として G90 G00 X20 Y10 を入力。ENTER で行を追加し、CYCLE START で実行します。ERASE PROGRAM で消去できます。',
      ],
      [
        'EDIT',
        'カーソルで行を選び、入力して INSERT で次行に挿入、ALTER で置換。DELETE で行削除、UNDO で復元します。MEMORY で運転に戻ります。',
      ],
      [
        '経路確認',
        'GRAPHICS → CYCLE START で液晶上に描画します。PROGRAM で戻ります。SINGLE BLOCK で1行ずつ進めます。',
      ],
      [
        '保存先',
        'エディターで保存したプログラムはブラウザのローカルストレージに保存します。サンプルへのキー編集と MDI は一時的です。',
      ],
    ],
  ],
  [
    'ショートカット',
    [
      ['Ctrl / ⌘ + Enter', 'CYCLE START'],
      ['Space', 'FEED HOLD（運転中）'],
      ['Esc', 'RESET / ダイアログを閉じる'],
      ['Shift + Esc', '非常停止'],
      ['↑ ↓ ← →', 'カーソル移動。ジョグ時は X / Y 軸送り'],
      ['PageUp / PageDown', 'ページ移動。ジョグ時は Z 軸送り'],
      ['F1 / F2', 'プログラム一覧 / エディター'],
      ['F3 / F4', '工具経路 / 画面拡大'],
    ],
  ],
] as const
function Help() {
  const [tab, choose] = useState(0)
  return (
    <>
      <div className="guide-tabs">
        {instructions.map(([name], i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => choose(i)}>
            {name}
          </button>
        ))}
      </div>
      <dl className="steps">
        {instructions[tab][1].map(([title, desc]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>{desc}</dd>
          </div>
        ))}
      </dl>
      <p className="modal-intro">
        Haas
        公式ソフトではありません。Gコードは一部に対応し、干渉判定と材料除去は簡易モデルです。実機の安全確認や加工の検証には使えません。
      </p>
    </>
  )
}
function Expanded({ s }: Props) {
  const actions = ['PROGRAM', 'POSITION', 'OFFSET', 'CURRENT COMMANDS', 'GRAPHICS', 'ALARMS', 'SETTING']
  return (
    <>
      <div className="expanded-lcd">
        <Screen s={s} expanded />
      </div>
      <div className="expanded-keys">
        {actions.map((name) => (
          <button key={name} onClick={() => s.press(name)}>
            {name}
          </button>
        ))}
      </div>
      <div className="dialog-actions">
        <button className="secondary danger" onClick={() => s.press('EMERGENCY STOP')}>
          {s.emergency ? '停止解除' : '非常停止'}
        </button>
        <button className="secondary" onClick={() => s.press('RESET')}>
          <RotateCcw />
          RESET
        </button>
        <button className="secondary" onClick={() => s.press('FEED HOLD')}>
          <Pause />
          FEED HOLD
        </button>
        <button className="primary" onClick={() => s.press('CYCLE START')}>
          <Play />
          CYCLE START
        </button>
      </div>
    </>
  )
}
function Confirm({ s }: Props) {
  const release = s.dialog === 'release',
    erase = s.dialog === 'erase',
    restore = s.dialog === 'restore'
  const name = s.mode === 'MDI' ? 'MDI' : s.library[s.listIndex]?.name
  const message = restore
    ? '軸位置、工具、補正値、加工数と材料を初期状態に戻します。選択中のプログラム、保存済みファイル、MDI の内容は保持します。'
    : release
      ? '主軸から T' + s.modal.tool + ' を取り外しますか？'
      : erase
        ? name + ' を消去しますか？'
        : 'これまでの切削結果を消去し、新しい材料に交換しますか？ 軸位置と補正値は維持します。'
  const cannotReplace = s.dialog === 'reset' && (!s.canRestore || s.toolInBlank)
  const execute = () => {
    if (restore) return s.restore()
    if (erase) return s.erase()
    if (release) {
      s.modal.tool = 0
      s.modal.h = 0
      s.close()
    } else s.replaceStock()
  }
  return (
    <>
      <p className="confirm-message">{message}</p>
      {cannotReplace && (
        <p className="message-note">
          {s.canRestore
            ? '工具が素材の内側です。設定から初期状態に戻せます。'
            : '機械を復帰して RESET を押してください。'}
        </p>
      )}
      <div className="dialog-actions">
        <button className="secondary" onClick={() => s.close()}>
          キャンセル
        </button>
        <button className="primary" disabled={cannotReplace} onClick={execute}>
          {restore ? '初期状態に戻す' : release ? '取り外す' : erase ? '消去する' : '交換する'}
        </button>
      </div>
    </>
  )
}
const titles = {
  keypad: '拡大キー',
  screen: 'コントロール画面',
  editor: 'プログラム編集',
  programs: 'プログラム',
  settings: '設定',
  help: '操作ガイド',
  reset: 'ワークの交換',
  restore: '機械とワークの初期化',
  erase: 'プログラムの消去',
  release: '工具の取り外し',
}
function Modal({ s, children }: Props & { children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className={'modal modal-' + s.dialog}
      aria-label={titles[s.dialog!]}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        s.close()
      }}
      onClick={(e) => {
        if (e.target === ref.current && s.dialog !== 'editor') s.close()
      }}
    >
      <div className="modal-body">
        <div className="dialog-title">
          <h2>{titles[s.dialog!]}</h2>
          <button className="icon-btn" aria-label="閉じる" onClick={() => s.close()}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Dialogs({ s }: Props) {
  const content =
    s.dialog === 'keypad'
      ? KeypadView
      : s.dialog === 'editor'
        ? Editor
        : s.dialog === 'programs'
          ? Programs
          : s.dialog === 'settings'
            ? Settings
            : s.dialog === 'help'
              ? Help
              : s.dialog === 'screen'
                ? Expanded
                : Confirm
  const Content = content
  return s.dialog ? (
    <Modal key={s.dialog} s={s}>
      <Content s={s} />
    </Modal>
  ) : null
}

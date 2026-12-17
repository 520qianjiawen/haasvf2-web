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
import { clock } from '../cnc/machine'
import { Setup } from './Setup'
import { tr } from '../i18n'
import './dialogs.css'

type Props = { s: Pendant }
export async function importFile(s: Pendant, file: File) {
  if (s.locked) return
  if (file.size > MAX_CHARS) return s.inform(tr('上限は 512 KiB です', '文件大小上限为 512 KiB'))
  try {
    const text = (await file.text()).replace(/\r\n?/g, '\n').trim()
    if (!text || /\x00|\uFFFD/.test(text))
      return s.inform(tr('UTF-8 の NC テキストを指定してください', '请选择 UTF-8 编码的 NC 文本文件'))
    if (s.active) return
    s.tempFile = { name: file.name, text }
    s.open('editor')
  } catch {
    s.inform(tr('ファイルを読み込めませんでした', '无法读取文件'))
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
        {tr(
          'プログラムを選ぶと MEMORY に読み込みます。実行には CYCLE START を押してください。',
          '选择程序后会载入 MEMORY，按 CYCLE START 开始执行。',
        )}
      </p>
      <div className="program-library">
        {s.library.map((program, i) => (
          <div key={i} className={'library-row ' + (i === s.index ? 'current' : '')}>
            <button disabled={s.active} onClick={() => s.select(i)}>
              <FileCode2 />
              <span>
                <b>{program.name}</b>
                <span>{programTitle(program.text) || tr('NC プログラム', 'NC 程序')}</span>
              </span>
              {s.index === i && (
                <small>
                  <Check size={14} />
                  {tr('選択中', '已选中')}
                </small>
              )}
              <ChevronRight size={17} />
            </button>
            {i >= s.samples.length && (
              <button
                disabled={s.active}
                title={tr('削除', '删除')}
                aria-label={tr(program.name + ' を削除', '删除 ' + program.name)}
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
          {tr('新規作成', '新建程序')}
        </button>
        <button className="primary" disabled={s.active} onClick={() => file.current?.click()}>
          <Upload />
          {tr('ファイルから読み込む', '从文件导入')}
        </button>
      </div>
      {s.active && (
        <p className="message-note">
          {tr(
            '一時停止中です。選択を変更するには RESET で運転を終了してください。',
            '当前已暂停。如需切换程序，请按 RESET 结束运行。',
          )}
        </p>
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
      return {
        ok: true,
        msg: p.blocks.length + tr(' ブロック · 標準時間 ', ' 程序段 · 标准耗时 ') + clock(p.seconds),
        line: 0,
      }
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
        {tr('ファイル名', '文件名')}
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
          aria-label={tr('Gコード', 'G 代码')}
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
        {mdi
          ? tr('MDI の内容を置き換えます。', '将替换当前 MDI 内容。')
          : tr('このブラウザ内に保存します。', '将保存在当前浏览器中。')}{' '}
        {tr(
          '構文と軸範囲の確認は、実機での加工可否を保証しません。',
          '语法与轴行程校验不保证真实机床可安全加工。',
        )}
      </p>
      <div className="dialog-actions">
        <button className="secondary" onClick={() => s.close()}>
          {tr('キャンセル', '取消')}
        </button>
        <button
          className="primary"
          disabled={s.active || value.length > MAX_CHARS || !value.trim()}
          onClick={submit}
        >
          <Check />
          {mdi
            ? tr('MDI に反映', '应用到 MDI')
            : copy
              ? tr('新規保存して選択', '另存并选中')
              : tr('保存して選択', '保存并选中')}
        </button>
      </div>
    </>
  )
}
function Settings({ s }: Props) {
  const options = [
    [tr('運転開始時に加工部を表示', '启动运行时自动聚焦加工区'), s.autoCamera],
    [tr('工具経路を重ねて表示', '叠加显示刀具路径'), s.showPath],
    [tr('機内照明', '机内照明'), s.light],
    [tr('操作音・主軸音', '操作音与主轴音'), s.sound],
    [tr('3D 上に座標を表示', '在 3D 视图中显示坐标'), s.showControls],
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
      <p className="modal-intro">
        {tr(
          'ワークの交換とバイスの開閉は、3D 画面の「段取り」から行えます。',
          '更换工件与开闭台虎钳请在 3D 视图的「装夹」中操作。',
        )}
      </p>
      {!s.canRestore && (
        <p className="message-note">
          {tr(
            '機械を復帰して RESET を押すと初期化できます。',
            '请先恢复机床状态并按 RESET 后再执行初始化。',
          )}
        </p>
      )}
      <button className="secondary" disabled={!s.canRestore} onClick={() => s.open('restore')}>
        <RotateCcw />
        {tr('機械とワークを初期状態に戻す', '将机床与工件恢复为初始状态')}
      </button>
      <p className="modal-intro">
        {tr(
          '独立した教育用シミュレーターです。実機接続・加工条件の検証には対応していません。',
          '本软件为独立教学模拟器，不支持连接真实机床或验证切削参数。',
        )}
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
      ['観察', 'ドラッグで回転、右ドラッグで平行移動、ホイールでズーム。視点ボタンで構図を戻せます。'],
      [
        '段取り',
        '3D 画面の「段取り」で寸法と材質を選び、「バイスを開く」→「交換して固定」の順に押します。加工結果を残して締め直す場合は「バイスを閉じる」を押します。原点や工具補正は変わりません。',
      ],
      [
        '加工面の測定',
        '停止中に上面の定規ボタンを押し、ワーク上で2点を選択。元の素材上面中心を基準に、最大 0.25 mm 間隔の格子から座標と深さを読みます。',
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
const instructionsZh = [
  [
    '运行示例',
    [
      ['开始', '点击左下角播放按钮或操作面板的绿色 CYCLE START。默认已上电并完成回零。'],
      ['暂停', 'FEED HOLD 会暂停进给，主轴继续旋转，再按 CYCLE START 恢复。RESET 会中止运行。'],
      ['急停', '按下红色急停按钮会同时停止主轴；再次按下解除，然后按 RESET 恢复。'],
      ['观察', '拖动旋转、右键拖动平移、滚轮缩放；点击视角按钮可重置构图。'],
      ['装夹', '在 3D 视图点击「装夹」设置尺寸与材质，依次点击「打开台虎钳」→「更换并夹紧」。如需保留切削结果并重新夹紧，请点击「关闭台虎钳」。原点与刀具偏置保持不变。'],
      ['测量', '停止状态下点击俯视视角的标尺按钮，在工件上依次选择两点。以原始毛坯顶面中心为基准，从最大 0.25 mm 间距网格读取坐标与深度。'],
      ['重新上电', '执行 POWER OFF → POWER ON 后关闭防护门，按 POWER UP 执行全轴回零。'],
      ['重新开始', 'RESET 会保留轴位置和切削结果。如需从头开始，请在设置中选择「将机床与工件恢复为初始状态」。'],
    ],
  ],
  [
    '点动与偏置',
    [
      ['手动进给', '按 HANDLE JOG 切换模式，按 ±X / ±Y / ±Z 选择坐标轴后拖动电子手轮，也可长按轴键连续进给。'],
      ['步距刻度', 'HANDLE JOG 右侧 4 个按键从左至右为 0.001 / 0.01 / 0.1 / 1 mm。再次按 JOG LOCK 或按 FEED HOLD 解除锁定。'],
      ['坐标与偏置', 'POSITION 显示坐标表，OFFSET 显示刀具与工件偏置。选中单元格输入数值并按 ENTER 确认。初始 G54 为毛坯顶面中心。'],
      ['刀具半径补偿', 'G41 / G42 对应的 D 号 Dia 与右侧 Wear 会作用于路径。示例 O01004 使用 T03 的参数。'],
      ['对刀测量', '在工件偏置单元格按 PART ZERO SET，在刀具偏置中按 TOOL OFFSET MEASURE 可登记当前位置。虚拟刀具实物尺寸固定。'],
    ],
  ],
  [
    '编辑与 MDI',
    [
      ['程序管理', '通过左下角文件名选择、新建或导入程序，点击铅笔图标编辑。仅导入不会自动启动。'],
      ['MDI', '按 MDI 后输入例如 G90 G00 X20 Y10，按 ENTER 添加行，按 CYCLE START 执行。可用 ERASE PROGRAM 清空。'],
      ['EDIT', '用光标选中行，INSERT 在下行插入，ALTER 替换，DELETE 删除，UNDO 撤销。按 MEMORY 返回运行模式。'],
      ['路径预览', 'GRAPHICS → CYCLE START 可在 LCD 上绘制路径，按 PROGRAM 返回；SINGLE BLOCK 可单段执行。'],
      ['保存位置', '在编辑器中保存的程序会存于浏览器 LocalStorage；对示例程序的面板按键编辑和 MDI 均为临时数据。'],
    ],
  ],
  [
    '快捷键',
    [
      ['Ctrl / ⌘ + Enter', 'CYCLE START'],
      ['Space', 'FEED HOLD（运行中）'],
      ['Esc', 'RESET / 关闭对话框'],
      ['Shift + Esc', '急停'],
      ['↑ ↓ ← →', '移动光标；点动模式下移动 X / Y 轴'],
      ['PageUp / PageDown', '翻页；点动模式下移动 Z 轴'],
      ['F1 / F2', '程序列表 / 编辑器'],
      ['F3 / F4', '刀具路径 / 放大屏幕'],
    ],
  ],
] as const
function Help() {
  const [tab, choose] = useState(0)
  const list = tr('ja', 'zh') === 'zh' ? instructionsZh : instructions
  return (
    <>
      <div className="guide-tabs">
        {list.map(([name], i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => choose(i)}>
            {name}
          </button>
        ))}
      </div>
      <dl className="steps">
        {list[tab][1].map(([title, desc]) => (
          <div key={title}>
            <dt>{title}</dt>
            <dd>{desc}</dd>
          </div>
        ))}
      </dl>
      <p className="modal-intro">
        {tr(
          'Haas 公式ソフトではありません。Gコードは一部に対応し、干渉判定と材料除去は簡易モデルです。実機の安全確認や加工の検証には使えません。',
          '本软件非 Haas 官方软件，仅支持部分 G 代码，干涉检测与材料去除均为简化模型，不能用于真实机床安全确认或加工验证。',
        )}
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
          {s.emergency ? tr('停止解除', '解除急停') : tr('非常停止', '急停')}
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
    ? tr(
        '軸位置、工具、補正値、加工数、バイスと材料を初期状態に戻します。選択中のプログラム、保存済みファイル、MDI の内容は保持します。',
        '将各轴位置、刀具、偏置值、件数、台虎钳与材料恢复为初始状态。当前选中程序、已保存文件及 MDI 内容会保留。',
      )
    : release
      ? tr('主軸から T' + s.modal.tool + ' を取り外しますか？', '确定从主轴卸下 T' + s.modal.tool + ' 吗？')
      : tr(name + ' を消去しますか？', '确定删除 ' + name + ' 吗？')
  const execute = () => {
    if (restore) return s.restore()
    if (erase) return s.erase()
    if (release) {
      s.modal.tool = 0
      s.modal.h = 0
      s.close()
    }
  }
  return (
    <>
      <p className="confirm-message">{message}</p>
      <div className="dialog-actions">
        <button className="secondary" onClick={() => s.close()}>
          {tr('キャンセル', '取消')}
        </button>
        <button className="primary" disabled={restore && !s.canRestore} onClick={execute}>
          {restore ? tr('初期状態に戻す', '恢复初始状态') : release ? tr('取り外す', '卸下') : tr('消去する', '删除')}
        </button>
      </div>
    </>
  )
}
const getTitles = () => ({
  keypad: tr('拡大キー', '放大按键面板'),
  screen: tr('コントロール画面', '控制屏幕'),
  editor: tr('プログラム編集', '编辑程序'),
  programs: tr('プログラム', '程序列表'),
  settings: tr('設定', '设置'),
  help: tr('操作ガイド', '操作指南'),
  setup: tr('段取り', '装夹'),
  restore: tr('機械とワークの初期化', '初始化机床与工件'),
  erase: tr('プログラムの消去', '删除程序'),
  release: tr('工具の取り外し', '卸载刀具'),
})
function Modal({ s, children }: Props & { children: ReactNode }) {
  const titles = getTitles()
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
          <button className="icon-btn" aria-label={tr('閉じる', '关闭')} onClick={() => s.close()}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
const dialogs = {
  keypad: KeypadView,
  editor: Editor,
  programs: Programs,
  settings: Settings,
  setup: Setup,
  help: Help,
  screen: Expanded,
  release: Confirm,
  restore: Confirm,
  erase: Confirm,
}
export function Dialogs({ s }: Props) {
  if (!s.dialog) return null
  const Content = dialogs[s.dialog]
  return (
    <Modal key={s.dialog} s={s}>
      <Content s={s} />
    </Modal>
  )
}

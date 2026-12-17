import { useState } from 'react'
import { Check, CircleAlert, Crosshair, LockKeyhole, LockKeyholeOpen, RotateCcw } from 'lucide-react'
import { DEFAULT_BLANK, MATERIALS, fmt, materialLabel, stockOrigin, subtract, type Blank } from '../cnc/machine'
import { DIMENSIONS, blankError, dimensionLabel } from '../cnc/stock'
import { tr } from '../i18n'
import type { Pendant } from '../panel/pendant'
import { finishes } from '../scene/materials'
import './setup.css'

const color = (id: Blank['material']) => '#' + finishes[id].top.toString(16).padStart(6, '0')
const dimensions = (b: Blank) => [b.width, b.depth, b.height].join(' × ') + ' mm'
const fields = (b: Blank) => ({ width: String(b.width), depth: String(b.depth), height: String(b.height) })

// A dimensioned drawing of the draft. The mounted stock is untouched until the operator confirms.
function Drawing({ blank }: { blank: Blank }) {
  const { width: w, depth: d, height: h } = blank
  const scale = Math.min(206 / (w + d * 0.67), 114 / (w * 0.29 + d * 0.49 + h))
  const dx = w * scale,
    dy = d * scale,
    dz = h * scale
  const x = (302 - dx - dy * 0.67) / 2 + 3
  const y = (192 - dx * 0.29 + dy * 0.49 - dz) / 2
  const a = [x, y],
    b = [x + dx, y + dx * 0.29],
    c = [b[0] + dy * 0.67, b[1] - dy * 0.49],
    e = [x + dy * 0.67, y - dy * 0.49]
  const bottom = ([x, y]: number[]) => [x, y + dz]
  const poly = (...pts: number[][]) => pts.join(' ')
  function dimension(p: number[], q: number[], tx: number, ty: number, label: string) {
    const x1 = p[0] + tx,
      y1 = p[1] + ty,
      x2 = q[0] + tx,
      y2 = q[1] + ty
    const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
    return (
      <g>
        <path d={`M${p}L${x1},${y1}L${x2},${y2}L${q}`} fill="none" stroke="#8797aa" strokeWidth=".85" />
        <circle cx={x1} cy={y1} r="1.6" fill="#526379" />
        <circle cx={x2} cy={y2} r="1.6" fill="#526379" />
        <text
          transform={`translate(${(x1 + x2) / 2} ${(y1 + y2) / 2}) rotate(${angle})`}
          y="4"
          textAnchor="middle"
          fontWeight="650"
          fontSize="12"
          fill="#33445a"
          stroke="#f4f7fa"
          strokeWidth="5"
          paintOrder="stroke"
        >
          {label}
        </text>
      </g>
    )
  }
  return (
    <svg
      className="blank-drawing"
      viewBox="0 0 302 206"
      role="img"
      aria-label={tr('交換後の寸法図　', '更换后尺寸图　') + dimensions(blank)}
    >
      <defs>
        <linearGradient id="blank-light" x1="0" x2="1" y1="0" y2="0.7">
          <stop stopColor="white" stopOpacity=".47" />
          <stop offset="1" stopColor="white" stopOpacity=".04" />
        </linearGradient>
      </defs>
      <g fill={color(blank.material)} stroke="#24364c" strokeOpacity=".42" strokeLinejoin="round">
        <polygon points={poly(a, b, bottom(b), bottom(a))} />
        <polygon points={poly(b, c, bottom(c), bottom(b))} />
        <polygon points={poly(b, c, bottom(c), bottom(b))} fill="#101925" fillOpacity=".27" />
        <polygon points={poly(a, b, c, e)} />
        <polygon points={poly(a, b, c, e)} fill="url(#blank-light)" />
      </g>
      <g
        transform={`translate(${(x + c[0]) / 2} ${(y + c[1]) / 2})`}
        fill="none"
        stroke="#ac2033"
        strokeWidth="1.4"
      >
        <circle r="4" />
        <path d="M-8 0H8 M0 -8V8" />
      </g>
      {dimension(bottom(a), bottom(b), -5, 18, 'X ' + w)}
      {dimension(bottom(b), bottom(c), 12, 16, 'Y ' + d)}
      {dimension(bottom(a), a, -19, 0, 'Z ' + h)}
    </svg>
  )
}

export function Setup({ s }: { s: Pendant }) {
  const mounted = s.stock.blank
  const [draft, setDraft] = useState(() => fields(mounted))
  const [material, setMaterial] = useState(mounted.material)
  const next = {
    width: Number(draft.width),
    depth: Number(draft.depth),
    height: Number(draft.height),
    material,
  }
  const valid = !blankError(next)
  const viseBlock = s.setupBlock()
  const blocked = viseBlock || s.setupBlock(next)
  const center = subtract(stockOrigin(next), s.offsets.work[s.modal.wcs - 54])
  const exchange = () => {
    if (!s.replaceStock(next)) return
    s.close()
    s.setView(
      s.view === 'top' || Math.abs(s.physical.x) > 120 || Math.abs(s.physical.y) > 100 ? 'top' : 'tool',
    )
    s.inform(materialLabel(material) + '　' + dimensions(next) + tr(' を固定しました', ' 已夹紧'))
  }
  return (
    <>
      <div className="mounted">
        <div>
          <div className="mounted-title">
            <b>{tr('現在のワーク', '当前工件')}</b>
            <span className={'vise-status' + (s.viseOpen ? ' open' : '')}>
              {s.viseOpen ? tr('開放中', '已打开') : tr('固定中', '已夹紧')}
            </span>
          </div>
          <strong>
            {materialLabel(mounted.material)}　{dimensions(mounted)}
          </strong>
          <span className="removed-volume">
            {tr('除去体積　', '已切除体积　')}
            {fmt(s.stock.removed / 1000, 2)} cm³
          </span>
        </div>
        <button
          className={s.viseOpen ? 'secondary' : 'primary'}
          disabled={!!viseBlock}
          onClick={() => s.toggleVise()}
        >
          {s.viseOpen ? <LockKeyhole /> : <LockKeyholeOpen />}
          {s.viseOpen ? tr('バイスを閉じる', '关闭台虎钳') : tr('バイスを開く', '打开台虎钳')}
        </button>
      </div>
      <div className="setup-editor">
        <div className="blank-heading">
          <b>{tr('交換するワーク', '更换工件')}</b>
          <button
            onClick={() => {
              setDraft(fields(DEFAULT_BLANK))
              setMaterial(DEFAULT_BLANK.material)
            }}
          >
            <RotateCcw size={14} /> {tr('標準素材に戻す', '恢复默认毛坯')}
          </button>
        </div>
        <div className="blank-options">
          {valid ? (
            <Drawing blank={next} />
          ) : (
            <div className="blank-placeholder">{tr('寸法を確認してください', '请检查尺寸')}</div>
          )}
          <div className="blank-fields">
            {DIMENSIONS.map(({ key, axis, min, max }) => {
              const label = dimensionLabel(key)
              return (
              <label key={key}>
                <span>
                  <b className={axis.toLowerCase()}>{axis}</b>
                  {label}
                </span>
                <input
                  aria-label={axis + ' ' + label}
                  type="number"
                  min={min}
                  max={max}
                  required
                  step="0.1"
                  inputMode="decimal"
                  value={draft[key]}
                  onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                />
                <span>mm</span>
                <small>
                  {min}–{max}
                </small>
              </label>
              )
            })}
            <div className="materials" role="group" aria-label={tr('材質', '材质')}>
              {(Object.keys(MATERIALS) as Blank['material'][]).map((id) => (
                <button key={id} aria-pressed={id === material} onClick={() => setMaterial(id)}>
                  <i style={{ backgroundColor: color(id) }} />
                  {materialLabel(id)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="stock-center">
          <div>
            <Crosshair size={15} />
            {tr('上面中心（G', '顶面中心（G')}
            {s.modal.wcs}
            {tr(' 基準）', ' 基准）')}
            <code>
              {valid
                ? 'X ' +
                  fmt(center.x) +
                  '　Y ' +
                  fmt(center.y) +
                  '　Z ' +
                  (center.z >= 0.0005 ? '+' : '') +
                  fmt(center.z) +
                  ' mm'
                : '—'}
            </code>
          </div>
          <p>{tr('原点と工具補正は保持されます。変更は操作盤の OFFSET で行います。', '原点与刀具偏置会保留，如需修改请在操作面板的 OFFSET 中调整。')}</p>
        </div>
      </div>
      <div className="setup-footer">
        <div role="status" className={blocked ? 'setup-reason' : ''}>
          {blocked ? (
            <>
              <CircleAlert size={16} />
              {blocked}
            </>
          ) : s.viseOpen ? (
            tr('今のワークを使う場合は「バイスを閉じる」を押します。', '如需保留当前工件，请点击「关闭台虎钳」。')
          ) : (
            tr('バイスを開くと交換できます。', '打开台虎钳后即可更换工件。')
          )}
          {s.stock.removed > 0 && (
            <strong>{tr('交換すると切削結果は消去されます。', '更换后当前切削结果将被清除。')}</strong>
          )}
        </div>
        <div className="dialog-actions">
          <button className="secondary" onClick={() => s.close()}>
            {s.viseOpen ? tr('3D画面に戻る', '返回 3D 视图') : tr('キャンセル', '取消')}
          </button>
          <button className="primary" disabled={!s.viseOpen || !!blocked} onClick={exchange}>
            <Check />
            {tr('交換して固定', '更换并夹紧')}
          </button>
        </div>
      </div>
    </>
  )
}

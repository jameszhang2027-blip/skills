import { useProject } from '../../stores/project'
import type { SubtitleStyle } from '../../types'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useT } from '../../i18n'

const PRESETS: { name: string; patch: Partial<SubtitleStyle> }[] = [
  {
    name: '简洁白字黑边',
    patch: { primaryColor: '#FFFFFF', outlineColor: '#000000', outlineWidth: 2, boxed: false, shadow: true },
  },
  {
    name: '综艺框框',
    patch: { primaryColor: '#FFFFFF', boxed: true, boxColor: 'rgba(0,0,0,0.55)', outlineWidth: 0, shadow: false },
  },
  {
    name: '极简无衬线',
    patch: { primaryColor: '#F5F5F5', outlineColor: '#101010', outlineWidth: 1, boxed: false, shadow: false },
  },
]

const DEFAULT_COVER = { yPct: 76, hPct: 14, color: 'rgba(0,0,0,1)' } as const

/* ---------- shared row/section building blocks: airy sectioned layout that uses
   the full panel height (user: configs were crammed at the top while the bottom
   half of the rail sat empty) ---------- */
function Section(props: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5">
      <div className="mb-3 flex items-center justify-between">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">{props.title}</h4>
        {props.right}
      </div>
      <div className="space-y-3">{props.children}</div>
    </section>
  )
}

/** labeled slider with a live value readout */
function SliderRow(props: { label: string; value: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 text-xs">
      <span className="w-14 shrink-0 text-zinc-400">{props.label}</span>
      {props.children}
      <span className="w-11 shrink-0 text-right font-mono text-[11px] text-zinc-500">{props.value}</span>
    </div>
  )
}

/** labeled color swatch */
function ColorRow(props: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-2.5 text-xs">
      <span className="w-14 shrink-0 text-zinc-400">{props.label}</span>
      <input
        type="color"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="h-6 w-10 cursor-pointer rounded bg-zinc-900"
      />
    </div>
  )
}

function Check(props: { checked: boolean; onChange: (v: boolean) => void; label: string; title?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-300" title={props.title}>
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      {props.label}
    </label>
  )
}

/** Subtitle style — its own tab in the right rail.
 *  WYSIWYG: changes reflect in the preview instantly. */
export default function StylePanel() {
  const t = useT()
  const row = useProject((s) => s.row)
  const setStyle = useProject((s) => s.setStyle)
  if (!row) return null
  const st = row.style
  const patchCover = (p: Partial<NonNullable<SubtitleStyle['cover']>>) =>
    setStyle({ cover: { ...DEFAULT_COVER, ...st.cover, enabled: st.cover?.enabled ?? false, ...p } })
  const cover = st.cover ?? { ...DEFAULT_COVER, enabled: false }

  return (
    <div className="panel space-y-4 p-4">
      <h3 className="text-sm font-semibold text-zinc-200">{t('字幕样式')}</h3>

      {/* presets — quick starts */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-zinc-500">{t('预设')}</span>
        {PRESETS.map((p) => (
          <button key={p.name} className="btn-ghost !px-2.5 !py-1 text-[11px]" onClick={() => setStyle(p.patch)}>
            {t(p.name)}
          </button>
        ))}
      </div>

      {/* 文字 */}
      <Section title={t('文字')}>
        <SliderRow label={t('字号')} value={`${st.fontSizePct.toFixed(1)}%`}>
          <input
            type="range" min={3} max={10} step={0.2} value={st.fontSizePct}
            onChange={(e) => setStyle({ fontSizePct: Number(e.target.value) })}
            className="min-w-0 flex-1"
          />
        </SliderRow>
        <div className="flex items-center gap-4">
          <ColorRow label={t('文字色')} value={st.primaryColor} onChange={(v) => setStyle({ primaryColor: v })} />
          <ColorRow label={t('描边色')} value={st.outlineColor} onChange={(v) => setStyle({ outlineColor: v })} />
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
            <span className="shrink-0 text-zinc-400">{t('粗细')}</span>
            <input
              type="range" min={0} max={5} step={0.5} value={st.outlineWidth}
              onChange={(e) => setStyle({ outlineWidth: Number(e.target.value) })}
              className="min-w-0 flex-1"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Check checked={st.shadow} onChange={(v) => setStyle({ shadow: v })} label={t('阴影')} />
          <Check
            checked={st.boxed} onChange={(v) => setStyle({ boxed: v })}
            label={t('背景色块')} title={t('字幕背景色块（默认关闭 = 透明背景）')}
          />
          {st.boxed && (
            <span className="flex items-center gap-2 text-xs">
              <input
                type="color"
                value={bgHex(st.boxColor)}
                onChange={(e) => setStyle({ boxColor: withAlpha(e.target.value, bgAlpha(st.boxColor)) })}
                className="h-6 w-10 cursor-pointer rounded bg-zinc-900"
                title={t('背景颜色')}
              />
              <input
                type="range"
                min={0} max={1} step={0.05} value={bgAlpha(st.boxColor)}
                onChange={(e) => setStyle({ boxColor: withAlpha(bgHex(st.boxColor), Number(e.target.value)) })}
                className="w-24"
                title={t('背景不透明度')}
              />
              <span className="font-mono text-[11px] text-zinc-500">{Math.round(bgAlpha(st.boxColor) * 100)}%</span>
            </span>
          )}
        </div>
      </Section>

      {/* 位置 */}
      <Section
        title={t('位置')}
        right={
          st.posYPct != null ? (
            <button className="btn-ghost !px-2 !py-0.5 text-[10px]" onClick={() => setStyle({ posYPct: null })} title={t('恢复按「位置/边距」定位')}>
              {t('位置已自定义 · 重置')}
            </button>
          ) : undefined
        }
      >
        <div className="flex items-center gap-2.5 text-xs">
          <span className="w-14 shrink-0 text-zinc-400">{t('对齐')}</span>
          <select
            className="input min-w-0 flex-1 !px-2 !py-1 text-xs"
            value={st.align}
            disabled={st.posYPct != null}
            onChange={(e) => setStyle({ align: e.target.value as SubtitleStyle['align'] })}
          >
            <option value="bottom">{t('底部')}</option>
            <option value="middle">{t('中部')}</option>
            <option value="top">{t('顶部')}</option>
          </select>
        </div>
        <SliderRow label={t('边距')} value={`${st.marginV}%`}>
          <input
            type="range" min={2} max={45} step={1} value={st.marginV}
            onChange={(e) => setStyle({ marginV: Number(e.target.value) })}
            className="min-w-0 flex-1"
            disabled={st.posYPct != null}
          />
        </SliderRow>
        <p className="text-[11px] leading-relaxed text-zinc-500">
          {st.posYPct != null
            ? t('当前为自由位置 — 在预览画面里上下拖动字幕即可调整')
            : t('也可以直接在预览画面里上下拖动字幕，自由摆放')}
        </p>
      </Section>

      {/* 双语 */}
      <Section title={t('双语')}>
        <Check checked={st.bilingual} onChange={(v) => setStyle({ bilingual: v })} label={t('显示中英双语')} />
        {st.bilingual && (
          <>
            <div className="flex items-center gap-2.5 text-xs">
              <span className="w-14 shrink-0 text-zinc-400">{t('行序')}</span>
              <select
                className="input min-w-0 flex-1 !px-2 !py-1 text-xs"
                value={st.zhOnTop !== false ? 'zh' : 'en'}
                onChange={(e) => setStyle({ zhOnTop: e.target.value === 'zh' })}
              >
                <option value="zh">{t('中文在上 · 英文在下')}</option>
                <option value="en">{t('英文在上 · 中文在下')}</option>
              </select>
            </div>
            <SliderRow label={t('次行')} value={`${Math.round(st.secondaryScale * 100)}%`}>
              <input
                type="range" min={0.5} max={1} step={0.05} value={st.secondaryScale}
                onChange={(e) => setStyle({ secondaryScale: Number(e.target.value) })}
                className="min-w-0 flex-1"
                title={t('第二行（次要语言）相对主行的大小')}
              />
            </SliderRow>
          </>
        )}
      </Section>

      {/* 原字幕遮挡条 */}
      <Section title={t('原字幕遮挡条')}>
        <Check
          checked={cover.enabled}
          onChange={(v) => patchCover({ enabled: v })}
          label={t('开启 — 用色块盖住烧录在画面里的原字幕')}
          title={t('纯浏览器无法抹除已烧录的原字幕像素，用色块遮盖；新字幕渲染在色块之上')}
        />
        {cover.enabled && (
          <>
            <div className="flex items-center gap-4">
              <ColorRow
                label={t('颜色')}
                value={bgHex(cover.color)}
                onChange={(v) => patchCover({ color: withAlpha(v, bgAlpha(cover.color)) })}
              />
              <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
                <span className="shrink-0 text-zinc-400">{t('不透明')}</span>
                <input
                  type="range" min={0} max={1} step={0.05} value={bgAlpha(cover.color)}
                  onChange={(e) => patchCover({ color: withAlpha(bgHex(cover.color), Number(e.target.value)) })}
                  className="min-w-0 flex-1"
                />
                <span className="w-9 shrink-0 text-right font-mono text-[11px] text-zinc-500">{Math.round(bgAlpha(cover.color) * 100)}%</span>
              </div>
            </div>
            <SliderRow label={t('位置')} value={`${Math.round(cover.yPct)}%`}>
              <input
                type="range" min={0} max={96} step={1} value={cover.yPct}
                onChange={(e) => patchCover({ yPct: Math.min(99 - cover.hPct, Number(e.target.value)) })}
                className="min-w-0 flex-1"
              />
              <span className="flex shrink-0 gap-0.5">
                <button className="btn-ghost !rounded-md !px-1 !py-1" onClick={() => patchCover({ yPct: Math.max(0, cover.yPct - 1) })} title={t('上移 1%')}>
                  <ChevronUp className="h-3 w-3" />
                </button>
                <button className="btn-ghost !rounded-md !px-1 !py-1" onClick={() => patchCover({ yPct: Math.min(99 - cover.hPct, cover.yPct + 1) })} title={t('下移 1%')}>
                  <ChevronDown className="h-3 w-3" />
                </button>
              </span>
            </SliderRow>
            <SliderRow label={t('高度')} value={`${Math.round(cover.hPct)}%`}>
              <input
                type="range" min={3} max={45} step={1} value={cover.hPct}
                onChange={(e) => patchCover({ hPct: Number(e.target.value) })}
                className="min-w-0 flex-1"
              />
            </SliderRow>
            <SliderRow label={t('羽化')} value={`${cover.feather ?? 0}px`}>
              <input
                type="range" min={0} max={30} step={1} value={cover.feather ?? 0}
                onChange={(e) => patchCover({ feather: Number(e.target.value) })}
                className="min-w-0 flex-1"
                title={t('色块边缘柔化程度 — 0 为硬边，越大边缘越柔和过渡')}
              />
            </SliderRow>
            <p className="text-[11px] leading-relaxed text-zinc-500">
              {t('在预览画面里上下拖动色块对准原字幕，拖下边缘调高度。烧录成片和 ASS 导出都会带上色块（SRT 不带样式）。')}
            </p>
          </>
        )}
      </Section>

      <p className="px-1 text-[10px] leading-relaxed text-zinc-600">
        {t('提示：导出 SRT 时样式不生效（格式限制）；需要带样式请导出 ASS 或烧录成片。')}
      </p>
    </div>
  )
}

/* bg color helpers: boxColor stores a CSS color ('rgba(r,g,b,a)' or '#RRGGBB');
   the panel edits hex + opacity separately and writes back a rgba() string */
function bgHex(c: string): string {
  const m = c.match(/^#([0-9a-f]{6})$/i) ?? c.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i)
  if (!m) return '#000000'
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => Number.parseInt(x, 16).toString(16).padStart(2, '0'))
  return `#${r}${g}${b}`.toLowerCase()
}
function bgAlpha(c: string): number {
  const m = c.match(/^rgba?\([^)]*,\s*([\d.]+)\s*\)$/i)
  return m ? Math.max(0, Math.min(1, Number(m[1]))) : 1
}
function withAlpha(hex: string, a: number): string {
  const m = hex.match(/^#([0-9a-f]{6})$/i)
  if (!m) return hex
  const r = parseInt(m[1].slice(0, 2), 16)
  const g = parseInt(m[1].slice(2, 4), 16)
  const b = parseInt(m[1].slice(4, 6), 16)
  return `rgba(${r},${g},${b},${a})`
}

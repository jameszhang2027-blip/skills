/**
 * 字幕列表（plan §6 一期 + 交互升级）：
 * - 紧凑阅读态，点击展开编辑（自动聚焦英文输入）
 * - 播放中当前句高亮 + 自动滚动进视野
 * - 行内操作：播放本句 / 合并下一段 / 删除 / 起止 ±0.1s 微调 / 超时复制缩句提示词
 */
import { useEffect, useRef, useState } from 'react'
import { Play, Pencil, Trash2, Merge, Scissors, Clock, AlarmClock, HelpCircle, Check, Loader2, Plus } from 'lucide-react'
import { useProject } from '../../stores/project'
import { useVideoTime, playSegmentRange } from '../../lib/useVideoTime'
import { classify, maxWordsForSlot, slotSeconds, estimateSpokenSeconds, MAX_SPEEDUP } from '../../lib/duration'
import { shortenPrompt } from '../../lib/transfer'
import { useT } from '../../i18n'
import type { Segment } from '../../types'

/** Apple-style restraint: hairline tint only, color carried by the status chips */
const FLAG_STYLE: Record<string, string> = {
  ok: 'border-zinc-800/80',
  warn: 'border-amber-500/30 bg-amber-500/[0.05]',
  over: 'border-red-500/35 bg-red-500/[0.06]',
}

export default function SegmentList() {
  const tr = useT()
  const row = useProject((s) => s.row)
  const updateSegment = useProject((s) => s.updateSegment)
  const deleteSegment = useProject((s) => s.deleteSegment)
  const mergeWithNext = useProject((s) => s.mergeWithNext)
  const addSegment = useProject((s) => s.addSegment)
  const selectedIds = useProject((s) => s.selectedIds)
  const selectSegment = useProject((s) => s.selectSegment)
  const lang = useProject((s) => s.subtitleLang)
  const setLang = useProject((s) => s.setSubtitleLang)
  const progress = useProject((s) => s.progress)
  const t = useVideoTime()
  const [editingId, setEditingId] = useState<string | null>(null)

  if (!row) return null
  const activeIdx = row.segments.findIndex((s) => t >= s.start && t < s.end)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* 中文 / 英文 tab 切换 + 添加字幕 */}
      <div className="mb-2 flex shrink-0 items-center gap-1">
        <div className="flex min-w-0 flex-1 gap-1 rounded-lg bg-zinc-900 p-1" role="tablist">
          {([['zh', '中文'], ['en', '英文']] as const).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={lang === id}
              className={`flex-1 rounded-md px-3 py-1 text-xs font-medium transition-colors duration-150 ${
                lang === id ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
              }`}
              onClick={() => setLang(id)}
            >
              {tr(label)}
            </button>
          ))}
        </div>
        <button
          className="btn-ghost shrink-0 !px-2 !py-1.5 text-xs"
          onClick={addSegment}
          title={tr('在播放头处添加一条新字幕（中英文成对创建；该处已有字幕则追加到末尾）')}
        >
          <Plus className="h-3.5 w-3.5" /> {tr('添加')}
        </button>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
        {row.segments.map((seg, i) => (
          <SegmentRow
            key={seg.id}
            index={i}
            seg={seg}
            lang={lang}
            flag={classify(seg)}
            need={estimateSpokenSeconds(seg.en || seg.zh)}
            slot={slotSeconds(seg)}
            maxWords={maxWordsForSlot(seg)}
            active={i === activeIdx}
            selected={selectedIds.includes(seg.id)}
            editing={editingId === seg.id}
            onSelect={() => selectSegment(seg.id)}
            onEdit={(on) => { setEditingId(on ? seg.id : editingId === seg.id ? null : editingId); if (on) selectSegment(seg.id) }}
            onSeek={(time) => playSegmentRange(time, seg.end)}
            onChange={(patch) => updateSegment(seg.id, patch)}
            onDelete={() => deleteSegment(seg.id)}
            onMerge={() => mergeWithNext(seg.id)}
            isLast={i === row.segments.length - 1}
          />
        ))}
        {row.segments.length === 0 && (
          progress.stage === 'asr' ? (
            /* re-recognition in progress → show live progress here too (mirrors the timeline pill) */
            <div className="flex flex-col items-center gap-2 p-6 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
              <p className="text-xs text-sky-300">{progress.message || tr('识别中…')}</p>
              {progress.progress >= 0 && <p className="font-mono text-xs text-sky-400">{Math.round(progress.progress * 100)}%</p>}
            </div>
          ) : (
            <p className="p-6 text-center text-sm text-zinc-500">{tr('还没有字幕段')}</p>
          )
        )}
      </div>
    </div>
  )
}

function SegmentRow({
  index, seg, lang, flag, need, slot, maxWords, active, selected, editing,
  onSelect, onEdit, onSeek, onChange, onDelete, onMerge, isLast,
}: {
  index: number
  seg: Segment
  lang: 'zh' | 'en'
  flag: string
  need: number
  slot: number
  maxWords: number
  active: boolean
  selected: boolean
  editing: boolean
  onSelect: () => void
  onEdit: (on: boolean) => void
  onSeek: (t: number) => void
  onChange: (patch: Partial<Segment>) => void
  onDelete: () => void
  onMerge: () => void
  isLast: boolean
}) {
  const tr = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)

  // 播放中当前句自动滚动（仅当未选中其它行时，避免打断手动浏览）
  useEffect(() => {
    if (active && !selected && !editing) {
      ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  }, [active, selected, editing])

  const copyShorten = () => {
    void navigator.clipboard.writeText(shortenPrompt(seg.en, maxWords))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  return (
    <div
      ref={ref}
      className={`group relative rounded-xl border p-2.5 transition-colors duration-150 ${FLAG_STYLE[flag]} ${
        active ? '!border-sky-500/70 bg-sky-500/[0.08] ring-1 ring-sky-500/40' : selected ? '!border-zinc-600' : ''
      }`}
      onClick={onSelect}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          className="flex items-center gap-1.5 rounded-md px-1 py-0.5 font-mono text-xs text-zinc-500 transition-colors hover:bg-zinc-800/60 hover:text-sky-400"
          onClick={(e) => { e.stopPropagation(); onSeek(seg.start) }}
          title={tr('播放此句（到句尾自动停）')}
        >
          <Play className="h-3 w-3" />
          {fmt(seg.start)} → {fmt(seg.end)}
          <span className="text-zinc-700">（{slot.toFixed(1)}s）</span>
        </button>
        <div className="flex items-center gap-1.5">
          {seg.lowConfidence && (
            <Chip tone="gray" tip={tr('低置信度：Whisper 对这段语音不太确定，文字可能有误，建议听一遍核对')}>
              <HelpCircle className="h-3.5 w-3.5" />
            </Chip>
          )}
          {seg.crossTrim && (
            <Chip tone="amber" tip={tr('跨剪切点：这句话跨越了被剪掉的时间区间，时间戳已自动平移，建议核对对齐')}>
              <Scissors className="h-3.5 w-3.5" />
            </Chip>
          )}
          {flag === 'warn' && (
            <Chip
              tone="amber"
              tip={tr('稍超时：配音约需 {need}s，槽位只有 {slot}s，{max}x 加速内可容纳', { need: need.toFixed(1), slot: slot.toFixed(1), max: MAX_SPEEDUP })}
            >
              <Clock className="h-3.5 w-3.5" />
            </Chip>
          )}
          {flag === 'over' && (
            <Chip
              tone="red"
              clickable
              tip={copied
                ? tr('✓ 缩句提示词已复制，粘贴给 AI 即可')
                : tr('严重超时：配音约需 {need}s，槽位 {slot}s，超过加速上限。点击复制缩句提示词（≤{maxWords} 词）', { need: need.toFixed(1), slot: slot.toFixed(1), maxWords })}
              onClick={(e) => { e.stopPropagation(); copyShorten() }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <AlarmClock className="h-3.5 w-3.5" />}
            </Chip>
          )}
          <div className="flex items-center opacity-60 transition-opacity group-hover:opacity-100 hover:opacity-100" onClick={(e) => e.stopPropagation()}>
            <IconBtn title={tr('编辑此句')} onClick={() => onEdit(!editing)}><Pencil className="h-3.5 w-3.5" /></IconBtn>
            <IconBtn title={tr('合并到下一段')} onClick={onMerge} disabled={isLast}><Merge className="h-3.5 w-3.5" /></IconBtn>
            <DeleteBtn onConfirm={onDelete} />
          </div>
        </div>
      </div>

      {editing ? (
        <div className="mt-2 space-y-1.5" onClick={(e) => e.stopPropagation()}>
          {/* 中英双输入同步编辑（添加的新段两边同时成对生成） */}
          <div>
            <p className="mb-0.5 text-[10px] text-zinc-600">{tr('中文原文')}</p>
            <textarea
              className="input min-h-[40px] resize-y text-sm"
              value={seg.zh}
              placeholder={tr('中文原文')}
              autoFocus={lang === 'zh'}
              onChange={(e) => onChange({ zh: e.target.value })}
            />
          </div>
          <div>
            <p className="mb-0.5 text-[10px] text-zinc-600">{tr('英文译文')}</p>
            <textarea
              className="input min-h-[40px] resize-y text-sm"
              value={seg.en}
              placeholder={tr('英文译文（可留空，之后用 AI 翻译填充）')}
              autoFocus={lang === 'en'}
              onChange={(e) => onChange({ en: e.target.value })}
            />
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            <Nudge onNudge={(d) => onChange({ start: Math.max(0, Math.round((seg.start + d) * 10) / 10) })} tr={tr} />
            <Nudge onNudge={(d) => onChange({ end: Math.max(seg.start + 0.2, Math.round((seg.end + d) * 10) / 10) })} end tr={tr} />
            <button className="ml-auto rounded bg-zinc-800 px-2 py-0.5 hover:bg-zinc-700" onClick={() => onEdit(false)}>{tr('完成')}</button>
          </div>
        </div>
      ) : (
        <div className="mt-1 cursor-text text-sm leading-snug" onDoubleClick={() => onEdit(true)}>
          {lang === 'zh' ? (
            <p className={`truncate ${seg.zh ? 'text-zinc-200' : 'text-zinc-600'}`} title={seg.zh}>{seg.zh || tr('（无中文）')}</p>
          ) : (
            <p className={`truncate ${seg.en ? 'text-sky-200' : 'text-zinc-600'}`} title={seg.en}>{seg.en || tr('（待翻译）')}</p>
          )}
        </div>
      )}

      {editing && (flag === 'warn' || flag === 'over') && (
        <p className="mt-1 text-[11px] text-amber-400/90">
          {tr('提示：当前文案约需 {need}s，槽位 {slot}s（{note}）', {
            need: need.toFixed(1),
            slot: slot.toFixed(1),
            note: flag === 'over' ? tr('超过 {max}x 加速上限，建议缩短', { max: MAX_SPEEDUP }) : tr('可加速容纳'),
          })}
        </p>
      )}
    </div>
  )
}

/**
 * Apple-style status chip: icon-only, color-coded, glass tooltip on hover.
 * (Tooltip text is passed via tip; rendered with backdrop-blur per Apple glass treatment.)
 */
function Chip({ tone, tip, children, clickable, onClick }: {
  tone: 'gray' | 'amber' | 'red'
  tip: string
  children: React.ReactNode
  clickable?: boolean
  onClick?: (e: React.MouseEvent) => void
}) {
  const toneCls = {
    gray: 'bg-zinc-500/15 text-zinc-400',
    amber: 'bg-amber-500/15 text-amber-400',
    red: 'bg-red-500/15 text-red-400',
  }[tone]
  return (
    <span className="group/chip relative flex" onClick={(e) => e.stopPropagation()}>
      <button
        className={`flex h-5.5 w-5.5 items-center justify-center rounded-full transition-all duration-150 ${toneCls} ${
          clickable ? 'hover:scale-105 hover:brightness-125 active:scale-95 cursor-pointer' : 'cursor-help'
        }`}
        onClick={onClick ?? undefined}
        aria-label={tip}
      >
        {children}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute right-0 top-full z-30 mt-1.5 w-max max-w-[230px] rounded-lg bg-zinc-800/95 px-2.5 py-1.5 text-left text-[11px] font-normal leading-relaxed text-zinc-100 opacity-0 shadow-[0_4px_20px_rgba(0,0,0,0.4)] ring-1 ring-white/10 backdrop-blur-md transition-all duration-150 translate-y-0.5 group-hover/chip:translate-y-0 group-hover/chip:opacity-100"
      >
        {tip}
      </span>
    </span>
  )
}

function IconBtn({ children, title, onClick, disabled }: {
  children: React.ReactNode; title: string; onClick: () => void; disabled?: boolean
}) {
  return (
    <button
      className="rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-30"
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/** two-step delete confirm: first click arms (red, 2.5s), second click deletes */
function DeleteBtn({ onConfirm }: { onConfirm: () => void }) {
  const tr = useT()
  const [armed, setArmed] = useState(false)
  const timer = useRef<number>(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <button
      className={`rounded p-1 transition-colors ${
        armed ? 'bg-red-500/20 text-red-400' : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200'
      }`}
      title={armed ? tr('再点一次确认删除此段') : tr('删除此段（需二次确认）')}
      onClick={() => {
        if (armed) {
          window.clearTimeout(timer.current)
          setArmed(false)
          onConfirm()
        } else {
          setArmed(true)
          timer.current = window.setTimeout(() => setArmed(false), 2500)
        }
      }}
      onBlur={() => { window.clearTimeout(timer.current); setArmed(false) }}
    >
      {armed ? <span className="flex h-3.5 w-3.5 items-center justify-center text-[9px] font-bold leading-none">{tr('确认?')}</span> : <Trash2 className="h-3.5 w-3.5" />}
    </button>
  )
}

function Nudge({ onNudge, end, tr }: {
  onNudge: (d: 0.1 | -0.1) => void
  end?: boolean
  tr: (k: string, p?: Record<string, string | number>) => string
}) {
  const base = end ? tr('止点') : tr('起点')
  return (
    <span className="flex items-center gap-0.5">
      <button
        className="rounded border border-zinc-800 px-1.5 py-0.5 hover:bg-zinc-800"
        onClick={() => onNudge(-0.1)}
        title={`${base} -0.1s`}
      >
        {base} −0.1s
      </button>
      <button
        className="rounded border border-zinc-800 px-1.5 py-0.5 hover:bg-zinc-800"
        onClick={() => onNudge(0.1)}
        title={`${base} +0.1s`}
      >
        {base} +0.1s
      </button>
    </span>
  )
}

function fmt(t: number): string {
  const m = Math.floor(t / 60)
  const s = (t % 60).toFixed(1).padStart(4, '0')
  return `${String(m).padStart(2, '0')}:${s}`
}

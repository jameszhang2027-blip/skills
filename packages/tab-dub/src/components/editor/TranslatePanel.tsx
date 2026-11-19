import { useState } from 'react'
import { ClipboardCopy, ClipboardPaste, AlertTriangle, CheckCircle2, Check, Languages } from 'lucide-react'
import { useProject } from '../../stores/project'
import { buildTranslatePrompt, exportForTranslation, importTranslation, sourceLangOf, targetLangOf, type Lang, type TransferReport } from '../../lib/transfer'
import { useT } from '../../i18n'

const LANG_LABEL: Record<Lang, string> = { zh: '中文', en: '英文' }

/** Copy-to-AI / paste-back translation panel (plan §4.1).
 *  Direction auto-detected: the language MISSING from the segments is the target —
 *  an English transcript is translated into Chinese, a Chinese one into English. */
export default function TranslatePanel() {
  const t = useT()
  const row = useProject((s) => s.row)
  const setSegments = useProject((s) => s.setSegments)
  const [pasted, setPasted] = useState('')
  const [report, setReport] = useState<TransferReport | null>(null)
  const [copied, setCopied] = useState('')

  if (!row) return null

  const source = sourceLangOf(row.segments)
  const target = targetLangOf(row.segments)

  const copyAll = async () => {
    const text = `${buildTranslatePrompt(target)}\n\n${exportForTranslation(row.segments, source)}`
    await navigator.clipboard.writeText(text)
    // SHORT single-line hint: long text wrapped in the narrow rail and reflowed
    // the whole panel (= visible jitter). "truncate + nowrap" guarantees one line.
    setCopied(t('已复制，去任意 AI 粘贴翻译'))
    setTimeout(() => setCopied(''), 4000)
  }

  const apply = () => {
    const { segments, report } = importTranslation(pasted, row.segments, target)
    setSegments(segments)
    setReport(report)
  }

  const clean = report && report.missing.length === 0 && report.extra.length === 0

  return (
    <div className="panel mt-3 shrink-0 p-3">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
        <Languages className="h-3.5 w-3.5 text-sky-400" /> {t('AI 翻译（复制出去 / 粘贴回来）')}
      </h3>
      <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
        {t('复制全部{src} + 提示词，译成{dst} → 粘给任意 AI（豆包/ChatGPT 等）→ 译文贴回下方导入', {
          src: t(LANG_LABEL[source]),
          dst: t(LANG_LABEL[target]),
        })}
      </p>
      <div className="mt-2 flex items-start gap-2">
        <button className="btn-primary shrink-0 whitespace-nowrap !px-2.5 !py-1 text-xs" onClick={() => void copyAll()}>
          {/* icon swaps to a check on success — same box size, so the button never
              shifts or wraps when the hint appears beside it */}
          {copied ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
          {t('复制全部（{src}→{dst}）', { src: t(LANG_LABEL[source]), dst: t(LANG_LABEL[target]) })}
        </button>
        {copied && <span className="min-w-0 flex-1 self-center truncate whitespace-nowrap text-[11px] text-emerald-400" title={copied}>{copied}</span>}
      </div>
      <textarea
        className="input mt-2 h-20 resize-none font-mono text-xs"
        placeholder={target === 'en' ? '[1] Hello and welcome to the show\n[2] Today we are talking about…' : '[1] 你好，欢迎来到本期节目\n[2] 今天我们聊一个很有意思的话题'}
        value={pasted}
        onChange={(e) => setPasted(e.target.value)}
      />
      <div className="mt-1.5 flex items-center gap-2">
        <button className="btn-ghost !px-2.5 !py-1 text-xs" disabled={!pasted.trim()} onClick={apply}>
          <ClipboardPaste className="h-3.5 w-3.5" /> {t('导入译文')}
        </button>
        <button className="btn-ghost !px-2.5 !py-1 text-xs" onClick={() => { setPasted(''); setReport(null) }}>{t('清空')}</button>
      </div>

      {report && (
        <div className={`mt-2 max-h-24 overflow-y-auto rounded-md border p-2 text-[11px] ${clean ? 'border-emerald-700 bg-emerald-950/30 text-emerald-300' : 'border-amber-600 bg-amber-950/30 text-amber-300'}`}>
          {clean ? (
            <p className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> {t('导入成功 {n}/{total} 段，行号完全对齐', { n: report.matched, total: report.total })}
            </p>
          ) : (
            <div className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div>
                <p>{t('导入完成 {n}/{total} 段，存在差异（已标黄，请人工核对）：', { n: report.matched, total: report.total })}</p>
                {report.missing.length > 0 && <p className="mt-0.5">{t('缺失行：')}{report.missing.join(', ')}</p>}
                {report.extra.length > 0 && <p>{t('多余行：')}{report.extra.join(', ')}{t('（已忽略）')}</p>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

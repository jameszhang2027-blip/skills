/** Line-number transfer protocol (plan §4.1): export source lines → paste to any AI → paste back translation.
 *  Direction-aware: the TARGET language is the one whose field is (mostly) empty — an English
 *  transcript gets translated INTO Chinese and vice versa. */
import type { Segment } from '../types'

export type Lang = 'zh' | 'en'

export const TRANSLATE_PROMPT = buildTranslatePrompt('en') // legacy default (zh→en)

/** translation prompt for the given TARGET language */
export function buildTranslatePrompt(target: Lang): string {
  if (target === 'en') {
    return `你是一名专业的视频字幕翻译员。请把下面每一行中文翻译成自然、口语化的英文（适合作为视频字幕）。
严格规则：
1. 保持 [n] 行号格式完全不变，一行对应一行
2. 不要合并行、不要拆分行、不要增删行
3. 只输出译文行，不要输出任何解释、标题或 markdown 代码块
4. 译文要符合英文口语习惯，简短易读

[1] 你好，欢迎来到本期节目
[2] 今天我们聊一个很有意思的话题`
  }
  return `你是一名专业的视频字幕翻译员。请把下面每一行英文翻译成自然、口语化的中文（适合作为视频字幕）。
严格规则：
1. 保持 [n] 行号格式完全不变，一行对应一行
2. 不要合并行、不要拆分行、不要增删行
3. 只输出译文行，不要输出任何解释、标题或 markdown 代码块
4. 译文要符合中文口语习惯，简短易读

[1] Hello and welcome to the show
[2] Today we are talking about a very interesting topic`
}

export interface TransferReport {
  matched: number
  total: number
  missing: number[] // line numbers present in project but absent from pasted text
  extra: number[] // line numbers in pasted text beyond project
  applied: number
}

/** the language to translate FROM: whichever field actually holds the transcript.
 *  (matches the user rule: 缺少字幕的那个语言就是翻译目标) */
export function sourceLangOf(segments: Segment[]): Lang {
  let zh = 0
  let en = 0
  for (const s of segments) {
    if (s.zh.trim()) zh++
    if (s.en.trim()) en++
  }
  return en > zh ? 'en' : 'zh'
}

export function targetLangOf(segments: Segment[]): Lang {
  return sourceLangOf(segments) === 'zh' ? 'en' : 'zh'
}

export function exportForTranslation(segments: Segment[], source: Lang = 'zh'): string {
  const other: Lang = source === 'zh' ? 'en' : 'zh'
  return segments.map((s, i) => `[${i + 1}] ${s[source] || s[other]}`).join('\n')
}

/**
 * Parse pasted AI output. Tolerant formats:
 *   [1] text  /  1. text  /  1、text  /  1: text  /  bare lines (fallback: positional)
 * Lines without any number are matched positionally as a last resort.
 * The parsed text lands in the TARGET language field.
 */
export function importTranslation(pasted: string, segments: Segment[], target: Lang = 'en'): { segments: Segment[]; report: TransferReport } {
  const rawLines = pasted
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  const numbered = new Map<number, string>()
  const bare: string[] = []
  for (const line of rawLines) {
    // strip markdown bullets / code fences
    const cleaned = line.replace(/^[-*>\s]+/, '').replace(/^```[a-z]*$/i, '')
    if (!cleaned) continue
    const m = cleaned.match(/^\[?(\d{1,4})\]?\s*[.、:：)\]]?\s*(.+)$/)
    if (m) {
      const n = parseInt(m[1], 10)
      if (!numbered.has(n)) numbered.set(n, m[2].trim())
    } else if (!/^```/.test(line)) {
      bare.push(cleaned)
    }
  }

  const total = segments.length
  const missing: number[] = []
  const extra: number[] = []
  let applied = 0

  const next = segments.map((seg, i) => {
    const n = i + 1
    const text = numbered.get(n)
    if (text === undefined) {
      missing.push(n)
      return seg
    }
    if (text.length > 0) {
      applied++
      return { ...seg, [target]: text }
    }
    missing.push(n)
    return seg
  })
  for (const n of numbered.keys()) if (n > total) extra.push(n)

  // last resort: no numbered lines at all, and bare line count matches — positional apply
  if (numbered.size === 0 && bare.length === total && total > 0) {
    return {
      segments: segments.map((seg, i) => ({ ...seg, [target]: bare[i] })),
      report: { matched: total, total, missing: [], extra: [], applied: total },
    }
  }

  return { segments: next, report: { matched: total - missing.length, total, missing, extra, applied } }
}

/** shortened-rewrite prompt used when a line is too long for its slot */
export function shortenPrompt(en: string, maxWords: number): string {
  return `请把下面这句英文字幕缩写到 ${maxWords} 个单词以内，意思保持不变，只输出缩写结果：\n${en}`
}

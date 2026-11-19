/**
 * Language detection for ASR results.
 * Whisper runs with language:'auto' and does NOT report the detected language
 * through transformers.js — so we infer it from the transcript itself.
 * CJK-char ratio is a robust separator between Chinese and Latin-script text
 * (mixed zh/en lines like "用 React 写的" still classify as zh at ≥0.25).
 */

const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/
const LATIN_RE = /[a-zA-Z]/

/** dominant language of a set of transcript lines: 'zh' | 'en' (everything non-CJK → en) */
export function detectLang(texts: string[]): 'zh' | 'en' {
  let cjk = 0
  let latin = 0
  for (const t of texts) {
    for (const ch of t) {
      if (CJK_RE.test(ch)) cjk++
      else if (LATIN_RE.test(ch)) latin++
    }
  }
  // no letters at all (e.g. pure numbers) → default zh keeps legacy behaviour
  if (cjk + latin === 0) return 'zh'
  return cjk / (cjk + latin) >= 0.25 ? 'zh' : 'en'
}

/** Traditional → Simplified Chinese conversion (user requirement: ASR output for
 *  Mandarin must be 简体 — Whisper-small often emits Traditional).
 *  The vendored OpenCC t2cn bundle (~70KB, dictionaries embedded) is lazy-loaded
 *  on first zh ASR so non-Chinese projects never pay for it. */

type T2S = (text: string) => string

let conv: T2S | null = null
let loading: Promise<T2S | null> | null = null

/** preload the converter; resolves to null if loading failed (identity fallback) */
export function loadT2S(): Promise<T2S | null> {
  if (conv) return Promise.resolve(conv)
  if (!loading) {
    loading = import('../vendor/opencc-t2cn.js')
      .then((m) => {
        conv = m.Converter({ from: 't', to: 'cn' }) as T2S
        return conv
      })
      .catch(() => null)
  }
  return loading
}

/** convert now if the converter is loaded; otherwise return input unchanged
 *  (call loadT2S() first in async flows to guarantee real conversion) */
export function simplifyZh(text: string): string {
  return conv ? conv(text) : text
}

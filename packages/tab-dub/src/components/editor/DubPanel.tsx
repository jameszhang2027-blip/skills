import { useEffect, useRef, useState } from 'react'
import { AudioLines, Loader2, Volume2 } from 'lucide-react'
import { useProject } from '../../stores/project'
import { DUB_VOICES, synthesizeSample, warmupTTS, blobToAudioBuffer, isKnownVoice, voiceLang, DEFAULT_VOICE } from '../../engines/tts'
import { audioBufferToWav } from '../../engines/export/webcodecs'
import { useT } from '../../i18n'

/** Dubbing panel (plan §4.2 synthesis layer). Trim lives on the timeline toolbar.
 *  The actual dub run lives in the store (dubAllNow) so the timeline's empty-dub
 *  CTA dialog can start it too. */
export default function DubPanel() {
  const t = useT()
  const row = useProject((s) => s.row)
  const dubVoice = useProject((s) => s.dubVoice)
  const setDubVoice = useProject((s) => s.setDubVoice)
  const busy = useProject((s) => s.dubbingBusy)
  const dubFitMode = useProject((s) => s.dubFitMode)
  const setDubFitMode = useProject((s) => s.setDubFitMode)
  const [msg, setMsg] = useState('')
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewPlaying, setPreviewPlaying] = useState(false)
  /** sample ready for the current voice (background synthesis finished) */
  const [sampleReady, setSampleReady] = useState(false)
  /** re-dub confirmation (dubbing again overwrites the existing dub audio) */
  const [confirmRedub, setConfirmRedub] = useState(false)
  /** the one audition audio element — a second click never stacks a second sound */
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const urlRef = useRef<string | null>(null)

  // the audition language follows the VOICE's own language (中文·女 → 中文样音,
  // 英语·女 → English sample) — NOT the subtitle tab (user: mixed-language samples
  // sound "weird and unrecognizable")
  const sampleLang = voiceLang(isKnownVoice(dubVoice) ? dubVoice : DEFAULT_VOICE)

  const stopPreview = () => {
    audioRef.current?.pause()
    audioRef.current = null
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }
    setPreviewPlaying(false)
  }

  // preload the TTS model once the panel is opened (first click then pays zero load cost)
  useEffect(() => { void warmupTTS() }, [])
  // pre-synthesize the sample in the background whenever the voice changes so that
  // 试听 is instant (cached per voice+lang). Entering the tab stays SILENT (first
  // run); afterwards each voice SWITCH auto-plays the fresh sample (user spec).
  // NOTE: the firstVoiceRun reset effect must be declared AFTER this one — effects
  // run in declaration order on mount, so the voice effect must still see `true`.
  const firstVoiceRun = useRef(true)
  useEffect(() => {
    // capture SYNCHRONOUSLY: the reset effect below runs right after this one, and
    // a cache-hit sample resolves in a microtask (after the reset) — reading the
    // ref inside .then() would already see false and autoplay on tab entry
    const isFirstRun = firstVoiceRun.current
    stopPreview()
    setSampleReady(false)
    let alive = true
    const voice = isKnownVoice(dubVoice) ? dubVoice : DEFAULT_VOICE
    void synthesizeSample(voice, voiceLang(voice))
      .then(async (blob) => {
        if (!alive) return
        setSampleReady(true)
        if (isFirstRun) return // just opened the tab → no sound
        stopPreview()
        const url = URL.createObjectURL(blob)
        urlRef.current = url
        const a = new Audio(url)
        audioRef.current = a
        a.onplaying = () => { if (alive) setPreviewPlaying(true) }
        a.onended = () => stopPreview()
        a.onerror = () => stopPreview()
        try { await a.play() } catch { /* activation expired — user can click 试听 */ }
      })
      .catch(() => { /* surfaced on click */ })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dubVoice])
  useEffect(() => { firstVoiceRun.current = false }, [])
  // leaving the panel stops any playing audition
  useEffect(() => stopPreview, [])

  if (!row) return null

  /** play the cached short sample for the current voice (synthesized in the background
   *  on voice/language change). Only one audition at a time: clicks while busy/playing
   *  are ignored (button is disabled too). */
  const previewVoice = async () => {
    if (previewBusy || previewPlaying) return
    setPreviewBusy(true)
    setMsg('')
    try {
      const voice = isKnownVoice(dubVoice) ? dubVoice : DEFAULT_VOICE
      const blob = await synthesizeSample(voice, voiceLang(voice))
      stopPreview()
      const url = URL.createObjectURL(blob)
      urlRef.current = url
      const a = new Audio(url)
      audioRef.current = a
      a.onplaying = () => setPreviewPlaying(true)
      a.onended = () => stopPreview()
      a.onerror = () => stopPreview()
      void a.play()
    } catch (e) {
      setMsg(t('试听失败：{msg}', { msg: (e as Error).message }))
    } finally {
      setPreviewBusy(false)
    }
  }

  /** 「全部配音」入口：已有配音时先二次确认（重新配音会覆盖现有配音音频） */
  const onDubAllClick = () => {
    if (dubCount > 0) setConfirmRedub(true)
    else void runDubAll()
  }

  const runDubAll = async () => {
    setMsg('')
    try {
      const r = await useProject.getState().dubAllNow()
      if (!r) return
      // clean success stays silent (user: the text after the buttons is noise);
      // only surface actionable warnings (cramped/truncated) or failures
      if (r.cramped > 0) {
        setMsg(t('{n} 段语速已加快/有截断 — 建议在字幕面板缩短这些文案（或切换为智能适配借空隙）', { n: r.cramped }))
      }
    } catch (e) {
      setMsg(t('配音失败：{msg}', { msg: (e as Error).message }))
    }
  }

  const playSegment = (segId: string) => {
    const seg = row.segments.find((s) => s.id === segId)
    if (!seg?.audio) return
    stopPreview() // never stack two sounds
    const url = URL.createObjectURL(seg.audio)
    urlRef.current = url
    const a = new Audio(url)
    audioRef.current = a
    // revoke only when playback truly ends — revoking on play() start aborts
    // the media load mid-stream for larger blobs (net::ERR_ABORTED, choppy sound)
    a.onended = () => stopPreview()
    a.onerror = () => stopPreview()
    void a.play()
  }

  const mixedPreview = async () => {
    const segs = row.segments.filter((s) => s.audio)
    if (!segs.length) return
    const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext
    const ctx = new AC({ sampleRate: 48000 })
    let maxEnd = row.meta.duration || 0
    for (const s of segs) maxEnd = Math.max(maxEnd, s.end)
    const offline = new (window as any).OfflineAudioContext(2, Math.ceil((maxEnd + 1) * 48000), 48000)
    for (const s of segs) {
      const buf = await blobToAudioBuffer(s.audio!)
      const src = offline.createBufferSource()
      src.buffer = buf
      src.connect(offline.destination)
      src.start(s.start)
    }
    const rendered = await offline.startRendering()
    await ctx.close()
    const wav = audioBufferToWav(rendered)
    const url = URL.createObjectURL(wav)
    const a = new Audio(url)
    void a.play().finally(() => URL.revokeObjectURL(url))
  }

  const dubCount = row.segments.filter((s) => s.audio).length

  return (
    <div className="panel space-y-3 p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-200">
        <AudioLines className="h-4 w-4" /> {t('配音')}
      </h3>

      {/* voice picker + sample preview: aligned single row */}
      <div className="flex items-center gap-2">
        <select
          className="input min-w-0 flex-1"
          value={isKnownVoice(dubVoice) ? dubVoice : DEFAULT_VOICE}
          onChange={(e) => setDubVoice(e.target.value)}
        >
          {DUB_VOICES.map((v) => (
            <option key={v.id} value={v.id}>{v.label}</option>
          ))}
        </select>
        <button
          className="btn-ghost shrink-0 !px-2.5 !py-1.5 text-xs"
          disabled={previewBusy || previewPlaying}
          onClick={() => void previewVoice()}
          title={sampleReady ? t('播放当前音色的示例（已就绪）') : t('正在后台生成示例…生成完立即可播')}
        >
          {previewBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Volume2 className={`h-3.5 w-3.5 ${previewPlaying ? 'animate-pulse text-sky-400' : ''}`} />
          )}
          {previewPlaying ? t('播放中') : previewBusy ? t('生成中…') : t('试听')}
        </button>
      </div>
      {!sampleReady && <p className="text-[11px] text-zinc-500">{t('示例音频（{lang}，跟随音色语言）首次生成约需十几秒（含模型冷加载），之后会缓存在本地、随时秒开。', { lang: sampleLang === 'zh' ? t('中文') : t('英文') })}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={busy} onClick={onDubAllClick}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <AudioLines className="h-4 w-4" />}
          {t('全部配音（自动适配时长）')}
        </button>
        {dubCount > 0 && (
          <button className="btn-ghost" onClick={() => void mixedPreview()} title={t('把已合成的配音按时间轴混成一条音轨播放')}>
            {t('试听完整配音轨')}
          </button>
        )}
        {msg && <span className="min-w-0 flex-1 truncate text-xs text-amber-400">{msg}</span>}
      </div>

      {/* re-dub confirm — dubbing again overwrites the existing dub audio */}
      {confirmRedub && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setConfirmRedub(false)}
        >
          <div
            className="w-[400px] rounded-2xl border border-zinc-700/60 bg-zinc-900/95 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-sm font-semibold text-zinc-100">{t('重新配音 {n} 段？', { n: dubCount })}</h4>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              {t('项目里已有 {n} 段配音。继续将用当前音色「{voice}」重新合成并', { n: dubCount, voice: DUB_VOICES.find((v) => v.id === (isKnownVoice(dubVoice) ? dubVoice : DEFAULT_VOICE))?.label ?? '' })}
              <b className="text-zinc-200">{t('覆盖')}</b>
              {t('这些配音（字幕不受影响）。误操作可通过「撤销」恢复。')}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setConfirmRedub(false)}>{t('取消')}</button>
              <button
                className="btn-primary !px-3 !py-1.5 text-xs"
                onClick={() => {
                  setConfirmRedub(false)
                  void runDubAll()
                }}
              >
                {t('重新配音')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* dub duration strategy — smart borrows the gap after the subtitle (natural
          voice first, mild speedup as last resort); strict clamps to the slot */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
        <span className="shrink-0">{t('时长策略')}</span>
        <div className="flex gap-1 rounded-lg bg-zinc-900 p-1">
          {([['smart', '智能适配（推荐）'], ['strict', '严格贴合字幕']] as const).map(([id, label]) => (
            <button
              key={id}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                dubFitMode === id ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
              }`}
              onClick={() => setDubFitMode(id)}
            >
              {t(label)}
            </button>
          ))}
        </div>
        <span className="text-[10px] leading-tight text-zinc-600">
          {dubFitMode === 'smart'
            ? t('优先自然语速：先借字幕后的空隙，放不下就加快语速（音色不变，最高 1.9x），绝不与下一块重叠')
            : t('配音严格与字幕同长：先加快语速（音色不变），仍放不下才轻微压缩/截断')}
        </span>
      </div>
    </div>
  )
}

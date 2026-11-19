import { useRef, useState } from 'react'
import { Upload, AlertTriangle } from 'lucide-react'
import { useProject } from '../stores/project'
import { useT } from '../i18n'

interface Props {
  onFile: (file: File, duration: number) => void
}

const ASR_LANGS = [
  ['auto', '自动检测'],
  ['zh', '中文'],
  ['en', 'English'],
] as const

/** Duration probe (plan §1.3): ≤10min ok, >10 warn, >20 strong warning */
export default function UploadZone({ onFile }: Props) {
  const t = useT()
  const inputRef = useRef<HTMLInputElement>(null)
  const [probe, setProbe] = useState<{ file: File; duration: number } | null>(null)
  const [error, setError] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const asrLang = useProject((s) => s.asrLang)
  const setAsrLang = useProject((s) => s.setAsrLang)

  async function handleFile(file: File) {
    setError('')
    const duration = await probeDuration(file).catch(() => 0)
    if (!duration) {
      setError(t('无法读取视频时长，请确认文件格式（mp4/mov/webm）'))
      return
    }
    setProbe({ file, duration })
  }

  function confirm() {
    if (probe) onFile(probe.file, probe.duration)
  }

  const warn = probe && probe.duration > 600
  const strong = probe && probe.duration > 1200

  return (
    <div
      className="flex min-h-[70vh] items-center justify-center p-6"
      onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false) }}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        const f = e.dataTransfer.files?.[0]
        if (f) void handleFile(f)
      }}
    >
      <div className={`panel w-full max-w-xl p-8 text-center transition-colors ${dragOver ? 'border-sky-500' : ''}`}>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-100">TabDub</h1>
        <p className="mt-2 text-sm text-zinc-400">
          {t('浏览器里的字幕翻译配音工坊 — 短视频（≤10 分钟）· 零安装 · 零上传 · 零费用')}
        </p>

        <button
          onClick={() => inputRef.current?.click()}
          className={`mt-8 flex w-full flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-12 text-zinc-400 transition ${
            dragOver ? 'border-sky-500 bg-sky-950/30 text-sky-300' : 'border-zinc-700 hover:border-sky-600 hover:text-zinc-200'
          }`}
        >
          <Upload className="h-10 w-10" />
          <span className="text-sm">{t('点击选择或拖入视频（mp4 / mov / webm）— 视频不会离开你的电脑')}</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="video/*,audio/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void handleFile(f)
            e.target.value = ''
          }}
        />

        {/* speech language for ASR — always visible (Whisper auto-detect mislabels
            short Chinese audio as English; a forced hint avoids that) */}
        <div className="mt-5 flex items-center justify-center gap-2">
          <span className="shrink-0 text-xs text-zinc-500">{t('语音语言')}</span>
          <div className="flex gap-1 rounded-lg bg-zinc-900 p-1">
            {ASR_LANGS.map(([id, label]) => (
              <button
                key={id}
                className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                  asrLang === id ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                }`}
                onClick={() => setAsrLang(id)}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-1.5 text-[11px] text-zinc-600">
          {asrLang === 'auto'
            ? t('自动检测偶尔会认错语言，中文视频建议选「中文」')
            : asrLang === 'zh'
              ? t('识别时将强制使用中文')
              : t('识别时将强制使用英文')}
        </p>

        {error && <p className="mt-4 text-sm text-red-400">{error}</p>}

        {probe && (
          <div className="mt-6 rounded-lg border border-zinc-700 bg-zinc-900 p-4 text-left text-sm">
            <p className="text-zinc-300">
              {probe.file.name} {t('— 时长 {m} 分 {s} 秒', { m: Math.floor(probe.duration / 60), s: Math.round(probe.duration % 60) })}
            </p>
            {strong ? (
              <p className="mt-2 flex items-start gap-2 text-red-400">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {t('超过 20 分钟：本工具为短视频设计（≤10 分钟），长视频可能缓慢或因浏览器内存限制失败。建议先在剪映完成粗剪。')}
              </p>
            ) : warn ? (
              <p className="mt-2 flex items-start gap-2 text-amber-400">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {t('超过 10 分钟：处理可能较慢，可继续，但建议裁剪后使用。')}
              </p>
            ) : (
              <p className="mt-2 text-emerald-400">{t('时长合适，可以直接开始。')}</p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setProbe(null)}>{t('重选')}</button>
              <button className="btn-primary" onClick={confirm}>{t('开始处理')}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function probeDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => {
      if (!isFinite(v.duration) || v.duration <= 0) return reject(new Error('bad duration'))
      resolve(v.duration)
    }
    v.onerror = () => reject(new Error('decode error'))
    v.src = URL.createObjectURL(file)
  })
}

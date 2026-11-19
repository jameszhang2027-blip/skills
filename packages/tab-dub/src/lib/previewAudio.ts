/** Timeline-faithful preview audio: schedules synthesized dub segments against the
 *  <video> playhead with a Web Audio lookahead scheduler.
 *
 *  Semantics (mirror the timeline, per user spec):
 *   - original audio: played by the <video> element itself — the PreviewPlayer mutes
 *     it when the original track is deleted (export uses the same deletedTracks flag)
 *   - dub segments: scheduled at their exact timeline start (source coords — the raw
 *     video element also runs on source coords), pausing/stopping with the video
 *   - subtitles: already drawn by PreviewPlayer's overlay canvas
 *
 *  Performance: 4 Hz lookahead tick (only while playing), AudioBuffers decoded once
 *  per blob and memoized, zero React re-renders (imperative Web Audio graph).
 */
import type { Segment } from '../types'
import { srcToOutput, type Interval } from '../lib/trim'

const LOOKAHEAD = 0.8 // seconds of scheduling horizon per tick
const TICK_MS = 250

interface DubEntry {
  id: string
  start: number
  end: number
  audio: Blob
}

export class DubAudioScheduler {
  private ctx: AudioContext | null = null
  private video: HTMLVideoElement | null = null
  private entries: DubEntry[] = []
  /** kept (non-cut) ranges in SOURCE coords — the raw <video> runs on source time,
   *  but dub segments live on the OUTPUT timeline. Without this mapping every cut
   *  shifts source time ahead of output time and later dub blocks miss their
   *  scheduling window entirely (first block plays, the rest stay silent). */
  private kept: Interval[] = []
  private buffers = new Map<Blob, Promise<AudioBuffer>>()
  private sources = new Set<AudioBufferSourceNode>()
  private scheduledIds = new Set<string>()
  /** segments whose audio has fully played out within their slot (shorter than the
   *  slot) — must not be re-scheduled every tick; cleared on setSegments / rewind */
  private finished = new Set<string>()
  private timer: number | null = null
  private detach: (() => void) | null = null
  /** test instrumentation: how many times each segment actually started playing */
  private startedCount = new Map<string, number>()

  /** smoke-test introspection (also handy for debugging from the console) */
  debugState() {
    return {
      entries: this.entries.length,
      kept: this.kept.length,
      ticker: this.timer != null,
      finished: [...this.finished],
      scheduled: [...this.scheduledIds],
      started: Object.fromEntries(this.startedCount),
    }
  }

  attach(video: HTMLVideoElement) {
    if (this.video === video) return
    this.detach?.()
    this.video = video
    const onPlay = () => this.start()
    const onPause = () => this.stopSources()
    // BUGFIX: a seek used to kill the scheduler FOREVER (ticker stopped, only a
    // fresh 'play' event re-armed it) — during playback the auto-skip over cut
    // regions fires 'seeked' regularly, so dub audio stopped after the first cut.
    // While still playing, re-arm the ticker instead of just dropping sources.
    const onSeek = () => {
      this.stopSources()
      if (this.video && !this.video.paused && !this.video.ended) this.start()
    }
    const onEnd = () => this.stopSources()
    const onEmpty = () => this.stopSources()
    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('seeked', onSeek)
    video.addEventListener('ended', onEnd)
    video.addEventListener('emptied', onEmpty)
    this.detach = () => {
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('seeked', onSeek)
      video.removeEventListener('ended', onEnd)
      video.removeEventListener('emptied', onEmpty)
      this.stopSources()
      this.stopTicker()
    }
  }

  detachAll() {
    this.detach?.()
    this.detach = null
    this.video = null
  }

  /** replace the dub entry list + kept ranges (called on any segments/cuts change);
   *  audio buffers are keyed by blob identity so re-dubs decode fresh, untouched
   *  segments stay cached */
  setSegments(segments: Segment[], kept: Interval[] = []) {
    this.kept = kept
    this.entries = segments
      .filter((s) => s.audio)
      // smart-fit audio may outlive the subtitle slot (audioEnd) — schedule to the
      // ACTUAL audio end, still never overlapping the next block
      .map((s) => ({ id: s.id, start: s.start, end: s.audioEnd ?? s.end, audio: s.audio! }))
      .sort((a, b) => a.start - b.start)
    // a re-dub may have replaced audio under the same id → re-arm scheduling
    this.stopSources()
    this.finished.clear()
  }

  dispose() {
    this.detachAll()
    this.buffers.clear()
    void this.ctx?.close().catch(() => undefined)
    this.ctx = null
  }

  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext
      this.ctx = new AC()
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  private decode(blob: Blob): Promise<AudioBuffer> {
    let p = this.buffers.get(blob)
    if (!p) {
      p = blob.arrayBuffer().then((buf) => this.ensureCtx().decodeAudioData(buf))
      p.catch(() => this.buffers.delete(blob)) // allow retry after a decode failure
      this.buffers.set(blob, p)
    }
    return p
  }

  private start() {
    if (!this.video) return
    this.ensureCtx()
    this.stopTicker()
    this.timer = window.setInterval(() => this.tick(), TICK_MS)
    this.tick() // schedule what is immediately due
  }

  private stopTicker() {
    if (this.timer != null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private stopSources() {
    for (const src of this.sources) {
      try { src.stop() } catch { /* already finished */ }
      try { src.disconnect() } catch { /* noop */ }
    }
    this.sources.clear()
    this.scheduledIds.clear()
    this.stopTicker()
  }

  private tick() {
    const video = this.video
    const ctx = this.ctx
    if (!video || !ctx || video.paused || video.ended) return
    // video element time (source coords, jumps over cuts) → output timeline time
    const outT = srcToOutput(this.kept, video.currentTime)
    const now = ctx.currentTime
    for (const seg of this.entries) {
      if (this.scheduledIds.has(seg.id)) continue
      // a segment is only "finished" while we're past its start; rewinding (seek
      // back before its start) re-arms it
      if (seg.start >= outT) this.finished.delete(seg.id)
      if (this.finished.has(seg.id)) continue
      let when: number | null = null
      let offset = 0
      if (seg.start >= outT && seg.start <= outT + LOOKAHEAD) {
        when = now + (seg.start - outT)
      } else if (seg.start < outT && outT < seg.end) {
        // playback resumed (or seeked) into the middle of a segment → play the rest
        when = now
        offset = outT - seg.start
      }
      if (when == null) continue
      this.scheduledIds.add(seg.id)
      void this.decode(seg.audio).then((buf) => {
        // video may have paused/seeks while decoding — drop stale sources
        if (!this.scheduledIds.has(seg.id) || !this.video || this.video.paused) return
        // mid-slot resume with an offset past the audio (audio shorter than its
        // slot) would start an instantly-ended source every tick → skip instead
        if (offset >= buf.duration - 0.01) {
          this.scheduledIds.delete(seg.id)
          this.finished.add(seg.id)
          return
        }
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.connect(ctx.destination)
        src.onended = () => {
          this.sources.delete(src)
          this.scheduledIds.delete(seg.id)
        }
        this.sources.add(src)
        this.startedCount.set(seg.id, (this.startedCount.get(seg.id) ?? 0) + 1)
        src.start(when!, offset)
      }, () => this.scheduledIds.delete(seg.id))
    }
  }
}

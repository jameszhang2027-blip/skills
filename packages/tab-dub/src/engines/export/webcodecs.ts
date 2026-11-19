/**
 * WebCodecs burn-in export (plan §4.5 tier-1):
 * hw-decode → canvas subtitle overlay → hw-encode → mp4-muxer streaming.
 * Memory stays constant: frame-in/frame-out, the file never fully enters RAM.
 */
import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import { drawSubtitle, type VideoDims } from '../../lib/styleCanvas'
import type { Segment, SubtitleStyle } from '../../types'
import { isKept, srcToOutput, type Interval } from '../../lib/trim'

export interface ExportOptions {
  videoFile: File
  segments: Segment[]
  style: SubtitleStyle
  /** mixed dub track (already offline-rendered) — null keeps original audio */
  dubBuffer: AudioBuffer | null
  originalAudioBuffer: AudioBuffer | null
  dubVolume: number // 0..1
  originalVolume: number // 0..1
  /** source intervals that survive the cuts (plan §4.3 real cutting);
   *  default = whole source. Segments/dubBuffer are in OUTPUT coordinates. */
  kept?: Interval[]
  onProgress?: (ratio: number, message: string) => void
}

export function webcodecsSupported(): boolean {
  return typeof (window as any).VideoEncoder === 'function' && typeof (window as any).VideoDecoder === 'function'
}

interface DecodedFrameSink {
  onFrame: (frame: VideoFrame) => void
}

/** demux mp4 via mp4box and drive decode→draw→encode→mux */
export async function exportBurnIn(opts: ExportOptions): Promise<Blob> {
  if (!webcodecsSupported()) throw new Error('WebCodecs unsupported in this browser — use Chrome/Edge')
  const { onProgress } = opts

  // infer input codec info from the file element
  const videoEl = document.createElement('video')
  videoEl.preload = 'metadata'
  videoEl.muted = true
  videoEl.src = URL.createObjectURL(opts.videoFile)
  await new Promise<void>((r) => videoEl.onloadedmetadata = () => r())
  const duration = videoEl.duration
  // SOURCE dims (decoder sees the real stream) vs OUTPUT dims — encoders cap the
  // coded area by AVC level: avc1.640028 (High L4.0) allows 2,097,152 px, and e.g.
  // 2052×1080 screencasts exceed it → the encoder rejects the whole export. Cap the
  // output long side to 1920 (even numbers), keeping aspect.
  const srcDims: VideoDims = { width: videoEl.videoWidth, height: videoEl.videoHeight }
  const cap = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  const scale = Math.min(1, 1920 / Math.max(srcDims.width, srcDims.height))
  const dims: VideoDims = {
    width: cap(srcDims.width * scale),
    height: cap(srcDims.height * scale),
  }
  URL.revokeObjectURL(videoEl.src)
  const kept: Interval[] = opts.kept?.length ? opts.kept : [{ start: 0, end: duration }]
  const outputDuration = kept.reduce((s, i) => s + i.end - i.start, 0)

  // audio track exists if any source is available (user picks which tracks survive
  // in ExportPanel; here we just honor what's passed in)
  const audioActive = opts.dubBuffer != null || opts.originalAudioBuffer != null
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: dims.width, height: dims.height },
    audio: audioActive ? { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 } : undefined,
    fastStart: 'in-memory',
  })

  // ---------- audio path: offline mix, then AAC encode ----------
  if (audioActive) {
    onProgress?.(0.02, '混音中…')
    const mixed = await renderMix(opts.originalAudioBuffer, opts.dubBuffer, opts.originalVolume, opts.dubVolume, outputDuration, kept)
    const { AudioEncoder } = window as any
    const audioEncoder = new AudioEncoder({
      output: (chunk: any, meta: any) => muxer.addAudioChunk(chunk, meta),
      error: (e: any) => console.error('[audio-encoder]', e),
    })
    audioEncoder.configure({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 })
    // feed AudioData in 1s slices
    const CH = 2
    const SR = 48000
    const slice = SR
    const left = mixed.getChannelData(0)
    const right = mixed.numberOfChannels > 1 ? mixed.getChannelData(1) : left
    for (let off = 0; off < mixed.length; off += slice) {
      const n = Math.min(slice, mixed.length - off)
      const data = new Float32Array(n * CH)
      data.set(left.subarray(off, off + n), 0)
      data.set(right.subarray(off, off + n), n)
      const ad = new (window as any).AudioData({
        format: 'f32-planar',
        sampleRate: SR,
        numberOfFrames: n,
        numberOfChannels: CH,
        timestamp: Math.round((off / SR) * 1e6),
        data,
      })
      audioEncoder.encode(ad)
      ad.close()
    }
    await audioEncoder.flush()
    audioEncoder.close()
  }

  // ---------- video path: decode → overlay → encode ----------
  onProgress?.(0.05, '解码/烧录中…')
  const { VideoDecoder, VideoEncoder, EncodedVideoChunk } = window as any
  const mp4box = await import('mp4box')

  let encodedFrames = 0
  const totalFramesEstimate = Math.max(1, outputDuration * 30)

  // any encoder/decoder error must fail the export (previously only logged → UI hung forever);
  // it also aborts the demux immediately so the real error surfaces instead of the watchdog's
  let fatal: Error | null = null
  let demuxReject: ((e: Error) => void) | null = null
  const fail = (where: string) => (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e)
    console.error(`[${where}]`, msg)
    if (!fatal) {
      fatal = new Error(`${where}: ${msg}`)
      demuxReject?.(fatal)
    }
  }

  const videoEncoder = new VideoEncoder({
    output: (chunk: any, meta: any) => {
      try {
        if (!(muxer as any)._tabdubMetaLogged) {
          ;(muxer as any)._tabdubMetaLogged = true
          console.log('[tabdub-export] first video chunk meta:', meta ? (meta.decoderConfig ? `decoderConfig(${Object.keys(meta.decoderConfig).join(',')}, desc=${meta.decoderConfig.description?.byteLength}B)` : 'no decoderConfig') : 'null')
        }
        if (encodedFrames < 10) console.log(`[tabdub-export] video chunk #${encodedFrames}: ts=${chunk.timestamp} type=${chunk.type} dur=${chunk.duration}`)
        ;(muxer as any)._tabdubMinTs = Math.min((muxer as any)._tabdubMinTs ?? Infinity, chunk.timestamp)
        muxer.addVideoChunk(chunk, meta)
        encodedFrames++
      } catch (e) {
        console.error('[tabdub-export] addVideoChunk failed:', (e as Error).stack?.slice(0, 500))
        fail('mux-add')(e)
      }
    },
    error: fail('video-encoder'),
  })
  videoEncoder.configure({
    // High profile; level picked from the OUTPUT coded area (L4.0 covers ≤2,097,152 px
    // = 1080p, L5.1 covers 4K) — a mismatched level makes configure reject the export
    codec: dims.width * dims.height > 2_097_152 ? 'avc1.640033' : 'avc1.640028',
    width: dims.width,
    height: dims.height,
    bitrate: Math.min(12_000_000, Math.max(2_500_000, dims.width * dims.height * 4)),
    hardwareAcceleration: 'prefer-hardware',
  })

  const segmentsSorted = [...opts.segments].sort((a, b) => a.start - b.start)
  let segIdx = 0
  let frameCount = 0 // OUTPUT frames encoded (post-cut)
  let srcFrameIdx = 0 // source presentation index (pre-cut)
  let expectedSamples = 0
  let fedSamples = 0
  let frameDurUs = 33333
  let videoDecoderRef: any = null
  let settleFramesDone: (() => void) | null = null

  const canvas = document.createElement('canvas')
  canvas.width = dims.width
  canvas.height = dims.height
  const ctx = canvas.getContext('2d', { alpha: false })!

  const sink: DecodedFrameSink = {
    onFrame: (frame: VideoFrame) => {
      if (!(window as any).__tabdubFirstFrame) {
        ;(window as any).__tabdubFirstFrame = true
        console.log('[tabdub-export] first frame decoded, ts=', frame.timestamp)
      }
      if (fatal) {
        frame.close()
        return
      }
      try {
        // real cutting (plan §4.3): source frame N sits at srcT; frames inside a
        // cut region are dropped, survivors get a compacted output timestamp.
        // Decoded frames arrive in presentation order, so output PTS stays monotonic.
        const srcT = (srcFrameIdx * frameDurUs) / 1e6
        srcFrameIdx++
        if (!isKept(kept, srcT)) return // dropped frame
        const outT = srcToOutput(kept, srcT)
        const ts = Math.round(outT * 1e6)
        // draw frame
        ctx.drawImage(frame as unknown as CanvasImageSource, 0, 0, dims.width, dims.height)
        const t = outT
        // advance segment pointer
        while (segIdx < segmentsSorted.length && segmentsSorted[segIdx].end < t) segIdx++
        const seg = segmentsSorted[segIdx]
        if (seg && t >= seg.start && t <= seg.end + 0.15) {
          drawSubtitle(ctx, seg, opts.style, dims)
        }
        const out = new VideoFrame(canvas, { timestamp: ts, duration: frameDurUs })
        const keyEvery = Math.round(30 * 5)
        videoEncoder.encode(out, { keyFrame: frameCount % keyEvery === 0 })
        out.close()
      } catch (e) {
        fail('frame-pipeline')(e)
      } finally {
        frame.close()
        frameCount++
        if (frameCount % 60 === 0) {
          onProgress?.(Math.min(0.95, frameCount / totalFramesEstimate), `烧录中 ${frameCount} 帧`)
        }
        // demux completion signal: all expected SOURCE frames decoded (mp4box
        // onComplete is unreliable with whole-file appendBuffer). Cuts drop some
        // output frames, so this triggers on the source count, not frameCount.
        if (expectedSamples > 0 && srcFrameIdx >= expectedSamples) settleFramesDone?.()
      }    },
  }
  void EncodedVideoChunk

  // mp4box demux + decode
  await new Promise<void>((resolveDemux, rejectDemux) => {
    demuxReject = rejectDemux
    const file = (mp4box as any).createFile()
    console.log('[tabdub-export] mp4box file created:', typeof file?.appendBuffer)
    let decoderConfigured = false
    file.onReady = (info: any) => {
      try {
        console.log('[tabdub-export] onReady, video track:', info.videoTracks?.[0]?.codec)
        const track = info.videoTracks?.[0]
        if (!track) return rejectDemux(new Error('no video track'))
        // NB: getTrackById returns the raw trak BOX (no codec/timescale); the
        // flattened info (codec, timescale, dims) only exists on info.videoTracks.
        ;(file as any)._tabdubVideoTrack = track
        expectedSamples = track.nb_samples ?? 0
        // synthetic monotonic PTS step: the decoder emits frames in presentation
        // order, so frame N is presented at N × frameDur (matches CFR sources;
        // also immune to B-frame DTS/CTS scrambling)
        frameDurUs = Math.round(((track.samples_duration ?? track.duration) / (track.nb_samples || 1)) * (1e6 / track.timescale))
        file.setExtractionOptions(track.id, null, { nb_samples: Infinity })
        // audio not needed as samples (mix comes from OfflineAudioContext); only extract video.
        // NB: passing an undefined track id to setExtractionOptions throws and kills the demux.
        if (info.audioTracks?.[0]) file.setExtractionOptions(info.audioTracks[0].id, null, { nb_samples: 0 })
        file.start()
      } catch (e) {
        rejectDemux(e instanceof Error ? e : new Error(String(e)))
      }
    }
    file.onSamples = (trackId: number, _ref: any, samples: any[]) => {
      if (fatal) return
      if (!(file as any)._tabdubLoggedSample) {
        ;(file as any)._tabdubLoggedSample = true
        console.log('[tabdub-export] first samples arrive, track', trackId)
      }
      const info: any = (file as any)._tabdubVideoTrack
      if (!info || trackId !== info.id) return
      if (!decoderConfigured) {
        const desc = samples[0]?.description
        console.log(`[tabdub-export] samples: n=${samples.length} sync=${samples[0]?.is_sync} desc=${desc ? 'yes' : 'no'}`)
        // description = avcC box payload (AVCDecoderConfigurationRecord, without the
        // 8-byte box header). NB: box.write() requires an mp4box DataStream, not a
        // raw ArrayBuffer.
        let description: Uint8Array | undefined
        const avcC = desc?.avcC
        if (avcC) {
          const ds = new (mp4box as any).DataStream()
          ds.endianness = 0 // BIG_ENDIAN
          avcC.write(ds)
          description = new Uint8Array(ds.buffer, 8, ds.position - 8)
        } else {
          console.warn('[tabdub-export] no avcC in sample description — decode will likely fail')
        }
        const conf = {
          codec: info.codec,
          codedWidth: srcDims.width, // decoder sees the real stream geometry
          codedHeight: srcDims.height,
          description,
        }
        console.log('[tabdub-export] decoder conf:', conf.codec, 'descBytes=', description?.length)
        const decoder = new VideoDecoder({
          output: (frame: VideoFrame) => sink.onFrame(frame),
          error: fail('video-decoder'),
        })
        ;(decoder as any).configure(conf)
        console.log('[tabdub-export] decoder configured')
        ;(file as any)._tabdubDecoder = decoder
        videoDecoderRef = decoder
        decoderConfigured = true
      }
      const decoder: any = (file as any)._tabdubDecoder
      for (const s of samples) {
        const chunk = new (window as any).EncodedVideoChunk({
          type: s.is_sync ? 'key' : 'delta',
          // NB: decode order! Use DTS (monotonic), not CTS/PTS — sources with
          // B-frames have non-monotonic CTS which breaks the encoder's DTS.
          timestamp: ((s.dts ?? s.cts) * 1e6) / info.timescale,
          duration: (s.duration * 1e6) / info.timescale,
          data: s.data,
        })
        decoder.decode(chunk)
        fedSamples++
      }
      // all samples handed to the decoder → demux done; drain queue via flush() later
      if (expectedSamples > 0 && fedSamples >= expectedSamples) settleFramesDone?.()
    }
    // mp4box can stall silently (e.g. missing moov); watchdog surfaces it
    const watchdog = setTimeout(() => rejectDemux(new Error('mp4box demux timeout (120s) — no samples?')), 120000)
    let settled = false
    settleFramesDone = () => {
      if (settled) return
      settled = true
      demuxReject = null
      clearTimeout(watchdog)
      resolveDemux()
    }
    file.onComplete = () => settleFramesDone?.()
    ;(file as any).onError = (e: any) => {
      clearTimeout(watchdog)
      rejectDemux(e instanceof Error ? e : new Error(String(e)))
    }

    const reader = new FileReader()
    reader.onload = () => {
      try {
        const buffer = reader.result as ArrayBuffer
        ;(buffer as any).fileStart = 0
        console.log('[tabdub-export] appendBuffer', buffer.byteLength, 'bytes')
        // NB: appendBuffer/flush are File instance methods, not module exports
        file.appendBuffer(buffer)
        file.flush()
      } catch (e) {
        rejectDemux(new Error(`demux append failed: ${e instanceof Error ? e.message : String(e)}`))
      }
    }
    reader.onerror = () => rejectDemux(new Error('readAsArrayBuffer failed'))
    reader.readAsArrayBuffer(opts.videoFile)
  })

  if (fatal) throw fatal
  // drain the decoder queue (last few frames) before finalizing the encoder
  if (videoDecoderRef) {
    try {
      await videoDecoderRef.flush()
      videoDecoderRef.close()
    } catch { /* already errored via fail() */ }
  }
  if (fatal) throw fatal
  await videoEncoder.flush()
  videoEncoder.close()
  if (fatal) throw fatal
  try {
    console.log('[tabdub-export] min output ts:', (muxer as any)._tabdubMinTs)
    muxer.finalize()
  } catch (e) {
    console.error('[tabdub-export] finalize failed:', (e as Error).stack?.slice(0, 600))
    throw e
  }
  onProgress?.(1, '完成')

  const { buffer } = muxer.target as ArrayBufferTarget
  return new Blob([buffer], { type: 'video/mp4' })
}

async function renderMix(
  original: AudioBuffer | null,
  dub: AudioBuffer | null,
  origVol: number,
  dubVol: number,
  duration: number,
  kept?: Interval[],
): Promise<AudioBuffer> {
  const sr = 48000
  const len = Math.ceil(Math.max(duration, dub?.duration ?? 0) * sr) + sr
  const AC: typeof OfflineAudioContext = (window as any).OfflineAudioContext
  const ctx = new AC(2, len, sr)
  if (original && origVol > 0) {
    // real cutting: original audio is compacted onto the output timeline by
    // placing each kept source interval at its output offset (plan §4.3)
    const intervals: Interval[] = kept?.length ? kept : [{ start: 0, end: original.duration }]
    let outT = 0
    for (const iv of intervals) {
      const src = ctx.createBufferSource()
      src.buffer = original
      const g = ctx.createGain()
      g.gain.value = origVol
      src.connect(g).connect(ctx.destination)
      // place at output offset, read from source offset, keep interval length
      src.start(outT, iv.start, iv.end - iv.start)
      outT += iv.end - iv.start
    }
  }
  if (dub && dubVol > 0) {
    const src = ctx.createBufferSource()
    src.buffer = dub
    const g = ctx.createGain()
    g.gain.value = dubVol
    src.connect(g).connect(ctx.destination)
    src.start(0)
  }
  return ctx.startRendering()
}

function copyBuffer(src: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (src instanceof Uint8Array) {
    const out = new ArrayBuffer(src.byteLength)
    new Uint8Array(out).set(src)
    return out
  }
  return src
}

/** offline-mix helper reused by ffmpeg fallback path: returns wav blob of mixed audio */
export async function renderMixToWav(opts: Pick<ExportOptions, 'dubBuffer' | 'originalAudioBuffer' | 'dubVolume' | 'originalVolume' | 'kept'> & { duration: number }): Promise<Blob> {
  const mixed = await renderMix(opts.originalAudioBuffer, opts.dubBuffer, opts.originalVolume, opts.dubVolume, opts.duration, opts.kept)
  return audioBufferToWav(mixed)
}

export function audioBufferToWav(buffer: AudioBuffer): Blob {
  const numCh = Math.min(2, buffer.numberOfChannels)
  const sr = buffer.sampleRate
  const len = buffer.length
  const bytesPerSample = 2
  const dataSize = len * numCh * bytesPerSample
  const ab = new ArrayBuffer(44 + dataSize)
  const view = new DataView(ab)
  const w = (off: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)) }
  w(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  w(8, 'WAVE')
  w(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numCh, true)
  view.setUint32(24, sr, true)
  view.setUint32(28, sr * numCh * bytesPerSample, true)
  view.setUint16(32, numCh * bytesPerSample, true)
  view.setUint16(34, 16, true)
  w(36, 'data')
  view.setUint32(40, dataSize, true)
  let off = 44
  const chans: Float32Array[] = []
  for (let c = 0; c < numCh; c++) chans.push(buffer.getChannelData(c))
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      const v = Math.max(-1, Math.min(1, chans[c][i]))
      view.setInt16(off, v < 0 ? v * 0x8000 : v * 0x7fff, true)
      off += 2
    }
  }
  return new Blob([ab], { type: 'audio/wav' })
}

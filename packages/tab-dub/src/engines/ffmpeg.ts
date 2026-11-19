/** ffmpeg.wasm engine — trim / audio-mux quick path / fallback burn-in export (plan §3.2, §4.5) */

let ff: any = null
let ffLoading: Promise<any> | null = null

// cores ship with the app under public/ffmpeg/ (no unpkg CDN dependency → works
// fully offline / on GitHub Pages). BASE_URL is Vite-baked ("/", or "/<repo>/" for
// subpath deploys); this module is MAIN-THREAD only, so root-relative fetches are safe.
const BASE: string = (import.meta as any).env?.BASE_URL ?? '/'
const coreDir = (p: string) => `${BASE.endsWith('/') ? BASE : BASE + '/'}ffmpeg/${p}`

export async function getFFmpeg(onLog?: (msg: string) => void): Promise<any> {
  if (ff) return ff
  if (ffLoading) return ffLoading
  ffLoading = (async () => {
    const { FFmpeg } = await import('@ffmpeg/ffmpeg')
    const { toBlobURL, fetchFile } = await import('@ffmpeg/util')
    const inst = new FFmpeg()
    if (onLog) inst.on('log', ({ message }: any) => onLog(message))
    const hasSAB = typeof SharedArrayBuffer !== 'undefined'
    const dir = hasSAB ? coreDir('core-mt') : coreDir('core')
    await inst.load({
      coreURL: await toBlobURL(`${dir}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${dir}/ffmpeg-core.wasm`, 'application/wasm'),
      ...(hasSAB ? { workerURL: await toBlobURL(`${dir}/ffmpeg-core.worker.js`, 'text/javascript') } : {}),
    })
    void fetchFile
    ff = inst
    return inst
  })()
  return ffLoading
}

export interface ExtractedAudio {
  wav: Blob
}

/** extract 16k mono wav — used only when WebAudio decode fails (plan: WebAudio is primary) */
export async function extractAudioWav(file: File): Promise<Blob> {
  const ffmpeg = await getFFmpeg()
  await ffmpeg.writeFile('in_media', await ffmpeg.blobToInput?.(file) ?? file)
  await ffmpeg.exec(['-i', 'in_media', '-vn', '-ac', '1', '-ar', '16000', '-f', 'wav', 'out.wav'])
  const data = await ffmpeg.readFile('out.wav')
  await ffmpeg.deleteFile('in_media')
  await ffmpeg.deleteFile('out.wav')
  return new Blob([data as unknown as BlobPart], { type: 'audio/wav' })
}

/**
 * Quick path (plan §4.5): dub-only export — video stream copy, seconds-fast.
 * dubWav already mixed offline by caller.
 * With cuts (kept intervals): cut the video per interval via stream-copy
 * segments (keyframe-snapped) + concat, then lay the dub track on top.
 */
export async function muxDubOnly(
  video: File,
  dubWav: Blob,
  onProgress?: (ratio: number) => void,
  kept?: { start: number; end: number }[],
): Promise<Blob> {
  const ffmpeg = await getFFmpeg()
  ffmpeg.on('progress', ({ progress }: any) => onProgress?.(progress))
  await ffmpeg.writeFile('in_video', await fileToU8(video))
  await ffmpeg.writeFile('dub.wav', await fileToU8(dubWav))

  const full = !kept || kept.length === 0 || (kept.length === 1 && kept[0].start === 0)
  if (full) {
    await ffmpeg.exec([
      '-i', 'in_video', '-i', 'dub.wav',
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k',
      '-shortest', 'out.mp4',
    ])
  } else {
    // per-interval stream-copy segments, then concat (fast, keyframe-snapped)
    for (let i = 0; i < kept.length; i++) {
      await ffmpeg.exec([
        '-ss', String(kept[i].start), '-to', String(kept[i].end),
        '-i', 'in_video', '-c', 'copy', '-avoid_negative_ts', 'make_zero',
        `seg_${i}.mp4`,
      ])
      onProgress?.((i + 1) / (kept.length + 1) * 0.7)
    }
    const list = kept.map((_, i) => `file 'seg_${i}.mp4'`).join('\n')
    await ffmpeg.writeFile('list.txt', new TextEncoder().encode(list))
    await ffmpeg.exec([
      '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-i', 'dub.wav',
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k',
      '-shortest', 'out.mp4',
    ])
    await ffmpeg.deleteFile('list.txt')
    for (let i = 0; i < kept.length; i++) await ffmpeg.deleteFile(`seg_${i}.mp4`)
  }
  const data = await ffmpeg.readFile('out.mp4')
  await ffmpeg.deleteFile('in_video')
  await ffmpeg.deleteFile('dub.wav')
  return new Blob([data as unknown as BlobPart], { type: 'video/mp4' })
}

/** build a trim+concat filter_complex that compacts source into the output timeline */
export function compactFilter(kept: { start: number; end: number }[], media: 'v' | 'a'): string {
  const t = media === 'v' ? 'trim' : 'atrim'
  const pts = media === 'v' ? 'setpts=PTS-STARTPTS' : 'asetpts=PTS-STARTPTS'
  const parts = kept.map(
    (iv, i) => `[0:${media === 'v' ? 'v' : 'a'}]${t}=start=${iv.start.toFixed(3)}:end=${iv.end.toFixed(3)},${pts}[c${i}]`,
  )
  const join = kept.map((_, i) => `[c${i}]`).join('')
  parts.push(`${join}concat=n=${kept.length}:v=${media === 'v' ? 1 : 0}:a=${media === 'v' ? 0 : 1}[${media}out]`)
  return parts.join(';')
}

/** fallback burn-in: subtitles filter with ASS + dub mix (plan §4.5 tier-2).
 *  With cuts, video/audio are compacted onto the output timeline via
 *  trim+concat filter_complex before burning. */
export async function burnInFallback(
  video: File,
  ass: string,
  dubWav: Blob | null,
  opts: { preset?: string; onProgress?: (ratio: number) => void; kept?: { start: number; end: number }[] } = {},
): Promise<Blob> {
  const ffmpeg = await getFFmpeg()
  opts.onProgress?.(0)
  ffmpeg.on('progress', ({ progress }: any) => opts.onProgress?.(progress))
  await ffmpeg.writeFile('subs.ass', new TextEncoder().encode(ass))
  if (dubWav) await ffmpeg.writeFile('dub.wav', await fileToU8(dubWav))

  const kept = opts.kept?.length ? opts.kept : undefined
  const full = !kept || (kept.length === 1 && kept[0].start === 0)

  const args: string[] = ['-i', 'in_video']
  if (dubWav) args.push('-i', 'dub.wav')

  if (full) {
    args.push('-vf', 'ass=subs.ass')
    if (dubWav) {
      args.push('-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-preset', opts.preset ?? 'ultrafast', '-crf', '23', '-c:a', 'aac', '-b:a', '160k')
    } else {
      args.push('-c:v', 'libx264', '-preset', opts.preset ?? 'ultrafast', '-crf', '23', '-c:a', 'copy')
    }
  } else {
    // cut + subtitle burn in one graph; dub (output coords) replaces audio as-is
    const graph = dubWav
      ? `${compactFilter(kept!, 'v')};[vout]ass=subs.ass[vf]`
      : `${compactFilter(kept!, 'v')};${compactFilter(kept!, 'a')};[vout]ass=subs.ass[vf]`
    args.push('-filter_complex', graph, '-map', '[vf]')
    if (dubWav) {
      args.push('-map', '1:a:0', '-c:v', 'libx264', '-preset', opts.preset ?? 'ultrafast', '-crf', '23', '-c:a', 'aac', '-b:a', '160k')
    } else {
      args.push('-map', '[aout]', '-c:v', 'libx264', '-preset', opts.preset ?? 'ultrafast', '-crf', '23', '-c:a', 'aac', '-b:a', '160k')
    }
  }
  args.push('-movflags', '+faststart', 'out.mp4')

  // try WORKERFS zero-copy mount; fall back to MEMFS write
  try {
    const workerfs = (ffmpeg as any).mount
    if (typeof workerfs === 'function') {
      await ffmpeg.mount('WORKERFS' as any, { files: [{ name: 'in_video', data: video }] } as any, '/work')
      await ffmpeg.exec(args.map((a) => (a === 'in_video' ? '/work/in_video' : a)))
      await ffmpeg.unmount('/work')
    } else {
      await ffmpeg.writeFile('in_video', await fileToU8(video))
      await ffmpeg.exec(args)
    }
  } catch {
    await ffmpeg.writeFile('in_video', await fileToU8(video))
    await ffmpeg.exec(args)
  }

  const data = await ffmpeg.readFile('out.mp4')
  try { await ffmpeg.deleteFile('in_video') } catch { /* mounted */ }
  await ffmpeg.deleteFile('subs.ass')
  if (dubWav) await ffmpeg.deleteFile('dub.wav')
  return new Blob([data as unknown as BlobPart], { type: 'video/mp4' })
}

async function fileToU8(f: Blob): Promise<Uint8Array> {
  return new Uint8Array(await f.arrayBuffer())
}

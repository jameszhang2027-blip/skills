/** Dub-audio fitting (user rule: NO block may ever overlap another).
 *  A synthesized line is fitted into the available timeline room:
 *   - fits naturally → blob returned unchanged (identity preserved for caches)
 *   - too long → time-compressed via playbackRate (≤ maxRate), rendered in an
 *     OfflineAudioContext so the result is EXACTLY room-long
 *   - still too long at the cap → truncated (flagged so the UI can warn)
 *  Two strategies use this primitive (DubPanel):
 *   - strict 严格贴合: room = subtitle slot only
 *   - smart 智能适配: room extends into the following gap, up to the next block */
import { audioBufferToWav } from '../engines/export/webcodecs'

export interface DubFit {
  blob: Blob
  /** fitted duration in seconds */
  dur: number
  /** time-compression applied (1 = natural speed) */
  rate: number
  /** true if the tail had to be cut off even at max rate */
  truncated: boolean
}

export async function fitDubAudio(blob: Blob, room: number, maxRate: number): Promise<DubFit> {
  if (!(room > 0.05)) return { blob, dur: 0, rate: 1, truncated: true }
  const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext
  const probe = new AC()
  let buf: AudioBuffer
  try {
    buf = await probe.decodeAudioData(await blob.arrayBuffer())
  } finally {
    void probe.close().catch(() => undefined)
  }
  if (buf.duration <= room * 1.01) {
    return { blob, dur: buf.duration, rate: 1, truncated: false }
  }
  const rate = Math.min(maxRate, buf.duration / room)
  const sr = buf.sampleRate
  const len = Math.max(1, Math.ceil(room * sr))
  const off = new (window as any).OfflineAudioContext(buf.numberOfChannels, len, sr)
  const src = off.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = rate
  src.connect(off.destination)
  src.start(0)
  const rendered = await off.startRendering()
  return {
    blob: audioBufferToWav(rendered),
    dur: rendered.duration,
    rate,
    truncated: buf.duration / room > maxRate + 0.01,
  }
}

/** Subscribe to the preview player's currentTime via rAF (plan §6: 播放头全轨联动).
 *  All times exposed here are OUTPUT coordinates (after real cuts) — the raw
 *  video element runs on source coordinates; mapping goes through the kept
 *  intervals (lib/trim). */
import { useEffect, useState } from 'react'
import { useProject, keptOf } from '../stores/project'
import { srcToOutput, outputToSrc } from './trim'

export function useVideoTime(): number {
  const playerEl = useProject((s) => s.playerEl)
  const row = useProject((s) => s.row)
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!playerEl) return
    let raf = 0
    let last = -1
    const loop = () => {
      // raw source time → output time (compacted timeline)
      const cur = srcToOutput(keptOf(row), playerEl.currentTime)
      if (cur !== last) {
        last = cur
        setT(cur)
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [playerEl, row])
  return t
}

/** seek to an output-time position */
export function seekTo(t: number) {
  const el = useProject.getState().playerEl
  if (!el) return
  el.currentTime = outputToSrc(keptOf(useProject.getState().row), t)
}

/** play [start,end] in output coordinates (pauses at the end of the range) */
export function playSegmentRange(start: number, end: number) {
  const state = useProject.getState()
  const el = state.playerEl
  if (!el) return
  const kept = keptOf(state.row)
  el.currentTime = outputToSrc(kept, start)
  void el.play()
  const stop = () => {
    if (srcToOutput(kept, el.currentTime) >= end) {
      el.pause()
      el.removeEventListener('timeupdate', stop)
    }
  }
  el.addEventListener('timeupdate', stop)
}

/** IndexedDB persistence via Dexie (plan §8 risk#2: refresh must never lose work) */
import Dexie, { type Table } from 'dexie'
import type { Segment, SubtitleStyle, ProjectMeta } from '../types'

export interface ProjectRow {
  id: string
  meta: ProjectMeta
  segments: Segment[]
  style: SubtitleStyle
  /** trim regions applied to the source, for provenance */
  trims?: { start: number; end: number }[]
  /** source intervals that survive the cuts (real media cutting, plan §4.3);
   *  absent on legacy rows → treat as [[0, meta.duration]] */
  kept?: { start: number; end: number }[]
  /** video-track split points (output coords, ascending) — JianYing 分割 on the video clip */
  videoCuts?: number[]
  /** number of stacked lanes on the sub / dub tracks (default 1, max 3) */
  subLanes?: number
  dubLanes?: number
  /** per-track visibility toggles (eye icon) — hidden original = muted preview,
   *  hidden dub = not scheduled, hidden sub = not drawn; drives export defaults */
  hiddenTracks?: Partial<TrackFlagMap>
  /** real data removal flags (dub/sub delete); original legacy rows may carry it
   *  as the old "export-mute" flag → migrated to hiddenTracks on load */
  deletedTracks?: Partial<TrackFlagMap>
  /** per-track edit locks (lock icon) — keys are track ids or `sub:N`/`dub:N` lanes;
   *  locked tracks are read-only AND not selectable (⌘/Ctrl+A skips them) */
  trackLocks?: Record<string, boolean>
}

/** per-track boolean flags (persistence shape; missing keys = false) */
export type TrackFlagMap = Record<'video' | 'original' | 'dub' | 'sub', boolean>

class TabDubDB extends Dexie {
  projects!: Table<ProjectRow, string>
  snapshots!: Table<{ id: string; projectId: string; at: number; row: ProjectRow }, string>
  /** raw video file per project — File is a Blob, IndexedDB persists it natively */
  videos!: Table<{ projectId: string; blob: Blob; name: string; type: string }, string>

  constructor() {
    super('tabdub')
    this.version(1).stores({
      projects: 'id, updatedAt',
      snapshots: 'id, projectId, at',
    })
    this.version(2).stores({
      videos: 'projectId',
    })
  }
}

export const db = new TabDubDB()

export function newProject(name: string, videoName: string, duration: number): ProjectRow {
  const now = Date.now()
  return {
    id: `p_${now}_${Math.random().toString(36).slice(2, 8)}`,
    meta: { id: '', name, videoName, createdAt: now, updatedAt: now, duration },
    segments: [],
    style: {} as unknown as SubtitleStyle, // filled by caller with DEFAULT_STYLE
  }
}

export async function saveProject(row: ProjectRow): Promise<void> {
  row.meta.updatedAt = Date.now()
  await db.projects.put(row)
}

export async function snapshotProject(row: ProjectRow): Promise<void> {
  const id = `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
  await db.snapshots.put({ id, projectId: row.id, at: Date.now(), row: structuredClone(row) })
  // keep last 20 snapshots per project
  const olds = await db.snapshots.where('projectId').equals(row.id).reverse().sortBy('at')
  if (olds.length > 20) {
    await db.snapshots.bulkDelete(olds.slice(20).map((s) => s.id))
  }
}

export async function latestSnapshot(projectId: string) {
  const list = await db.snapshots.where('projectId').equals(projectId).reverse().sortBy('at')
  return list[0] ?? null
}

/** debounced autosave */
let timer: ReturnType<typeof setTimeout> | null = null
export function autosave(row: ProjectRow, delay = 800): void {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void saveProject(row), delay)
}

/* ---------- per-project video blob (survives page refresh) ---------- */

export async function saveVideo(projectId: string, file: File): Promise<void> {
  await db.videos.put({ projectId, blob: file, name: file.name, type: file.type || 'video/mp4' })
}

export async function loadVideo(projectId: string): Promise<{ blob: Blob; name: string; type: string } | null> {
  return (await db.videos.get(projectId)) ?? null
}

/** delete a project with everything attached: row + video + snapshots */
export async function deleteProject(id: string): Promise<void> {
  await db.transaction('rw', db.projects, db.videos, db.snapshots, async () => {
    await db.projects.delete(id)
    await db.videos.delete(id)
    await db.snapshots.where('projectId').equals(id).delete()
  })
}

/** rename a project; returns the updated row (or null if it vanished) */
export async function renameProject(id: string, name: string): Promise<ProjectRow | null> {
  const row = await db.projects.get(id)
  if (!row) return null
  const next: ProjectRow = { ...row, meta: { ...row.meta, name, updatedAt: Date.now() } }
  await db.projects.put(next)
  return next
}

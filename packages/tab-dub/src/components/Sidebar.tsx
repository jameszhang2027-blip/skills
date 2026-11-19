/** 左侧项目导航：TabDub 标识 + 新建项目 + 已保存项目列表（IndexedDB）。
 *  解决「进入项目后回不去」的问题 — 任何界面下都能切换/新建项目。
 *  每个项目行 hover 出现 重命名/删除 操作；删除有二次确认弹框。 */
import { useEffect, useRef, useState } from 'react'
import { Film, Plus, Clock3, Pencil, Trash2, ChevronsLeft, ChevronsRight, Settings2, Languages } from 'lucide-react'
import { db, deleteProject, renameProject, type ProjectRow } from '../lib/db'
import { useT, useLang, setLang, type Lang } from '../i18n'
import ModelSettingsPanel from './editor/ModelSettingsPanel'

function fmtDur(s: number, t: (k: string, p?: Record<string, string | number>) => string): string {
  const m = Math.floor(s / 60)
  const sec = Math.round(s % 60)
  return m > 0 ? t('{m}分{s}秒', { m, s: sec }) : t('{s}秒', { s: sec })
}

function fmtTime(ts: number | undefined, t: (k: string, p?: Record<string, string | number>) => string): string {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  return sameDay ? t('今天 {hm}', { hm }) : `${d.getMonth() + 1}/${d.getDate()} ${hm}`
}

export default function Sidebar({ currentId, onOpen, onNew, collapsed, onToggleCollapse }: {
  currentId?: string
  onOpen: (row: ProjectRow) => void
  onNew: () => void
  /** icon-rail mode (56px) — labels/actions hidden, project avatars shown */
  collapsed: boolean
  onToggleCollapse: () => void
}) {
  const t = useT()
  const lang = useLang()
  const [rows, setRows] = useState<ProjectRow[]>([])
  /** id of the project being renamed inline (null = none) */
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  /** id of the project pending delete-confirm (modal) */
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null)
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false)
  const renameInput = useRef<HTMLInputElement>(null)

  const refresh = () =>
    void db.projects.toArray().then((rs) => setRows(rs.sort((a, b) => (b.meta.updatedAt ?? 0) - (a.meta.updatedAt ?? 0))))

  useEffect(() => {
    refresh()
  }, [currentId]) // refresh when switching projects (updatedAt changes ordering)

  useEffect(() => {
    if (renamingId) renameInput.current?.focus()
  }, [renamingId])

  const startRename = (r: ProjectRow) => {
    setRenamingId(r.id)
    setRenameValue(r.meta.name)
  }

  const commitRename = async () => {
    const id = renamingId
    if (!id) return
    const name = renameValue.trim()
    setRenamingId(null)
    if (!name || name === rows.find((r) => r.id === id)?.meta.name) return
    await renameProject(id, name)
    refresh()
  }

  const confirmDelete = async () => {
    const id = confirmDelId
    if (!id) return
    setConfirmDelId(null)
    await deleteProject(id) // row + video + snapshots (transactional in db.ts)
    if (id === currentId) onNew() // deleted the open project → back to the upload screen
    refresh()
  }

  const deleting = rows.find((r) => r.id === confirmDelId)

  return (
    <aside className={`relative flex h-full shrink-0 flex-col border-r border-zinc-800/80 bg-zinc-950/60 transition-[width] duration-200 ${collapsed ? 'w-14' : 'w-60'}`}>
      {/* collapse toggle: a small pill riding ON the sidebar edge, aligned with the
          logo's centerline (logo = pt-4 + h-7 → center at 30px; pill h-5 → top-5) —
          different icon per state (chevron points the way it will move) */}
      <button
        className="absolute -right-2.5 top-5 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-zinc-600 bg-zinc-800 text-zinc-300 shadow-md shadow-black/40 transition-colors hover:border-sky-400 hover:text-white"
        onClick={onToggleCollapse}
        title={collapsed ? t('展开侧栏') : t('折叠侧栏')}
      >
        {collapsed ? <ChevronsRight className="h-3 w-3" /> : <ChevronsLeft className="h-3 w-3" />}
      </button>
      <div className={`flex items-center gap-2 pt-4 ${collapsed ? 'flex-col px-1' : 'px-4'}`}>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-600 text-white">
          <Film className="h-4 w-4" />
        </span>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-semibold tracking-tight text-zinc-100">TabDub</h1>
            <p className="truncate text-[10px] text-zinc-500">{t('浏览器里的字幕配音工坊')}</p>
          </div>
        )}
      </div>

      <div className={`pt-4 ${collapsed ? 'px-1.5' : 'px-3'}`}>
        <button
          className={collapsed ? 'btn-primary w-full justify-center !px-0' : 'btn-primary w-full justify-center'}
          onClick={onNew}
          title={collapsed ? t('新建项目') : undefined}
        >
          <Plus className="h-4 w-4" /> {!collapsed && t('新建项目')}
        </button>
      </div>

      {!collapsed && <p className="px-4 pb-1 pt-5 text-[10px] font-medium uppercase tracking-wider text-zinc-600">{t('项目')}</p>}
      <div className={`min-h-0 flex-1 overflow-y-auto pb-4 ${collapsed ? 'pt-3' : 'space-y-1 px-3 pt-1'}`}>
        {rows.map((r) => {
          const active = r.id === currentId
          const renaming = r.id === renamingId
          if (collapsed) {
            // icon rail: first-letter avatar, full name on hover (title) — click opens
            return (
              <button
                key={r.id}
                title={r.meta.name}
                onClick={() => onOpen(r)}
                className={`mx-auto mb-1.5 flex h-9 w-9 items-center justify-center rounded-lg border text-xs font-semibold transition-colors ${
                  active ? 'border-sky-500 bg-sky-950/60 text-sky-300' : 'border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                }`}
              >
                {r.meta.name.slice(0, 1).toUpperCase()}
              </button>
            )
          }
          return (
            <div
              key={r.id}
              onClick={() => { if (!renaming) onOpen(r) }}
              className={`group relative w-full cursor-pointer rounded-lg border px-3 py-2 transition-colors ${
                active ? 'border-sky-600/70 bg-sky-950/40' : 'border-transparent hover:border-zinc-700 hover:bg-zinc-900'
              }`}
            >
              {renaming ? (
                /* inline rename: Enter/blur saves, Esc cancels */
                <input
                  ref={renameInput}
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={() => void commitRename()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void commitRename()
                    if (e.key === 'Escape') setRenamingId(null)
                  }}
                  className="w-full rounded border border-sky-600/60 bg-zinc-900 px-1.5 py-0.5 text-xs text-zinc-100 outline-none"
                />
              ) : (
                <>
                  <p className={`truncate pr-12 text-xs font-medium ${active ? 'text-sky-300' : 'text-zinc-200'}`}>
                    {r.meta.name}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 truncate text-[10px] text-zinc-500">
                    <Clock3 className="h-3 w-3 shrink-0" />
                    {fmtTime(r.meta.updatedAt, t)}
                    <span className="text-zinc-700">·</span>
                    {t('{n} 段', { n: r.segments.length })}
                    <span className="text-zinc-700">·</span>
                    {fmtDur(r.meta.duration, t)}
                  </p>
                  {/* hover actions: rename / delete */}
                  <div className="absolute right-1.5 top-1.5 hidden gap-0.5 group-hover:flex">
                    <button
                      title={t('重命名')}
                      className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                      onClick={(e) => { e.stopPropagation(); startRename(r) }}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      title={t('删除项目')}
                      className="rounded p-1 text-zinc-500 hover:bg-red-500/15 hover:text-red-400"
                      onClick={(e) => { e.stopPropagation(); setConfirmDelId(r.id) }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </>
              )}
            </div>
          )
        })}
        {rows.length === 0 && !collapsed && (
          <p className="px-2 py-4 text-[11px] leading-relaxed text-zinc-600">
            {t('还没有项目 — 新建并上传视频后，项目会自动保存在浏览器本地')}
          </p>
        )}
      </div>

      {!collapsed && (
        <div className="border-t border-zinc-800/80 px-3 py-2">
          {/* language switcher: manual pick → persisted (tabdub-lang) */}
          <div className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-[11px] text-zinc-500">
            <Languages className="h-3.5 w-3.5 shrink-0" />
            <span className="shrink-0">{t('界面语言')}</span>
            <div className="ml-auto flex gap-0.5 rounded-md bg-zinc-900 p-0.5">
              {([['zh', '中文'], ['en', 'EN']] as const).map(([id, label]) => (
                <button
                  key={id}
                  className={`rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                    lang === id ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                  onClick={() => setLang(id as Lang)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <button
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-[11px] text-zinc-500 transition-colors hover:bg-zinc-900 hover:text-zinc-300"
            onClick={() => setModelSettingsOpen(true)}
          >
            <Settings2 className="h-3.5 w-3.5 shrink-0" />
            {t('模型与网络设置')}
          </button>
          <p className="px-1.5 pb-1 pt-1 text-[10px] leading-relaxed text-zinc-600">
            {t('项目与模型均在本地 · 视频不会上传')}
          </p>
        </div>
      )}
      {collapsed && (
        <div className="border-t border-zinc-800/80 px-1.5 py-2">
          <button
            className="flex w-full justify-center rounded-lg py-1.5 text-zinc-500 transition-colors hover:bg-zinc-900 hover:text-zinc-300"
            title={t('模型与网络设置')}
            onClick={() => setModelSettingsOpen(true)}
          >
            <Settings2 className="h-4 w-4" />
          </button>
        </div>
      )}

      {modelSettingsOpen && <ModelSettingsPanel onClose={() => setModelSettingsOpen(false)} />}

      {/* delete confirm modal (two-step): matches the timeline delete dialog styling */}
      {deleting && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setConfirmDelId(null)}
        >
          <div
            className="w-80 rounded-xl border border-zinc-700/80 bg-zinc-900 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-zinc-100">{t('删除项目「{name}」？', { name: deleting.meta.name })}</h3>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              {t('将同时删除它的视频、{n} 条字幕、已合成的配音和全部快照。', { n: deleting.segments.length })}
              <span className="text-red-400">{t('此操作不可恢复。')}</span>
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button className="btn-ghost !py-1.5 text-xs" onClick={() => setConfirmDelId(null)}>
                {t('取消')}
              </button>
              <button
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-500"
                onClick={() => void confirmDelete()}
              >
                {t('删除')}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}

/**
 * 自定义 Tooltip（原生 title 在部分 WebView 环境不弹、延迟不可控 — 弃用）。
 * - portal 渲染到 body，fixed 定位 + 视口翻转钳制，永不撑出滚动条、永不被裁剪
 * - hover 延迟 ~300ms 弹出（防误触），离开即消失
 * - 支持单行 title 或 双行（label + desc）
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface TipContent {
  /** 第一行：名称（较亮） */
  label: string
  /** 第二行：说明（较暗，可省略） */
  desc?: string
}

interface TooltipState {
  /** anchor 的视口矩形（浮动卡片贴着它定位） */
  rect: { left: number; top: number; right: number; bottom: number }
  content: TipContent
}

/** 全局共享的 hover 延迟句柄 — 切换目标时先取消上一个的定时器 */
let pendingTimer: ReturnType<typeof setTimeout> | null = null
let activeSetter: ((s: TooltipState | null) => void) | null = null

function clearPending() {
  if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null }
}

/** 在 anchor 元素上注册 tooltip：返回需要挂到元素上的 props */
export function tipProps(content: TipContent | string | null, delay = 300) {
  const c: TipContent | null =
    typeof content === 'string' ? { label: content } : content
  return {
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (!c || e.pointerType === 'touch') return
      const el = e.currentTarget
      clearPending()
      pendingTimer = setTimeout(() => {
        const r = el.getBoundingClientRect()
        activeSetter?.({ rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, content: c })
      }, delay)
    },
    onPointerLeave: () => {
      clearPending()
      activeSetter?.(null)
    },
    onPointerDown: () => {
      // 点击后立刻收起（操作进行中不需要一块提示悬浮着）
      clearPending()
      activeSetter?.(null)
    },
  }
}

/** 单例浮层 — 挂在 App 根部一次即可 */
export function TooltipLayer() {
  const [state, setState] = useState<TooltipState | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  useEffect(() => {
    activeSetter = setState
    return () => { activeSetter = null; clearPending() }
  }, [])

  if (!state) return null
  const { rect, content } = state
  // 视口尺寸（portal 到 body，不受任何 overflow 裁剪）
  const vw = window.innerWidth
  const vh = window.innerHeight
  // 预估卡片尺寸（宽随内容钳到 260，高按有无 desc 两档）
  const w = Math.min(260, Math.max(90, content.label.length * 13 + (content.desc ? 0 : 8)))
  const h = content.desc ? 46 : 26
  // 默认在 anchor 上方居中；贴顶时翻到下方；水平钳制在视口内
  let left = (rect.left + rect.right) / 2 - w / 2
  left = Math.max(8, Math.min(vw - w - 8, left))
  let top = rect.top - h - 8
  if (top < 8) top = Math.min(vh - h - 8, rect.bottom + 8)

  return createPortal(
    <div
      className="pointer-events-none fixed z-[9999] rounded-lg border border-zinc-600/70 bg-zinc-900/95 px-2.5 py-1.5 shadow-xl shadow-black/50 backdrop-blur"
      style={{ left, top, maxWidth: 260 }}
    >
      <div className="text-[11px] font-medium leading-4 text-zinc-100">{content.label}</div>
      {content.desc && <div className="mt-0.5 text-[10px] leading-4 text-zinc-400">{content.desc}</div>}
    </div>,
    document.body,
  )
}

/** 便捷包装：给子节点包上 tooltip（用于不想内联 props 的场景） */
export function Tipped({ tip, children, delay }: { tip: TipContent | string | null; children: ReactNode; delay?: number }) {
  return <span {...tipProps(tip, delay)} className="inline-flex">{children}</span>
}

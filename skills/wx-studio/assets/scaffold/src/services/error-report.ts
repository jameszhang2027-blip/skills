// ============ 全局错误黑匣子（weapp/H5 通用） ============
// 用途：无开发者工具环境下远程定位真机白屏/崩溃
// 查看：mp.weixin.qq.com → 开发管理 → 运维中心 → 实时日志（weapp）
//       H5 端直接 console
import Taro from '@tarojs/taro'

/* eslint-disable @typescript-eslint/no-explicit-any */
type RtLog = { error: (...a: any[]) => void; warn: (...a: any[]) => void; info: (...a: any[]) => void }

let rtlog: RtLog | null = null
try {
  // weapp 运行时才有；H5 无此 API，静默跳过
  rtlog = (Taro as unknown as { getRealtimeLogManager?: () => RtLog }).getRealtimeLogManager?.() ?? null
} catch {
  rtlog = null
}

function serialize(v: unknown): unknown {
  if (v instanceof Error) return v.stack || v.message
  if (typeof v === 'object' && v !== null) {
    try {
      return JSON.stringify(v)?.slice(0, 2000)
    } catch {
      return String(v)
    }
  }
  return v
}

/** 上报错误：实时日志（远程可查）+ console（本地可查） */
export function reportError(tag: string, ...args: unknown[]): void {
  const payload = args.map(serialize)
  try {
    console.error(`[${tag}]`, ...payload)
  } catch {
    /* ignore */
  }
  try {
    rtlog?.error(tag, ...payload)
  } catch {
    /* ignore */
  }
}

/** 上报关键路径信息（info 级） */
export function reportInfo(tag: string, ...args: unknown[]): void {
  const payload = args.map(serialize)
  try {
    console.info(`[${tag}]`, ...payload)
  } catch {
    /* ignore */
  }
  try {
    rtlog?.info(tag, ...payload)
  } catch {
    /* ignore */
  }
}

/** 全局 Promise rejection 兜底钩子（app.tsx useLaunch 时安装） */
export function installRejectionHook(): void {
  if (typeof window !== 'undefined') {
    window.addEventListener('unhandledrejection', (e) => {
      reportError('unhandledrejection', e.reason)
    })
  }
}

/** 诊断弹窗：错误直接上屏（原生 modal 不依赖页面渲染，白屏时仍可见） */
export function surfaceErrorOnScreen(tag: string, ...args: unknown[]): void {
  const msg = args.map((v) => (typeof v === 'string' ? v : JSON.stringify(v)?.slice(0, 300))).join(' ')
  try {
    Taro.showModal({
      title: `⚠️ ${tag}`,
      content: msg.slice(0, 500) || '未知错误',
      showCancel: false
    })
  } catch {
    /* ignore */
  }
}

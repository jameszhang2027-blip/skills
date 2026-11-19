import { PropsWithChildren } from 'react'
import { useLaunch, useError } from '@tarojs/taro'
import { reportError, reportInfo, installRejectionHook } from './services/error-report'
import { APP_VERSION } from './version'
import './app.less'

// 诊断开关：开发期真机白屏排查用——任何运行时错误直接弹窗显示。
// 体验版稳定后可改 false（错误仍进实时日志远程可查）。
const DIAGNOSE = true

function App({ children }: PropsWithChildren<any>) {
  useLaunch(() => {
    reportInfo('app', `launch v${APP_VERSION} start`)
    installRejectionHook()
    // 云同步 / 全局初始化在这里接线（见 references/cloud-and-sync.md）
  })

  // 全局 JS 错误兜底：未捕获异常 → 实时日志（运维中心远程可查）+ 诊断弹窗上屏
  useError((...args: unknown[]) => {
    reportError('app.onError', ...args)
    if (DIAGNOSE) import('./services/error-report').then((m) => m.surfaceErrorOnScreen('app.onError', ...args))
  })

  return <>{children}</>
}

export default App

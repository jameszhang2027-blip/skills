// ============ Zustand persist 的 Taro 存储适配器 ============
// 小程序没有 localStorage，统一走 Taro 同步存储（weapp/h5 通用）
import Taro from '@tarojs/taro'
import type { StateStorage } from 'zustand/middleware'

/** 存储失败提示只弹一次（防刷屏），进程级标记 */
let warnedOnce = false

export const taroStorage: StateStorage = {
  getItem: (name: string): string | null => {
    try {
      const v = Taro.getStorageSync(name)
      return v === '' || v == null ? null : (v as string)
    } catch {
      return null
    }
  },
  setItem: (name: string, value: string): void => {
    try {
      Taro.setStorageSync(name, value)
    } catch (e) {
      // 存储满等异常不阻塞主流程，但不能静默丢数据：
      // 控制台告警 + 每会话一次轻提示
      console.warn('[storage] setItem failed:', name, e)
      if (!warnedOnce) {
        warnedOnce = true
        try {
          Taro.showToast({ title: '存储空间不足，数据可能未保存', icon: 'none' })
        } catch {
          /* ignore */
        }
      }
    }
  },
  removeItem: (name: string): void => {
    try {
      Taro.removeStorageSync(name)
    } catch {
      /* ignore */
    }
  }
}

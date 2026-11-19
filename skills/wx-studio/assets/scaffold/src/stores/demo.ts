import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { taroStorage } from './storage'

/**
 * 首页示例 store —— 演示 zustand + taroStorage 持久化的标准写法。
 * 红线：选择器禁止返回新引用（如 Object.keys(s.words) → React #185 崩溃）；
 *       persist 数据结构变更时 version+1 并写 migrate。
 */
interface DemoState {
  count: number
  bump: () => void
  reset: () => void
}

export const useDemoStore = create<DemoState>()(
  persist(
    (set) => ({
      count: 0,
      bump: () => set((s) => ({ count: s.count + 1 })),
      reset: () => set({ count: 0 })
    }),
    {
      name: 'sw-demo',
      storage: createJSONStorage(() => taroStorage),
      version: 1
    }
  )
)

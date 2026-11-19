# 微信真机红线（每一条都是真机实测踩出来的坑）

写页面/组件前过一遍本清单。违反任何一条 = H5 预览正常但真机出问题。

## 交互反馈

1. **WXSS 不支持 `:active` 伪类**——所有 `:active` 缩放/变色反馈在真机全部无效（H5 预览却正常，极具迷惑性）。
   - 正确做法：Taro 组件 `hoverClass` 属性驱动。全局工具类 `.hp`（缩放 0.97）/`.hp-dim`（变淡）定义在 app.less，可点元素一律写 `hoverClass='hp' hoverStayTime={120}`。
2. **Taro `Text` 组件不支持 `hoverClass`**（类型直接报错）——可交互元素一律用 `View`，`Text` 只做纯文本。
3. `box-shadow` 不参与 CSS 动画（weapp 性能红线）——阴影只做静态样式，过渡动画只动 `transform`/`opacity`。
4. 不做全屏插画 / lottie / confetti（包体积 + 低端机性能）。

## React 状态

5. **zustand 选择器禁止返回新引用**——`useStore((s) => Object.keys(s.words))` 每次渲染都建新数组 → React #185 崩溃（元素类型无效）。需要派生数据用 `useMemo`（且 `useMemo` 内禁止 setState）。
6. React 批处理：同步连点两个按钮只有最后一个生效——浏览器验收/自动化测试时每步 `eval` 之间要 `sleep`。
7. fiber 调试：从**组件内部元素**（有稳定类名的）向上找 fiber 拿 state，比从页面根找可靠。

## 存储

8. 小程序没有 localStorage——zustand persist 必须接 `taroStorage` 适配器（见脚手架 `stores/storage.ts`，含存储满时「提示一次不刷屏」处理）。
9. persist 数据结构变更必须 `version +1` 并写 `migrate`，否则老用户旧数据直接进新结构 = 字段丢失。
10. Taro H5 的 localStorage 存的是 `{"data":"<stringified state>"}` 包裹格式——用浏览器 devtools 手动 seed 测试数据时必须同样包裹，直接写 JSON 不生效。

## 多端

11. **SDK 双端分治**：h5 用 fetch 传输的包入口，weapp 用 `wx.request` 的子路径入口——在 `TARO_ENV` 静态分支里惰性初始化；miniprogram SDK 工厂顶层调用在浏览器会因无全局 `wx` 崩页面。
12. 跨 tab 跳转（`switchTab` 页面）不能用 `navigateTo`——tabBar 页面只能 `Taro.switchTab`；需要带参时用全局 uiflag store 传。
13. 插件声明与后台添加必须一致：`app.config.ts` 里 `plugins` 声明了未在后台添加的插件 = **启动白屏**。移除插件时也要两处同步核对。
14. **同目录模块用 `./` 不用 `../`**：在 `src/stores/` 里新建 store（如 `water.ts`）引用同目录的 `storage.ts` 时，必须写 `./storage`——写成 `../storage` 会让 Rollup 报 `Could not resolve "../storage"`，build:h5/weapp 直接失败，且报错信息淹没在 taro-components 的大量文件列表里，极难定位。（2026-11-17 两个 demo 实测踩坑）

## 出题/判定类功能通用

14. **确定性映射的装饰就是答案泄漏**——判定类游戏里「同 key 同色」「同字符串提示」「固定位置」都是可被绕过的信息通道。防捷径要审「信息通道」（颜色/字符串/位置），不是审某个样式。
15. 出题函数必须返回 `kind` 字段，渲染按 kind 分支——题干写死某字段会出现「答案=题干自己」的 bug。
16. 跨轮去重（防背题）：store 记录最近 N 条题干，抽题时「先抽没做过的，层耗尽才回退」。

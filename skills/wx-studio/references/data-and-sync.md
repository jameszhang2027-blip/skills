# 数据层与云同步架构

小项目（无用户账号体系）到带云同步的中型项目的标准数据架构。

## 分层约定

```
src/
├── content/          # 静态内容 JSON（打包内置，只读）
├── core/             # 纯函数业务逻辑（可 vitest 单测，不碰 Taro API）
├── stores/           # zustand 状态 + persist 持久化
├── services/         # 副作用封装（TTS/网络/云同步/错误上报）
└── pages/ components/ # UI
```

**core/ 纯函数纪律**是本项目最重要的架构决策：出题、判定、调度、抽题 seed 全部写成 `(input) => output` 纯函数，vitest 可测；页面层只做接线。回归 bug 几乎都被单测拦截。

## 状态管理（zustand）

- persist 统一接 `taroStorage`（见脚手架 `stores/storage.ts`）。
- 每个业务域一个 store（learning / mistakes / settings / plan...），key 命名 `sw-<域>`。
- 选择器只取具体字段；派生数据用 useMemo；禁止选择器返回新引用（React #185）。
- 数据结构演进：`version +1` + `migrate` 函数。

## 数据同步三级方案（按需选型，价格现实见 free-services.md）

**L1 纯本机**（默认起步，¥0/月永久免费）：persist 即可。适合工具类、单机小游戏。可加「导出进度文本」功能弥补无云同步。

**L2 微信云开发**（官方托管，免备案免域名；开发期免费，上线后 19.9/月起）：
- 设计模式：**用户进度 = 不透明 JSON blob + version 存储**，服务端不解析内容。
- 冲突策略：客户端拉取 → 合并（纯函数 merge，可单测）→ 重传，「新者胜」按字段粒度。
- 流程：wx.login 静默登录（云函数 code2Session 换 openid，免费）→ 启动 pull → 本地变更 2s 防抖 push → onAppHide flush。
- **失败静默降级本地模式**：同步失败不阻塞、不报错弹窗，下次再试——学习主流程永远可用。
- session store 三态：local / cloud / synced，UI 可展示但不必让用户操心。
- 哪些数据上云要按段拆分（每类进度独立字段），单 blob 过大有合并冲突风险。

**L3 自有服务器**：仅当需要复杂服务端逻辑时；接口契约先行（free-services.md §3 的五要素模板），服务端只存不解析。注意 request 域名必须 https + ICP 备案。

## 静态内容管线（内容型小程序）

- 内容 JSON 由脚本生成（`scripts/gen-*.mjs`），源数据紧凑格式（一行一记录 + 校验器），构建时校验。
- 内容 JSON 一律紧凑输出（无缩进），配合 terser `ascii_only:false` 控制主包体积。
- 大内容独立分包（subPackages），主包只留 tab 页 + 高频页。

## 确定性抽题（测验/游戏通用）

- 需要同一天出同一套题（防刷新换题）时用 seed：`seed = 日期字符串哈希 ^ 维度求和质数`。
- 需要每局不同（防背题）时 seed 用时间戳，配合「最近 N 条题干」去重。
- 洗牌用带 seed 的 shuffle（Fisher-Yates + mulberry32），不用 Math.random，保证可复现可测试。

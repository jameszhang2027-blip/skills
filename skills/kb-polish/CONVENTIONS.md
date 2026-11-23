# kb-polish 约定文档

本文档描述 kb-polish skill 的内部约定：路径、env var、frontmatter schema、命名规则。

## 目录布局

```
skills/kb-polish/
├── SKILL.md                              # skill 主文档（AI 调用入口）
├── CONVENTIONS.md                        # 本文件
├── scripts/
│   ├── polish.mjs                        # 主调度器（Step 4-7）
│   ├── cli.mjs                           # CLI 入口（早期版，建议用 polish.mjs）
│   ├── migrate-credentials.mjs           # 凭证迁移
│   └── lib/
│       ├── frontmatter.mjs               # YAML frontmatter 解析/写入
│       ├── punctuation.mjs               # 中英混排半角→全角修复
│       ├── image-gen.mjs                 # MiniMax image_generation API
│       ├── format/
│       │   ├── base.mjs                  # 抽象排版引擎（marked v18 walkTokens）
│       │   └── inline-styles.mjs         # 样式 dict → inline style 字符串
│       └── publishers/
│           ├── base.mjs                  # Publisher 抽象基类
│           ├── wechat.mjs                # 微信公众号 OpenAPI（完整）
│           └── xiaohongshu.mjs           # 小红书（manual 占位，待实现）
├── themes/                               # 内置主题（85 个，Node ESM）
│   ├── github.mjs                        # 默认，dev-friendly
│   ├── ink.mjs / ink-brush.mjs           # 中式水墨
│   ├── newspaper.mjs / magazine.mjs      # 报刊风
│   └── ... 共 85 个                     # 来源：xiaohu-wechat-format/themes/
└── templates/                            # (未使用, frontmatter 模板目前写在文档里)
```

**依赖**：从 kbase 根 `package.json` 统一引用（gray-matter / marked），不重复声明。

**主题总数**：85 个（同步自 xiaohu-wechat-format/themes/，包含 github/ink/newspaper/magazine/bytedance/sspai/cyber-neon 等）。可通过 `node -e "import('./skills/kb-polish/scripts/lib/format/base.mjs').then(m=>m.listThemes().then(console.log))"` 列出全部。

## 凭证约定（多 profile 模式）

每个 profile 是一份**完整发布配置**（含所有平台凭证 + proxy + image_api），存放在项目级：

```
kbase/.config/<profile-name>.config.json    # 真实凭证（git ignored）
kbase/.config/default.config.json.template  # 占位模板（git tracked，唯一进 git 的凭证文件）
```

**所有 `*.config.json`（template 除外）都不进 git**——仓库根 `.gitignore` 已忽略整个 `.config/`。

Schema（每个 profile 文件）：

```json
{
  "wechat": {
    "app_id": "wx...",
    "app_secret": "<your-app-secret>",
    "author": "<your-pen-name>"
  },
  "juejin": {
    "cookie": "<your-juejin-cookie>"
  },
  "image_api": {
    "provider": "minimax",
    "api_key": "sk-cp-...",
    "base_url": "https://api.minimaxi.com",
    "model": "image-01"
  },
  "proxy": {
    "enabled": false,
    "type": "socks5",
    "url": "socks5://127.0.0.1:1080",
    "tunnel": {
      "command": "ssh",
      "args": ["-D", "1080", "-N", "-f", "kb-tunnel"],
      "checkCommand": "lsof -nP -iTCP:1080 -sTCP:LISTEN -t",
      "checkPattern": "\\d+"
    }
  }
}
```

**加载优先级**（`lib/credentials.mjs#loadCredentials`）：
1. `<cwd>/.config/${profile}.config.json` （主路径）
2. `~/.config/kb-polish/${profile}.config.json` （个人级 fallback）
3. `~/.config/kb-polish/credentials.json` 顶层字段（兼容老的单 profile 格式，迁移期保留）

**用法**：
```bash
# 默认 profile
node skills/kb-polish/scripts/polish.mjs --input xxx --platforms wechat,juejin

# 指定 profile
node skills/kb-polish/scripts/polish.mjs --input xxx --platforms wechat,juejin --profile james

# 一次发布到多平台
node skills/kb-polish/scripts/polish.mjs --input xxx --platforms wechat,juejin --profile james
# ↑ 用 james 的 wechat 凭证推微信，用 james 的 juejin cookie...（注：juejin 当前是导出 md 模式，cookie 字段可留空）
```

**生成 default profile**（一次性迁移）：
```bash
npm run migrate:credentials
```

**手动添加 profile**：
```bash
cp .config/default.config.json.template .config/james.config.json
# 编辑填入真实凭证
```

迁移脚本读取的源位置（已迁移完成后**不删除**，仅在 .config/mp.config.json 时删除）：
- `kbase/.config/mp.config.json` 或 `~/.config/mp.config.json` → wechat 凭证 + proxy
- `xiaohu-wechat-format/cover/config.json` 或环境变量 `MINIMAX_API_KEY` → image_api 字段
- 也可以手动 `node skills/kb-polish/scripts/migrate-credentials.mjs --image-api-key sk-cp-...`

## frontmatter Schema

output 文件 frontmatter 在原有字段基础上新增 2 个可选字段：

```yaml
# 已有（kbase 通用）
title: ""
tags: []
topic: ""
type: output                  # 固定
status: polished             # 默认
created: YYYY-MM-DD
status_updated: ISO timestamp
sources: []
published_platforms: []      # 真发布后填入；草稿箱推送不填这个字段
author: ""
content_type: article
language: zh
word_count: 0
reading_time: 0
summary: ""
highlights: []
related_topics: []
images: []
cover_image: ""
platform: universal
ai_generated: true

# 新增（kb-polish）
target_platforms: [wechat]    # 默认 [wechat]，可指定 [wechat, xiaohongshu]
published_drafts:             # 草稿箱推送记录
  - platform: wechat
    media_id: "jTUfbDY4wEj..."
    pushed_at: 2026-07-02T...
    article_dir: "output/006-..."
```

## 占位符约定

封面：frontmatter.cover_image 是字符串，文件名（含扩展名）。

正文：`<!-- IMAGE: <prompt> -->` 嵌入 markdown。

```
<!-- IMAGE: <完整 prompt，可以多段 | 分隔> -->
```

替换规则（polish.mjs）：
1. 解析所有 `<!-- IMAGE: ... -->`
2. 调 MiniMax API（aspect_ratio: 16:9）
3. 下载到 `articleDir/figN.jpg`（N 从 1 开始）
4. 替换占位符为 `![alt](<相对路径>)`
5. 失败：保留占位符（不影响后续步骤）

## 主题约定

主题是 Node ESM 模块，路径在 `themes/<name>.mjs`，导出格式：

```javascript
export default {
  name: "GitHub",
  description: "Dev-friendly 蓝调...",
  colors: { primary, accent, background, ... },
  styles: {
    wrapper: { padding, background_color, font_family, ... },
    h1: { font_size, font_weight, ... },
    h2: { ... },
    // 块级：paragraph, blockquote, code, pre, hr, table, list
    // 行内：strong, em, codespan, link, image
    // 块级容器：img_wrapper, callout, code_block
  },
  dark_mode: {
    wrapper: { bgcolor },
    h1: { bgcolor, color },
    // ...
  },
};
```

样式字段名用**蛇形**（`font_size`），自动转换为 CSS 短横线（`font-size`）。

dark_mode.bgcolor 自动生成 `data-darkmode-bgcolor="..."`，dark_mode.color 自动生成 `data-darkmode-color="..."`（公众号编辑器适配深色模式）。

## Publisher 接口约定

每个 publisher 必须继承 `BasePublisher` 并实现 4 个方法：

```javascript
import { BasePublisher } from "./base.mjs";

export default class WechatPublisher extends BasePublisher {
  constructor(config) { super(config); this.name = "wechat"; }
  
  // 拿平台 access_token
  async getAccessToken() { /* ... */ }
  
  // 上传封面，返回 media_id
  async uploadThumbnail(localPath) { /* ... */ }
  
  // 上传正文图片，返回平台 URL
  async uploadContentImage(localPath) { /* ... */ }
  
  // 创建草稿/帖子，返回 media_id / draft_id
  async createDraft({ title, content, thumbMediaId, author, sourceUrl }) { /* ... */ }
  
  // polish.mjs 调的总入口（通常不需要重写，会调上面 4 个）
  async publish(opts) { /* 通常用 BasePublisher 默认实现 */ }
}
```

注册表（`publishers/index.mjs`，可选）：

```javascript
import wechat from "./wechat.mjs";
import xiaohongshu from "./xiaohongshu.mjs";

export const publishers = { wechat, xiaohongshu };
export function getPublisher(name) { /* ... */ }
```

## 状态约定

| status | 含义 | 触发 |
|---|---|---|
| `raw` | 新收集，未处理 | extract 创建 |
| `extracting` | extract 进行中 | extract 启动 |
| `extracted` | 已提取，可 polish | extract 完成 |
| `polishing` | polish 进行中 | polish Step 0 |
| `polished` | 已 polish，可发布 | polish Step 8 完成 |
| `published` | 真发布（人工确认） | 用户后台确认群发后手动改 |

注：kb-polish **不会自动改 status 到 published**——推草稿箱后用户后台确认后再改。

## 错误约定

- profile 不存在 → 报清晰错误，提示用户复制 `default.config.json.template` 为 `<name>.config.json`
- 凭证缺失 → 报清晰错误，提示用户编辑 `<profile>.config.json`
- API 401/403/404 → 错误信息含 errcode + errmsg，必要时给 hint
- 网络错误 → 重试 2 次，最终失败抛错
- 单图失败 → 不阻断后续图

### 退出码

| 退出码 | 含义 | 调用方应如何处理 |
|---|---|---|
| 0 | 全部成功 | — |
| 1 | 通用失败 | 修复后重跑 |
| 2 | IP 白名单未配置（40164） | 让用户去公众号后台加白名单，重跑 |
| 3 | profile 不存在 | 让用户创建 `.config/<name>.config.json` 或切换到存在的 profile |
| 4 | 凭证缺失/无效 | 让用户编辑 profile 凭证 |

> 退出码 2 的错误信息（`stderr` 末尾）会附带结构化 JSON 摘要，含 `current_ip` / `fix_url` / `expected_time_sec`，
> 供 Claude / 自动化工具 / IDE 插件直接 parse 展示给用户，不用自己再调 IP 检测。
> 详细错误信息消费方式见 `SKILL.md` "错误处理" 章节。

### 错误消费的多工具友好设计

kb-polish 的错误信息**不只为 Claude 设计**，三类消费者都能直接 parse：

1. **Claude** — `parse stderr 末尾的 JSON` → `error_type === "ip_whitelist"` → `AskUserQuestion` 引导
2. **自动化脚本 / CI** — `process.exitCode` + `JSON.parse(stderr)`
3. **手动跑** — 用 `scripts/retry-cli.mjs` 包装（在 TTY 环境自动 readline + 重试）
4. **IDE 插件** — `process.exitCode` 决定是否弹"已配好？重试"按钮

## 与 kbase 状态机集成

- 用 `output/.polish-in-progress` 标记（validate.mjs 应跳过此文件）
- source 文件 status 改 `polishing`（Step 0），完成后回 `extracted`
- output 文件 status 改 `polishing`（Step 0 写 markdown），完成后 `polished`

## 已知限制

1. **小红书无开放 API**——只能生成排版成品，用户手动复制
2. **头条 API 未对接**——占位实现，待用户开头条开放平台账号
3. **图片 CDN** —— 当前图片都是本地路径，polish.mjs 推草稿箱时会上传到微信 CDN
4. **多主题对比**——不支持同时生成多主题（之前 xiaohu-wechat-format 的 gallery 模式），可手动跑多次

# AI 自动分类入库工作流（auto-classify.md）

> 目标：日常只需要**把文件丢进一个「收件箱」目录**，本地 AI 自动判断类别、归档到分类目录，AnythingLLM 再按目录导入自动嵌入对应工作区 —— 实现「丢文件 → 分类 → 入库」全自动。

## 工作流总览

```
  你丢文件（桌面 / 微信 / 邮件随便丢）
              │
              ▼
        ~/kb/inbox（收件箱）
              │
              ▼  ① scripts/classify.sh（本地 AI 判断类别）
              ▼
   ~/kb/PRD/   ~/kb/架构/   ~/kb/规范/   ~/kb/纪要/   ~/kb/其他/
              │              │              │              │
              ▼              ▼              ▼              ▼
   AnythingLLM 按目录导入 → 自动嵌入到对应工作区 → 可直接跨文档提问
```

## 一次性设置（约 10 分钟）

### 1. 建分类目录（与工作区同名，便于对应）

```bash
export KB_ROOT=$HOME/kb
mkdir -p $KB_ROOT/inbox $KB_ROOT/PRD $KB_ROOT/架构 $KB_ROOT/规范 $KB_ROOT/纪要 $KB_ROOT/其他
```

### 2. 配置 classify.sh 的类别

编辑 `scripts/classify.sh` 顶部 `CATEGORIES` 变量（默认：`PRD 架构 规范 纪要 其他`），改成你实际用的分类名。**建议与 AnythingLLM 工作区同名**，后面导入时一一对应。

### 3. AnythingLLM 建工作区并按目录导入

- 在 AnythingLLM 网页建对应的工作区（PRD / 架构 / 规范 / 纪要…）
- 每个工作区 → 文档管理 → 选择本地目录导入（指向 `~/kb/PRD` 等对应目录）
- 首次导入会自动嵌入；后续新增文件，在 AnythingLLM 里对该目录重新同步即可

## 使用

### 方式 A：手动批量（最简单）

```bash
# 把文件丢进 ~/kb/inbox，然后跑一次：
bash classify.sh
# 它会处理收件箱所有文件并打印分类结果
```

### 方式 B：常驻监听（推荐，全自动）

```bash
# macOS（需 fswatch）
brew install fswatch
fswatch -0 $HOME/kb/inbox | xargs -0 -n1 bash classify.sh

# Linux（需 inotify-tools）
sudo apt install inotify-tools
inotifywait -m -q $HOME/kb/inbox -e close_write --format '%w%f' \
  | while read f; do bash classify.sh "$f"; done
```

之后只需把文件丢进收件箱，分类和归档自动完成。

## 分类脚本原理（classify.sh）

1. 读文件名 + 文本内容前 800 字（Markdown/TXT/JSON 等文本文件；二进制格式仅用文件名）
2. 调用本地 Ollama 模型（默认 `qwen2.5:3b`）：「判断这份文档属于哪类，只输出类别名」
3. 输出规范化匹配到 `CATEGORIES` 列表；模型调用失败或输出不合法时，**回退到内置关键词规则**（prd/需求 → PRD，架构/arch → 架构 等）
4. 移动到 `~/kb/<类别>/`

## 边界与注意

- **首次建目录和工作区是一次性人工**，之后才是全自动 —— 这是诚实的预期管理
- **二进制文档（PDF/Word）只按文件名分类**；若文件名无意义，可先转成文本再丢
- 分类准确率依赖模型质量与类别边界清晰度；类别越多越难分，建议 **5~8 个以内**
- 若与 AnythingLLM 目录导入配合，注意：**目录导入后的新增文件需要在网页里触发重新同步/嵌入**（不是自动实时）
- 隐私：分类判断走本地模型，文件不出本机

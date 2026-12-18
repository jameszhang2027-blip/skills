---
name: design-file-to-png
display_name: "设计文件批量转图（设计稿→PNG·AI 分类归档）"
display_name_en: "Design File to PNG (Batch Convert & AI Classify)"
description: |
  批量把设计文件转成 PNG 并按内容做 AI 分类归档，一条「转换 → 压缩到 ~200KB → 视觉分类 → 落到子文件夹」流水线。
  支持格式：PSD、PDF、AI、CDR（CAD 预留占位，本轮不支持）。
  触发词：批量转图、设计文件转png、多格式转png、psd转png、cdr转png、pdf转图片、ai转png、设计文件批量转换。
  适用场景：团队成员有一堆设计源文件需要归档/预览，想一句话批量跑转换 + 压缩 + 分类。
description_zh: "批量把设计文件转成 PNG 并按内容 AI 分类归档：转换 → 压缩到 ~200KB → 视觉分类 → 自动落盘。支持 PSD / PDF / AI / CDR，源文件全程只读。试试这样问我：「把这个文件夹的设计稿批量转成 PNG」「帮我按内容自动归类这堆设计文件」「把客户的 CDR 转成图片预览」「把 PDF 每一页都导出成图片」"
description_en: "Batch-convert design files (PSD / PDF / AI / CDR) to PNG, compress to ~200KB, and auto-classify by AI vision. Sources stay read-only. Try asking: 'Batch convert these design files to PNG', 'Auto-organize my design drafts by content', 'Preview this customer's CDR file as images'"
version: "1.0.0"
agent_created: true
---

# design-file-to-png — 设计文件批量转 PNG

把一目录里散落的设计文件（PSD / CDR / PDF / AI）批量转成可预览的 PNG，压缩到尽量 ~200KB，再用 AI 视觉按内容归类到子文件夹。**源文件全程只读，绝不改动**，产物一律写入独立输出目录。

## 铁律（先读）

1. **源文件只读**：任何情况下不修改、不移动、不重命名源文件。脚本只读源目录、只写输出目录。
2. **输出独立**：输出目录绝不能与源目录相同，也不能是源目录的子目录（否则扫描时会重复误读）。
3. **单文件失败不中断**：某张失败只记录进失败列表，继续跑其余；最后一起汇报。
4. **压缩是「尽力而为」**：目标是 ~200KB，但无损压不到就取最小体积——不强行达标、不缩尺寸、不转格式。
5. **保真度**：PSD/PDF/AI 尽量保持一致；**CDR 为专有格式，经 Inkscape + libcdr 转换，保真度会打折**（渐变、特效、字体、复杂曲线可能走样或丢失），需在汇报时如实告知用户。

## 转换矩阵（按此实现，别改）

| 格式 | 转换器 | 依赖 | 备注 |
|---|---|---|---|
| PSD | psd-tools（`PSDImage.open` + `composite()` 合成导出） | Python 库，跨平台 | 合成所有可见图层为一张 |
| PDF | PyMuPDF（`fitz`/`pymupdf`，`page.get_pixmap`） | Python 库，跨平台 | 逐页渲染，多页输出 `_p1/_p2…`；**单页超 ~40MP 自动降 zoom**，灯箱等超大页面不爆内存 |
| AI | 先判断是否 PDF 兼容（文件头 `%PDF` 或新版 .ai），是则走 PyMuPDF；老版 .ai 走 Inkscape 兜底 | Python 库 + Inkscape（可选） | 新版 .ai 本质是 PDF |
| CDR | Inkscape 命令行（libcdr 导入后导出 PNG） | Inkscape（跨平台免费） | 唯一低成本可行路径，保真度打折。**支持 X4~X7 的 zip 外壳格式**（自动解包抽内层 RIFF）；**CorelDRAW 2020+ 的 ZCF 新格式不支持**（明确报错，建议导 PDF 或另存旧版） |
| CAD | — | — | 本轮不做，仅 `formatters/cad.py` 留占位 stmt（`待支持`） |

压缩：优先 **pngquant**（量化色板，视觉几乎无损、体积大幅下降），不支持时回退 Pillow 的 `optimize`；实现「尽力而为 200KB」策略——量化到 256 色 → 不达标逐级降色（192/128/64/32/16/8）→ 仍不达标取最小体积。

## Inkscape 导出增强（v2）

1. **尺寸上限**：导出前用 `--query-width/height` 查页面尺寸，最大边长超 4096px 自动按比例限宽，防止超大 CDR/AI 爆内存。
2. **空白自动重导**：先按页面区域导出；若整图纯色（CorelDRAW 设计常摆在页面区域外，页面本身是空的），自动改用 `--export-area-drawing` 按内容区域重导（白底）。
3. **超时**：Inkscape 单次调用超时从 300s 放宽到 600s。

## 分类类别（可在 convert.py 的 `CATEGORIES` 里扩展）

人像 · 产品 · 图标/Logo · 海报 · 界面/截图 · 文字排版 · 插画 · 其他（识别失败或无法归类一律落「其他」）

> 注意：类目名里的 `/`（图标/Logo、界面/截图）在落盘时会转成安全名「图标Logo」「界面截图」。

## 目录结构

```
skills/design-file-to-png/
├── SKILL.md
└── scripts/
    ├── convert.py        # 主入口：扫目录 → 按扩展名分派 → 压缩 → 生成清单/报告
    ├── requirements.txt  # pip 依赖（pngquant / inkscape 为系统工具，见下方「环境准备」）
    └── formatters/
        ├── __init__.py   # 扩展名注册表 + 分派 + Inkscape 公共助手
        ├── psd.py
        ├── pdf.py
        ├── ai.py
        ├── cdr.py
        └── cad.py        # 占位（待支持）
```

## 工作流

> **全程自动，用户不需要懂命令**：下面的每一步都由助手自己执行。用户只需说一句话（例如「帮我把 `某目录` 的设计文件转成预览」），助手跑完转换、分类后**自动打开预览页**给用户看。**不要贴命令让用户手动执行，也不要只丢一个路径让用户自己去开。**

1. **确认目录**：拿到源目录与输出目录。用户只给一个时，输出目录缺失就询问；未指定则默认 `<源目录同级>/<源目录名>_png_out`。确认输出目录不在源目录内。
2. **扫描清单**：递归扫描源目录所有目标扩展名（`.psd .pdf .ai .cdr`），先向用户报一遍「共 N 个文件」的清单，再开工。
3. **逐个转换**：按扩展名分派到对应 formatter；单文件失败记录到失败列表、继续跑。
4. **压缩**：每张 PNG 压到 ~200KB（策略见上）。
5. **AI 分类**：对每张 PNG 做视觉识别，归类到子文件夹；识别失败落「其他」。
6. **落盘**：输出目录镜像源目录结构；分类结果以「分类/<类别>/」子文件夹形式落在输出目录内。
7. **汇报**：全部完成后，把处理清单（源文件 → 输出路径 → 分类 → 转换前/后体积 → 失败原因）用表格汇报，并附 `report.md` 与 `manifest.json` 路径。
8. **生成并自动打开预览页**：全部完成后，助手**自动**跑 `preview` 生成本地 HTML 相册页（分类分栏、缩略图、点击放大看元信息、可搜索），并**立即用 present_files 自动打开**给用户浏览——不要只贴路径让用户自己开。
9. **用户说「帮我打开 / 打开预览 / 看看结果」时**：直接定位输出目录里的 `preview.html`（若不存在就先跑 `preview` 重建）并用 present_files 打开，不要回退成让用户执行命令。

## 怎么执行（CLI）—— 供助手内部执行，不是让用户敲的

助手按顺序执行下面命令；上面的「工作流」是给助手的编排步骤，用户全程不用碰命令。

```bash
# 0) 环境自检（列出各格式依赖/工具是否可用）
python3 scripts/convert.py check

# 1) 批量转换（默认压缩目标 200KB）
python3 scripts/convert.py convert --source /path/to/designs --output /path/to/output

#    可选参数：
#      --target-kb 200   压缩目标（KB），设 0 关闭压缩
#      --dpi 150        PDF/AI 渲染精度（默认 150，越高越清晰但体积越大）
#      --ext .psd,.pdf  仅处理指定扩展名（默认全部支持格式）

# 2) AI 分类（先看每张 PNG 判定类别，写成 mapping.json，再归档）
python3 scripts/convert.py classify --output /path/to/output --mapping mapping.json

# 3) 生成本地 HTML 相册预览页（分类浏览 + 搜索 + 点击放大，双击即开、无需服务器）
python3 scripts/convert.py preview --output /path/to/output
```

### 分类步骤（AI 视觉）具体做法

`convert` 阶段生成的每张 PNG 路径都记在 `output/manifest.json` 的 `outputs[].path` 里。分类时：

1. 用助手的多模态视觉逐张查看每张 PNG，判定属于哪个类别。
2. 生成 `mapping.json`，键 = manifest 里的输出相对路径，值 = 类别名（可用中文标签或英文 key）：

```json
{
  "banner/main.png": "海报",
  "avatar/amy.png": "人像",
  "logo/logo.png": "icon",
  "docs/p1.png": "文字排版"
}
```

3. 运行 `classify`：脚本把每张 PNG 复制到 `output/分类/<类别>/<原镜像相对路径>.png`，并回写 `manifest.json` 的 `category`、生成 `分类报告`。未出现在 mapping 里的一律落「其他」。

## 环境准备（Windows / macOS）

Python 3（≥3.9，跨平台）。pip 装核心库；pngquant、inkscape 为系统工具。

```bash
# 核心依赖（两个平台一致）
pip install -r scripts/requirements.txt
# 等价于：pip install psd-tools pillow pymupdf
```

**macOS**：

```bash
brew install pngquant        # 可选：压缩更给力，装不上自动降级 Pillow
brew install --cask inkscape # 仅处理 CDR 必需（.ai 老版兜底也用）
# 校验：
python3 -c "import psd_tools, PIL, pymupdf; print('python deps ok')"
which pngquant inkscape
```

**Windows**（PowerShell / cmd）：

```powershell
# pngquant（可选）：winget install pngquant 或 choco install pngquant 或 scoop install pngquant
# Inkscape（CDR 必需）：winget install Inkscape.Inkscape 或 https://inkscape.org 下载官方安装包
# 校验：
python -c "import psd_tools, PIL, pymupdf; print('python deps ok')"
where pngquant inkscape
```

如果装了 Inkscape 但不在 PATH（Windows 常见），脚本内已内置常见安装路径兜底（`C:\Program Files\Inkscape\bin\inkscape.exe` 等）。

## 已知边界 / 坑

- **CDR 版本代差**：X4~X7（RIFF 及其 zip 外壳）可转；**CorelDRAW 2020+ 的 ZCF 格式 libcdr 无法矢量还原**，此时自动兜底提取文件内嵌的页面预览图（多页逐页提取 `_preview_pN.png`，低清、仅供预览/归档参考，非完整还原），要完整还原仍需导出 PDF 或另存旧版。CDR 经 libcdr 转换保真度仍会打折（渐变、特效、复杂曲线可能走样）。
- **CDR/AI 内容在页面外**：CorelDRAW 用户常把设计摆在页面区域外，按页面导出会得到空白图；脚本已自动检测空白并改按内容区域重导。
- **PSD 特殊图层**：智能对象、调整层、某些混合模式可能无法 100% 还原，合成以 psd-tools 支持范围为准。
- **PDF 多页**：默认逐页各出一张 PNG（`_p1/_p2…`），单页则不带后缀。单页像素超 ~40MP 自动降 zoom。
- **200KB 是软目标**：内容复杂的图（如大幅海报、照片）压不到 200KB 属正常，报告里会标明每张最终体积与是否达标。
- **manifest 合并式写入**：多次 convert（如按 --ext 分批）不会互相清空，同源文件覆盖更新、历史条目保留、旧分类沿用；`summary` 为累计值。
- **过大 PSD/PDF 可能耗内存**：大批量时建议分批跑。
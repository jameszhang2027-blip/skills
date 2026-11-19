# Packages

本目录用于暂存「尚未提炼成 Skill、但希望集中沉淀」的应用 / 代码，后续有空再逐个转成 `skills/` 下的 Skill。

## 现有内容

| 目录 | 说明 | 状态 |
|---|---|---|
| [tab-dub](tab-dub/) | 视频字幕翻译 / 配音工具（whisper ASR + kokoro TTS + ffmpeg，React + TS + Vite） | 📦 待转 Skill |

## tab-dub 体积说明

- `public/` 下约 83M 的 ffmpeg / ort wasm 是**离线运行所需的 vendor 运行时依赖**，归档时保留（脚本 `download-models.mjs` 只下模型、不下这些 wasm）。
- `models/`（约 621M）、`node_modules/`、`dist/` 为生成物，已 gitignore，可分别用 `pnpm models`、`pnpm install`、`pnpm build` 重新生成。
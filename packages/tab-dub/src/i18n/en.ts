/**
 * English dictionary. Keys are the original Chinese UI strings.
 * A missing key falls back to Chinese at runtime — safe to grow incrementally.
 */
export const EN: Record<string, string> = {
  // ── Sidebar ──────────────────────────────────────────────
  '展开侧栏': 'Expand sidebar',
  '折叠侧栏': 'Collapse sidebar',
  '浏览器里的字幕配音工坊': 'Subtitle & dubbing studio in your browser',
  '浏览器里的字幕翻译配音工坊 — 短视频（≤10 分钟）· 零安装 · 零上传 · 零费用':
    'Subtitle translation & dubbing studio in your browser — short videos (≤10 min) · no install · no upload · no cost',
  '新建项目': 'New project',
  '项目': 'Projects',
  '重命名': 'Rename',
  '删除项目': 'Delete project',
  '还没有项目 — 新建并上传视频后，项目会自动保存在浏览器本地':
    'No projects yet — create one and upload a video; projects are saved locally in your browser',
  '模型与网络设置': 'Model & network settings',
  '项目与模型均在本地 · 视频不会上传': 'Everything stays local · videos are never uploaded',
  '删除项目「{name}」？': 'Delete project "{name}"?',
  '将同时删除它的视频、{n} 条字幕、已合成的配音和全部快照。':
    'This also deletes its video, {n} subtitle lines, generated dubbing and all snapshots.',
  '此操作不可恢复。': 'This cannot be undone.',
  '取消': 'Cancel',
  '删除': 'Delete',
  // duration / time formatting
  '{m}分{s}秒': '{m}m {s}s',
  '{s}秒': '{s}s',
  '今天 {hm}': 'Today {hm}',
  '{n} 段': '{n} lines',

  // ── UploadZone ───────────────────────────────────────────
  '自动检测': 'Auto-detect',
  '中文': 'Chinese',
  '点击选择或拖入视频（mp4 / mov / webm）— 视频不会离开你的电脑':
    'Click to choose or drop a video (mp4 / mov / webm) — it never leaves your computer',
  '语音语言': 'Speech language',
  '自动检测偶尔会认错语言，中文视频建议选「中文」':
    'Auto-detect can misidentify the language; for Chinese videos pick "Chinese"',
  '识别时将强制使用中文': 'Speech recognition will be forced to Chinese',
  '识别时将强制使用英文': 'Speech recognition will be forced to English',
  '无法读取视频时长，请确认文件格式（mp4/mov/webm）':
    'Could not read video duration — check the file format (mp4/mov/webm)',
  '— 时长 {m} 分 {s} 秒': '— duration {m} min {s} s',
  '超过 20 分钟：本工具为短视频设计（≤10 分钟），长视频可能缓慢或因浏览器内存限制失败。建议先在剪映完成粗剪。':
    'Over 20 minutes: this tool targets short videos (≤10 min). Long videos may be slow or fail due to browser memory limits. Consider rough-cutting first.',
  '超过 10 分钟：处理可能较慢，可继续，但建议裁剪后使用。':
    'Over 10 minutes: processing may be slow. You can continue, but trimming first is recommended.',
  '时长合适，可以直接开始。': 'Duration looks good — you can start right away.',
  '重选': 'Pick again',
  '开始处理': 'Start processing',

  // ── App ──────────────────────────────────────────────────
  '读取音频…': 'Decoding audio…',
  '处理中…': 'Processing…',
  '识别完成': 'Transcription complete',
  '识别失败：{msg}\n\n请确认 models/ 下的模型文件存在（pnpm models）':
    'Transcription failed: {msg}\n\nMake sure the model files exist under models/ (pnpm models)',
  '当前项目：': 'Current project: ',
  '字幕': 'Subtitles',
  '样式': 'Style',
  '配音': 'Dubbing',
  '导出': 'Export',
  '正在导出，请不要刷新页面': 'Exporting — please do not refresh the page',
  '导出完成 — 文件已开始下载': 'Export complete — download started',
  '字幕（{n} 段）— 点击时间播放，双击编辑；行内彩色图标悬停可查看说明':
    'Subtitles ({n} lines) — click a time to play, double-click to edit; hover colored icons for details',
  '识别在你的浏览器本地进行（Web Worker），视频不会上传':
    'Transcription runs locally in your browser (Web Worker); the video is never uploaded',

  // ── Language switcher ────────────────────────────────────
  '界面语言': 'Language',

  // ── PreviewPlayer ────────────────────────────────────────
  '正在恢复视频…': 'Restoring video…',
  '视频保存在浏览器本地，打开项目时自动恢复': 'The video is saved in your browser and restored automatically when you open the project',
  '旧项目未保存视频 — 拖入原视频以恢复预览/导出': 'This project has no saved video — drop the original file to restore preview/export',
  '恢复一次后会自动保存，之后刷新页面不再需要重选（请用与字幕对应的那个视频）':
    'It is saved automatically after re-attaching, so future reloads will not ask again (use the same video the subtitles came from)',
  '选择视频文件': 'Choose video file',
  '拖动调整遮挡条位置': 'Drag to adjust the cover bar position',
  '上下拖动调整字幕位置': 'Drag up/down to reposition subtitles',
  '播放/暂停（空格）': 'Play / pause (space)',
  '全屏预览（Esc 退出）': 'Fullscreen preview (Esc to exit)',
  '关闭全屏（快捷键 Esc）': 'Exit fullscreen (Esc)',
  '退出全屏（Esc）': 'Exit fullscreen (Esc)',

  // ── StylePanel ───────────────────────────────────────────
  '字幕样式': 'Subtitle style',
  '预设': 'Presets',
  '简洁白字黑边': 'Clean white/black outline',
  '综艺框框': 'Variety-show box',
  '极简无衬线': 'Minimal sans',
  '文字': 'Text',
  '字号': 'Size',
  '文字色': 'Text color',
  '描边色': 'Outline color',
  '粗细': 'Weight',
  '阴影': 'Shadow',
  '背景色块': 'Background box',
  '字幕背景色块（默认关闭 = 透明背景）': 'Subtitle background box (off by default = transparent)',
  '背景颜色': 'Background color',
  '背景不透明度': 'Background opacity',
  '位置': 'Position',
  '恢复按「位置/边距」定位': 'Restore "position/margin" anchoring',
  '位置已自定义 · 重置': 'Position customized · reset',
  '对齐': 'Align',
  '底部': 'Bottom',
  '中部': 'Middle',
  '顶部': 'Top',
  '边距': 'Margin',
  '当前为自由位置 — 在预览画面里上下拖动字幕即可调整':
    'Free position — drag the subtitle up/down in the preview to adjust',
  '也可以直接在预览画面里上下拖动字幕，自由摆放': 'You can also drag the subtitle up/down in the preview to place it freely',
  '双语': 'Bilingual',
  '显示中英双语': 'Show Chinese + English',
  '行序': 'Order',
  '中文在上 · 英文在下': 'Chinese on top · English below',
  '英文在上 · 中文在下': 'English on top · Chinese below',
  '次行': '2nd line',
  '第二行（次要语言）相对主行的大小': 'Second line (secondary language) size relative to the main line',
  '原字幕遮挡条': 'Original-subtitle cover',
  '开启 — 用色块盖住烧录在画面里的原字幕': 'Enable — cover burned-in original subtitles with a color block',
  '纯浏览器无法抹除已烧录的原字幕像素，用色块遮盖；新字幕渲染在色块之上':
    'A browser cannot erase burned-in subtitle pixels; cover them with a block. New subtitles render on top of it',
  '颜色': 'Color',
  '不透明': 'Opacity',
  '上移 1%': 'Up 1%',
  '下移 1%': 'Down 1%',
  '高度': 'Height',
  '羽化': 'Feather',
  '色块边缘柔化程度 — 0 为硬边，越大边缘越柔和过渡':
    'Edge softness of the cover block — 0 is a hard edge, higher is softer',
  '在预览画面里上下拖动色块对准原字幕，拖下边缘调高度。烧录成片和 ASS 导出都会带上色块（SRT 不带样式）。':
    'Drag the block up/down in the preview to align with the original subtitles; drag its bottom edge to resize. Burn-in export and ASS include the block (SRT carries no styling).',
  '提示：导出 SRT 时样式不生效（格式限制）；需要带样式请导出 ASS 或烧录成片。':
    'Tip: styles do not apply to SRT export (format limitation); use ASS export or burn-in for styled output.',

  // ── DubPanel ─────────────────────────────────────────────
  '试听失败：{msg}': 'Audition failed: {msg}',
  '{n} 段语速已加快/有截断 — 建议在字幕面板缩短这些文案（或切换为智能适配借空隙）':
    '{n} lines were sped up / truncated — consider shortening them in the subtitle panel (or switch to Smart fit to borrow gaps)',
  '配音失败：{msg}': 'Dubbing failed: {msg}',
  '播放当前音色的示例（已就绪）': 'Play a sample of the current voice (ready)',
  '正在后台生成示例…生成完立即可播': 'Generating sample in the background… playable as soon as it is ready',
  '播放中': 'Playing',
  '生成中…': 'Generating…',
  '试听': 'Audition',
  '示例音频（{lang}，跟随音色语言）首次生成约需十几秒（含模型冷加载），之后会缓存在本地、随时秒开。':
    'Sample audio ({lang}, follows the voice language) takes ~10s to generate the first time (incl. cold model load), then is cached locally and plays instantly.',
  '全部配音（自动适配时长）': 'Dub all (auto-fit duration)',
  '把已合成的配音按时间轴混成一条音轨播放': 'Mix the generated dubbing into one track along the timeline and play it',
  '试听完整配音轨': 'Audition full dub track',
  '重新配音 {n} 段？': 'Re-dub {n} lines?',
  '项目里已有 {n} 段配音。继续将用当前音色「{voice}」重新合成并': 'The project already has {n} dubbed lines. Continuing will re-synthesize them with the voice "{voice}" and ',
  '覆盖': 'overwrite',
  '这些配音（字幕不受影响）。误操作可通过「撤销」恢复。': ' them (subtitles are unaffected). Mistakes can be restored via Undo.',
  '重新配音': 'Re-dub',
  '时长策略': 'Duration strategy',
  '智能适配（推荐）': 'Smart fit (recommended)',
  '严格贴合字幕': 'Strict subtitle fit',
  '优先自然语速：先借字幕后的空隙，放不下就加快语速（音色不变，最高 1.9x），绝不与下一块重叠':
    'Natural pace first: borrow the gap after the subtitle, then speed up if needed (same voice, up to 1.9x) — never overlaps the next block',
  '配音严格与字幕同长：先加快语速（音色不变），仍放不下才轻微压缩/截断':
    'Dubbing strictly matches the subtitle length: speed up first (same voice), then slightly compress/truncate only if it still does not fit',

  // ── ExportPanel ──────────────────────────────────────────
  '至少要保留一条音轨（配音或原音）— 成片不能没有声音':
    'Keep at least one audio track (dubbing or original) — the video needs sound',
  '还没有字幕可烧录 — 先识别或手动添加字幕，或取消勾选「字幕」':
    'No subtitles to burn — transcribe or add subtitles first, or uncheck "Subtitles"',
  '解码原声…': 'Decoding original audio…',
  '准备中…': 'Preparing…',
  '原音轨解码失败，将只使用其余音轨': 'Original audio decode failed — using the remaining tracks only',
  '混音配音轨…': 'Mixing dub track…',
  '没有可用的声音：配音轨尚未合成语音，原音轨也无法解码':
    'No usable audio: the dub track has no synthesized speech and the original audio could not be decoded',
  '开始编码视频…': 'Encoding video…',
  '封装音视频…': 'Muxing audio & video…',
  '硬件导出失败（{msg}）— 自动切换 ffmpeg 兜底…': 'Hardware export failed ({msg}) — switching to the ffmpeg fallback…',
  '导出完成': 'Export complete',
  '导出失败：{msg}': 'Export failed: {msg}',
  '正在导出成片…': 'Exporting final video…',
  '导出期间请不要刷新或关闭页面 — 完成后「导出」标签会出现绿点，文件自动下载':
    'Do not refresh or close the page during export — a green dot will appear on the Export tab and the file downloads automatically when done',
  '中文字幕 SRT（当前语言）': 'Chinese subtitles SRT (current language)',
  '英文字幕 SRT（当前语言）': 'English subtitles SRT (current language)',
  '中英双语 SRT': 'Bilingual SRT',
  '英文字幕 SRT': 'English subtitles SRT',
  '中文字幕 SRT': 'Chinese subtitles SRT',
  '带样式 ASS': 'Styled ASS',
  '英文文本 TXT': 'English text TXT',
  '「当前语言」跟随字幕列表的中文/英文 tab；双语 = 英文在上、中文在下。':
    '"Current language" follows the Chinese/English tab in the subtitle list; bilingual = English on top, Chinese below.',
  '导出成片': 'Export video',
  '在弹窗中选择要包含的轨道（默认 视频 + 字幕 + 配音；{note}）。':
    'Pick the tracks to include in the dialog (default: video + subtitles + dubbing; {note}).',
  '原音未隐藏，默认一并导出': 'original audio not hidden — included by default',
  '原音已隐藏，默认不导出': 'original audio hidden — excluded by default',
  '当前浏览器支持硬件加速导出。': 'Your browser supports hardware-accelerated export.',
  '当前浏览器不支持 WebCodecs，将使用 ffmpeg 兜底（较慢）。': 'Your browser does not support WebCodecs; the slower ffmpeg fallback will be used.',
  '选择要包含的轨道，确认后开始在本地渲染。输出为 MP4（H.264 + AAC），文件完成后自动下载到你的下载目录。':
    'Pick the tracks to include; rendering starts locally after you confirm. Output is MP4 (H.264 + AAC), downloaded automatically to your downloads folder.',
  '视频（重新编码画面）': 'Video (re-encode picture)',
  '勾选 = 重编码并按所选区间裁切；不勾 = 原画面直出（秒级，但无法烧字幕）':
    'Checked = re-encode and cut to the selected ranges; unchecked = stream-copy the picture (seconds-level, but subtitles cannot be burned)',
  '字幕（烧录进画面）': 'Subtitles (burn into picture)',
  '把字幕样式直接画进视频帧；需要同时勾选「视频」': 'Draws the subtitle styling into video frames; requires "Video" to be checked',
  '配音轨（已合成 {n} 段）': 'Dub track ({n} lines synthesized)',
  '按时间轴把每段配音混成完整音轨': 'Mixes each dubbed line into one full track along the timeline',
  '原音轨（视频自带声音）': 'Original audio (video sound)',
  '原音已隐藏 — 勾选可强行包含': 'Original audio is hidden — check to force-include it',
  '保留视频原本的人声/环境音/配乐': 'Keep the video original voices / ambience / music',
  '音量': 'Volume',
  '时长 {d} 秒的成片，{est}左右完成（视设备性能浮动）':
    'A {d}s video, finishing in about {est} (varies with device performance)',
  '约 {m} 分 {r} 秒': '~{m} min {r} s',
  '约 {r} 秒': '~{r} s',
  '使用浏览器硬件加速编码；若失败会自动降级 ffmpeg 兜底（更慢，可能 2–4 倍时长）':
    'Uses browser hardware-accelerated encoding; on failure it automatically falls back to ffmpeg (slower, possibly 2–4x longer)',
  '当前浏览器不支持硬件编码，将使用 ffmpeg 软件编码，耗时明显更长':
    'Your browser does not support hardware encoding; ffmpeg software encoding will be used, taking noticeably longer',
  '全程在你的浏览器本地进行，视频不会上传': 'Runs entirely locally in your browser; the video is never uploaded',
  '至少保留一条音轨': 'Keep at least one audio track',
  '开始导出': 'Start export',
  '确认导出': 'Confirm export',

  // ── Timeline ─────────────────────────────────────────────
  '视频': 'Video',
  '原声': 'Original audio',
  '画面本体，不可删除。点选片段后可在播放头处分割或删除片段':
    'The picture itself — cannot be deleted. Select a clip to split or delete it at the playhead',
  '视频自带的声音。点眼睛隐藏后预览静音、导出默认不含，可随时恢复':
    'The sound built into the video. Hiding it (eye icon) mutes the preview and excludes it from export by default — restorable anytime',
  '在右侧「配音」面板合成/管理配音块，可添加多层（最多 3 层）':
    'Synthesize/manage dub blocks in the "Dubbing" panel on the right; supports multiple layers (up to 3)',
  '点选块可编辑字幕文本，可添加多层（最多 3 层），隐藏后预览不显示':
    'Click a block to edit its text; supports multiple layers (up to 3); hidden tracks do not show in the preview',
  '播放头需在选中视频段内部（距两端 ≥0.2s）才能分割': 'The playhead must be inside the selected video clip (≥0.2s from either edge) to split',
  '视频已分割 — 点某段选中后可「删除片段」（可撤销）': 'Video split — select a segment to "Delete clip" (undoable)',
  '该位置已有分割点': 'There is already a split point at this position',
  '先点选一个块（或点视频轨选中一段），再把播放头移到其内部':
    'First select a block (or a video clip on the video track), then move the playhead inside it',
  '已分割 — 后半段文字为空请补写；两段的配音需重新合成':
    'Split — the second half has empty text, please fill it in; both parts need re-dubbing',
  '播放头需在选中块内部（距两端 ≥0.2s）才能分割': 'The playhead must be inside the selected block (≥0.2s from either edge) to split',
  '已删除视频段 {a} → {b}，后续内容前移（可撤销）': 'Deleted video clip {a} → {b}; later content shifted left (undoable)',
  '删除视频段失败': 'Failed to delete the video clip',
  '重新识别需要原视频文件 — 请先在预览区重新附上视频（打开旧项目不会保留视频）':
    'Re-recognition needs the original video — re-attach it in the preview area first (opening an old project does not keep the video)',
  '重新识别完成': 'Re-recognition complete',
  '已重新识别出 {n} 条字幕（配音需重新合成）': 'Re-recognized {n} subtitle lines (dubbing needs to be re-synthesized)',
  '识别失败：{msg}': 'Recognition failed: {msg}',
  '导出成片将不再包含原声（配音不受影响）。原声数据仍在视频里，随时可点轨道标签上的 ↺ 恢复。':
    'Exported video will no longer include the original audio (dubbing is unaffected). The audio data stays in the video — restore anytime via ↺ on the track label.',
  '将删除全部 {n} 段已合成的配音音频（字幕文字保留）。误删可通过「撤销」恢复。':
    'Deletes all {n} synthesized dub audio clips (subtitle text is kept). Mistakes can be restored via Undo.',
  '将删除全部 {n} 条字幕及其配音音频，字幕轨会清空。误删可通过「撤销」恢复。':
    'Deletes all {n} subtitle lines and their dub audio; the subtitle track will be emptied. Mistakes can be restored via Undo.',
  '该轨道已删除 — 撤销后可再添加': 'This track was deleted — undo to re-add it',
  '最多 3 条轨道': 'Up to 3 tracks',
  '添加一条{label}轨（最多 3 条，每条可单独锁定/删除）': 'Add a {label} track (up to 3; each can be locked/deleted independently)',
  '已删除空的{label}轨 {lane}': 'Deleted empty {label} track {lane}',
  '时间轴': 'Timeline',
  '选中视频段：在播放头处分割视频；选中字幕/配音块：在播放头处切成两块':
    'With a video clip selected: split the video at the playhead; with a subtitle/dub block: split it into two',
  '分割': 'Split',
  '删除选中的视频段（后续内容前移，可撤销）': 'Delete the selected video clip (later content shifts left; undoable)',
  '删除片段': 'Delete clip',
  '撤销上一步（分割/删除/合并，可多级）': 'Undo the last step (split/delete/merge, multi-level)',
  '撤销': 'Undo',
  '已选视频段 {a} → {b} — 播放头移到段内可分割，或删除片段':
    'Video clip selected {a} → {b} — move the playhead inside to split, or delete the clip',
  '已选 {n} 段（拖动整体平移；Delete 删除{kind}；⌘/Ctrl+点击增减，Shift+点击连选，⌘/Ctrl+A 全选）':
    '{n} selected (drag to move together; Delete removes {kind}; ⌘/Ctrl+click to add/remove, Shift+click for ranges, ⌘/Ctrl+A select all)',
  '字幕块': 'subtitle blocks',
  '播放头在「{a} → {b}」块外 — 移到块内即可分割': 'The playhead is outside the "{a} → {b}" block — move it inside to split',
  '缩小时间轴（也可以在时间轴上双指捏合缩小）': 'Zoom out the timeline (or pinch inward on the timeline)',
  '放大时间轴（也可以在时间轴上双指张开放大）': 'Zoom in the timeline (or pinch outward on the timeline)',
  '时间轴操作说明': 'Timeline help',
  '当前是第 {n} 层': 'currently layer {n}',
  '选择音色（可试听）并直接为全部字幕配音': 'Pick a voice (with audition) and dub all subtitles right away',
  '还没有配音 — 点这里选择音色开始': 'No dubbing yet — click here to pick a voice and start',
  '用视频里的原声音频重新跑一遍语音识别，生成字幕': 'Re-run speech recognition on the original audio to generate subtitles',
  '字幕轨已删除 — 用原声重新识别字幕': 'Subtitle track deleted — re-recognize subtitles from the original audio',
  '还没有字幕 — 用原声识别': 'No subtitles yet — recognize from the original audio',
  '正在配音…': 'Dubbing…',
  '删除「{label}轨 {n}」？': 'Delete "{label} track {n}"?',
  '删除「{label}轨」？': 'Delete the "{label} track"?',
  '将删除该轨道上的 {n} 条字幕（含其配音音频），下方轨道上移补位。误删可通过「撤销」恢复。':
    'Deletes {n} subtitle lines on this track (including their dub audio); lower tracks move up. Mistakes can be restored via Undo.',
  '将删除该轨道上的 {n} 段配音音频（字幕文字保留），下方轨道上移补位。误删可通过「撤销」恢复。':
    'Deletes {n} dub audio clips on this track (subtitle text is kept); lower tracks move up. Mistakes can be restored via Undo.',
  '选择配音音色': 'Choose a dubbing voice',
  '配音语言': 'Dubbing language',
  '中文配音': 'Chinese dubbing',
  '英文配音': 'English dubbing',
  '将为 {n} 段有{lang}文案的字幕段合成配音（{m} 种{lang}音色可选）。':
    'Will dub {n} subtitle lines that have {lang} text ({m} {lang} voices available).',
  '时长策略与试听完整配音轨在右侧「配音」面板。': 'Duration strategy and full-dub-track audition are in the "Dubbing" panel on the right.',
  '当前没有{lang}文案的字幕段 — 请先在字幕面板补充或翻译文案':
    'No subtitle lines with {lang} text — add or translate text in the subtitle panel first',
  '开始配音': 'Start dubbing',
  '重新识别字幕 — 选择语音语言': 'Re-recognize subtitles — choose the speech language',
  '用视频原声重新跑语音识别。选择会被记住，之后的识别都按它来，直到你再改。':
    'Re-runs speech recognition on the video original audio. The choice is remembered for future recognitions until you change it.',
  '由 Whisper 自动判断（短音频偶尔会认错）': 'Let Whisper decide (short audio is occasionally misidentified)',
  '强制中文识别 — 中文视频推荐；输出为简体': 'Force Chinese recognition — recommended for Chinese videos; output is Simplified Chinese',
  '开始识别': 'Start recognition',
  '时间轴操作': 'Timeline operations',
  '点选一个块（或点视频轨选一段），播放头移到其内部，点「分割」切成两块，可继续分割。':
    'Select a block (or a video clip), move the playhead inside it, then press "Split" to cut it in two — repeatable.',
  '点视频轨选中某段 →「删除片段」真实剪掉该段（后续内容前移，可撤销）。':
    'Select a clip on the video track → "Delete clip" actually removes it (later content shifts left; undoable).',
  '拖动块平移（同轨同层自动防重叠，上下拖可换到其他字幕/配音层），拖动块 edges 白色把手调整起止；双击块跳转播放。':
    'Drag blocks to move (same-track same-layer auto anti-overlap; drag up/down to switch subtitle/dub layers); drag the white edge handles to adjust start/end; double-click a block to jump-play.',
  '⌘/Ctrl+点击多选后整体平移；焦点在时间轴时 ': '⌘/Ctrl+click multi-select then move together; with focus on the timeline ',
  '⌘/Ctrl+A 全选': '⌘/Ctrl+A selects all',
  'Delete/退格': 'Delete/Backspace',
  '视频段→删除片段；字幕块→删除该段；配音块→仅去掉配音（字幕保留）。都可撤销。':
    ': video clip → delete clip; subtitle block → delete the line; dub block → remove dubbing only (text kept). All undoable.',
  '锁图标锁定轨道防误触，垃圾桶图标删除轨道（有二次确认），': 'The lock icon locks a track against accidents; the trash icon deletes a track (two-step confirm); ',
  '⨁ 图标添加字幕/配音轨': 'the ⨁ icon adds subtitle/dub tracks (up to 3; drag blocks across layers).',
  '右上角 ⨁/⊖ 或在时间轴上': 'Use ⨁/⊖ at the top-right, or ',
  '双指捏合 / 张开': 'pinch in / out on the timeline',
  '缩放时间轴（1%–1000%）。': 'to zoom the timeline (1%–1000%).',
  '预览播放': 'Preview playback',
  '点击预览的播放键，视频、原声（若未删除）、配音与字幕按时间轴一起播放；删除的原声轨不会发声。':
    'Press play in the preview: video, original audio (if not deleted), dubbing and subtitles all play along the timeline; a deleted original-audio track stays silent.',
  '本产品使用了多项开源软件与开放权重模型 ——': 'This product uses multiple open-source libraries and open-weight models — ',
  '查看开源许可与第三方声明': 'View open-source licenses & third-party notices',
  '{name}轨': '{name} track',
  '添加一层{label}轨': 'Add a {label} track',
  '解锁轨道': 'Unlock track',
  '锁定轨道': 'Lock track',
  '锁定后该轨内容不可拖动、编辑': 'When locked, this track cannot be dragged or edited',
  '显示轨道': 'Show track',
  '隐藏轨道': 'Hide track',
  '恢复预览播放/显示，导出重新包含': 'Restores preview playback/visibility and re-includes it in export',
  '预览不再播放/显示，导出默认不含（可随时恢复）': 'No longer plays/shows in preview and is excluded from export by default (restorable anytime)',
  '恢复轨道': 'Restore track',
  '删除只是标记，数据仍在，可随时还原': 'Deletion is just a flag — the data remains and can be restored anytime',
  '删除轨道': 'Delete track',
  '有二次确认；误删可通过撤销恢复': 'Two-step confirm; accidental deletes can be restored via Undo',
  '（待编辑）': '(to edit)',

  // ── SegmentList ──────────────────────────────────────────
  '英文': 'English',
  '在播放头处添加一条新字幕（中英文成对创建；该处已有字幕则追加到末尾）':
    'Add a new subtitle at the playhead (Chinese + English created as a pair; appended at the end if one already exists there)',
  '添加': 'Add',
  '识别中…': 'Transcribing…',
  '还没有字幕段': 'No subtitle lines yet',
  '播放此句（到句尾自动停）': 'Play this line (stops automatically at its end)',
  '低置信度：Whisper 对这段语音不太确定，文字可能有误，建议听一遍核对':
    'Low confidence: Whisper is unsure about this speech — the text may be wrong; listen and verify',
  '跨剪切点：这句话跨越了被剪掉的时间区间，时间戳已自动平移，建议核对对齐':
    'Crosses a cut point: this line spans a removed time range; timestamps were shifted automatically — verify alignment',
  '稍超时：配音约需 {need}s，槽位只有 {slot}s，{max}x 加速内可容纳':
    'Slightly over: dubbing needs ~{need}s but the slot is {slot}s — fits within {max}x speed-up',
  '✓ 缩句提示词已复制，粘贴给 AI 即可': '✓ Shortening prompt copied — paste it into any AI',
  '严重超时：配音约需 {need}s，槽位 {slot}s，超过加速上限。点击复制缩句提示词（≤{maxWords} 词）':
    'Severely over: dubbing needs ~{need}s, slot is {slot}s, beyond the speed-up cap. Click to copy a shortening prompt (≤{maxWords} words)',
  '编辑此句': 'Edit this line',
  '合并到下一段': 'Merge into next line',
  '中文原文': 'Chinese original',
  '英文译文': 'English translation',
  '英文译文（可留空，之后用 AI 翻译填充）': 'English translation (may be empty — fill later with AI translation)',
  '完成': 'Done',
  '（无中文）': '(no Chinese)',
  '（待翻译）': '(to translate)',
  '提示：当前文案约需 {need}s，槽位 {slot}s（{note}）':
    'Tip: the current text needs ~{need}s, slot is {slot}s ({note})',
  '超过 {max}x 加速上限，建议缩短': 'beyond the {max}x speed-up cap — consider shortening',
  '可加速容纳': 'fits when sped up',
  '再点一次确认删除此段': 'Click again to confirm deleting this line',
  '删除此段（需二次确认）': 'Delete this line (two-step confirm)',
  '确认?': 'Sure?',
  '止点': 'End',
  '起点': 'Start',

  // ── TranslatePanel ───────────────────────────────────────
  'AI 翻译（复制出去 / 粘贴回来）': 'AI translation (copy out / paste back)',
  '复制全部{src} + 提示词，译成{dst} → 粘给任意 AI（豆包/ChatGPT 等）→ 译文贴回下方导入':
    'Copy all {src} lines + prompt, translate into {dst} → paste into any AI (Doubao/ChatGPT etc.) → paste the result back below to import',
  '已复制，去任意 AI 粘贴翻译': 'Copied — paste it into any AI to translate',
  '复制全部（{src}→{dst}）': 'Copy all ({src}→{dst})',
  '导入译文': 'Import translation',
  '清空': 'Clear',
  '导入成功 {n}/{total} 段，行号完全对齐': 'Imported {n}/{total} lines, line numbers fully aligned',
  '导入完成 {n}/{total} 段，存在差异（已标黄，请人工核对）：': 'Imported {n}/{total} lines with differences (highlighted — please review manually):',
  '缺失行：': 'Missing lines: ',
  '多余行：': 'Extra lines: ',
  '（已忽略）': ' (ignored)',
}

#!/usr/bin/env node
/**
 * polish.mjs — kb-polish 主调度器（Step 4-7）
 *
 * 用途：处理已写好的 output/*.md，做图片生成、标点修复、排版、推草稿箱。
 * 前置步骤（内容改写、配图提示词、写 markdown）由 SKILL.md 指导 AI 完成。
 *
 * 用法：
 *   node skills/kb-polish/scripts/polish.mjs \
 *     --input output/006-canvas-5-konvajs.md \
 *     --theme github \
 *     --platforms wechat \
 *     [--skip-images] [--skip-publish]
 */

import { readFile, writeFile, mkdir, stat, rename } from "node:fs/promises";
import { dirname, basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "./lib/frontmatter.mjs";
import { fixMarkdown, check } from "./lib/punctuation.mjs";
import { generate, downloadImage } from "./lib/image-gen.mjs";
import { render, loadTheme } from "./lib/format/base.mjs";
import { IpWhitelistError } from "./lib/errors.mjs";
import { ensureTunnel } from "./lib/tunnel.mjs";
import { setActiveProfile } from "./lib/proxy-fetch.mjs";
import { loadCredentials, loadFullProfile } from "./lib/credentials.mjs";
import { checkPrivateBlock } from "./lib/private-check.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

const args = process.argv.slice(2);
function getArg(name) {
  const idx = args.indexOf(`--${name}`);
  return idx !== -1 ? args[idx + 1] : undefined;
}
function hasFlag(name) {
  return args.includes(`--${name}`);
}

/**
 * 主流程
 */
async function main() {
  let input = getArg("input");
  if (!input) {
    console.error("用法: polish.mjs --input <output/*.md> [--theme <name>] [--platforms <p1,p2>] [--profile <name>] [--skip-images] [--skip-publish]");
    process.exit(1);
  }
  const themeName = getArg("theme") || "github";
  // 默认 platforms=universal（按 CLAUDE.md「默认生成三平台通用版」）。
  // 用户显式传 --platforms 时才推实际平台；"universal" 不推任何平台，
  // 仅生成 article.html + preview.html（universal 是「通用版内容」标记，不是平台名）。
  const platformsArg = getArg("platforms") || "universal";
  const platforms = platformsArg.split(",").map((p) => p.trim()).filter(Boolean);
  const profile = getArg("profile") || "default";
  const skipImages = hasFlag("skip-images");
  const skipPublish = hasFlag("skip-publish");

  // 同步切换 proxy-fetch 的 active profile
  setActiveProfile(profile);

  console.log("=== kb-polish ===");
  console.log(`输入:    ${input}`);
  console.log(`主题:    ${themeName}`);
  console.log(`平台:    ${platforms.includes("universal") ? "universal（三平台通用版，不推送）" : platforms.join(", ")}`);
  console.log(`profile: ${profile}`);
  console.log(`跳图:    ${skipImages ? "是" : "否"}`);
  console.log(`跳推送:  ${skipPublish ? "是" : "否"}`);

  // === 读源文件 ===
  const raw = await readFile(input, "utf-8");
  let { data, content } = parse(raw);

  // === 兜底：sources/ → output/ 自动 bridge ===
  // /kb-orchestrate 调用的入口：input 是 sources/<topic>/NNN-xxx.md (status: extracted)
  // 这里自动生成 output/NNN-xxx.md（verbatim + IMAGE 占位符 + status=polishing），
  // 然后切换到 output/ 路径继续跑 Step 4-7。
  // 已经是 output/ 路径则跳过（保持原有行为）。
  const isSourcesInput = input.includes("/sources/") || input.startsWith("sources/");
  if (isSourcesInput) {
    input = await bridgeSourceToOutput(input, data, content);
    const raw2 = await readFile(input, "utf-8");
    const parsed2 = parse(raw2);
    data = parsed2.data;
    content = parsed2.content;
    console.log(`  ✓ auto-bridge 完成: ${input}`);
  }

  console.log(`\n源文件:`);
  console.log(`  标题:  ${data.title || "(无)"}`);
  console.log(`  status: ${data.status || "(无)"}`);

  // === Step 0: 硬约束 —— private 文章不可发布 ===
  // frontmatter.private: true 是用户**主观意图**标记（该文章仅供个人阅读），
  // 与平台规则（可被 KB_POLISH_FORCE=1 绕过）不同 —— **FORCE 不可绕过**。
  // 必须在所有"可被 FORCE 跳过"的检查之前执行。
  checkPrivateBlock(data);

  // === 产物目录（v2）：output/<NNN-slug>/
  // 主稿 + 封面 + 正文图 + html + preview + wechat/ + juejin/ 全部统一在文章目录下
  // 兼容 v1（主稿在 output/<slug>.md）：检测到平铺形式时，把 input 重定向到新位置
  const inputBase = basename(input, ".md");
  const inputDir = dirname(input);
  let articleDir;
  if (inputDir === "output" || inputDir === "." || inputDir.endsWith("/output")) {
    // input 是 output/<slug>.md（v1 散落形式）→ 升级到 v2 子目录
    articleDir = join("output", inputBase);
    const newInput = join(articleDir, "article.md");
    if (input !== newInput) {
      await mkdir(articleDir, { recursive: true });
      // 如果新位置不存在，把老 .md 移过去
      if (!existsSync(newInput)) {
        await rename(input, newInput);
        console.log(`  ✓ v1 → v2 迁移: ${input} → ${newInput}`);
      }
      input = newInput;
    }
  } else {
    // 已经是 v2 形式（output/<slug>/article.md 或 sources/...）
    articleDir = inputDir;
  }
  // markdownDir 简化为 articleDir（两者是同一目录）
  const markdownDir = articleDir;

  await mkdir(articleDir, { recursive: true });

  // === Step 4: 图片生成 ===
  let contentWithImages = content;
  if (!skipImages) {
    console.log(`\n[Step 4] 图片生成...`);
    try {
      contentWithImages = await step4_generateImages(content, articleDir, data);
    } catch (e) {
      console.error(`  ✗ 图片生成失败: ${e.message}`);
      console.log(`  继续（占位符保留）`);
    }
  } else {
    console.log(`\n[Step 4] 跳过（--skip-images）`);
  }

  // === 兜底：如果封面文件不存在但 frontmatter.images 有 role=cover 的 prompt，自动生成 ===
  // 即使 --skip-images 也要跑这个（封面是 frontmatter 约定，不是占位符）
  if (data.cover_image) {
    // 新结构（v2）：封面在 articleDir/cover.jpg（与正文图同目录）
    // 兼容老结构（v1）：封面在 markdownDir/<basename>.md-cover.jpg
    const coverName = basename(String(data.cover_image));
    const candidates = [
      join(articleDir, coverName),                  // v2: output/001-foo/cover.jpg
      join(markdownDir, coverName),                 // v1: output/001-foo-cover.jpg
    ];
    let coverPath = candidates.find((p) => existsSync(p)) || candidates[0];
    if (!existsSync(coverPath)) {
      const coverImg = (data.images || []).find((i) => i.role === "cover" || i.role === "cover_image");
      if (coverImg && coverImg.prompt) {
        try {
          console.log(`\n[Step 4b] 封面文件不存在，重新生成: ${coverPath}`);
          const urls = await generate({ prompt: coverImg.prompt, aspect_ratio: "21:9" });
          await downloadImage(urls[0], coverPath);
          console.log(`    ✓ ${coverPath}`);
        } catch (e) {
          console.error(`    ✗ 封面重生成失败: ${e.message}`);
        }
      } else {
        console.log(`\n[Step 4b] 封面文件不存在且无 role=cover 的 prompt，跳过: ${coverPath}`);
      }
    }

    // 兜底：body 图 figN.jpg 缺失时，从 frontmatter.images (role=body/diagram) 重新生成
    if (Array.isArray(data.images)) {
      const bodyImgs = data.images.filter((i) => i.role !== "cover" && i.role !== "cover_image");
      for (let i = 0; i < bodyImgs.length; i++) {
        const idx = i + 2;  // fig2.jpg 开始（fig1 是封面）
        const figPath = join(articleDir, `fig${idx}.jpg`);
        if (existsSync(figPath)) continue;
        if (!bodyImgs[i].prompt) continue;
        try {
          console.log(`[Step 4b] fig${idx}.jpg 缺失，重新生成...`);
          const urls = await generate({ prompt: bodyImgs[i].prompt, aspect_ratio: "16:9" });
          await downloadImage(urls[0], figPath);
          console.log(`    ✓ ${figPath}`);
        } catch (e) {
          console.error(`    ✗ fig${idx} 重生成失败: ${e.message}`);
        }
      }
    }
  }

  // === Step 5: 标点质检 ===
  console.log(`\n[Step 5] 标点质检...`);
  const violations = check(contentWithImages);
  if (violations.length > 0) {
    console.log(`  ⚠ 发现 ${violations.length} 处违规，尝试修复`);
    const { text, count } = fixMarkdown(contentWithImages);
    contentWithImages = text;
    console.log(`  ✓ 修复 ${count} 处（最终违规: ${violations.length - count}）`);
  } else {
    console.log(`  ✓ 0 处违规`);
  }

  // === 写回 markdown（替换占位符/修复标点后） ===
  const newRaw = stringify(data, contentWithImages);
  if (newRaw !== raw) {
    await writeFile(input, newRaw, "utf-8");
    console.log(`\n✓ markdown 已更新: ${input}`);
  }

  // === Step 6: 排版 ===
  console.log(`\n[Step 6] 排版（主题=${themeName}）...`);
  const theme = await loadTheme(themeName);
  const articleHtml = await render(contentWithImages, theme);

  // === Step 6.5: preflight assertion（防止静默失败） ===
  if (articleHtml.length < 1000) {
    throw new Error(`article.html 异常短 (${articleHtml.length} bytes)，可能是 render 失败`);
  }
  if (!articleHtml.includes("<h1") || !articleHtml.includes("<p")) {
    throw new Error("article.html 缺关键标签 (h1/p)，render 可能异常");
  }
  // <img> 不强制：无图的文章是合法状态（少数短文/纯文字教程），只 warn 不 throw
  if (!articleHtml.includes("<img")) {
    console.warn(`  ⚠ article.html 不含 <img> 标签（无图文章，确认这是预期状态）`);
  }
  if (/<blockquote[^>]*>\s*<\/blockquote>/.test(articleHtml)) {
    throw new Error("article.html 含空 blockquote，render 有 bug");
  }
  console.log(`  ✓ preflight 通过 (${articleHtml.length} bytes, ${(articleHtml.match(/<img/g) || []).length} 图)`);

  const articlePath = join(articleDir, "article.html");
  await writeFile(articlePath, articleHtml, "utf-8");
  console.log(`  ✓ article.html: ${articlePath}`);

  const previewCoverPath = await resolveCoverPath(data.cover_image, markdownDir);
  const previewHtml = wrapPreview(articleHtml, data.title || "", previewCoverPath);
  const previewPath = join(articleDir, "preview.html");
  await writeFile(previewPath, previewHtml, "utf-8");
  console.log(`  ✓ preview.html: ${previewPath}`);

  // === Step 6.7: 平台规则检查（CLAUDE.md 写作偏好 + platform-rules.md） ===
  console.log(`\n[Step 6.7] 平台规则检查...`);
  const { execFileSync } = await import("node:child_process");
  try {
    execFileSync(
      "node",
      [join(__dirname, "check-platform-rules.mjs"), input],
      { stdio: "inherit", cwd: process.cwd() }
    );
    console.log(`  ✓ 平台规则通过`);
  } catch (e) {
    if (e.status === 1) {
      // 违规，但允许用户用 KB_POLISH_FORCE=1 跳过
      if (process.env.KB_POLISH_FORCE !== "1") {
        console.error(`\n✗ 平台规则违规！修复 issues 后重跑，或设 KB_POLISH_FORCE=1 强制推送。`);
        process.exit(1);
      } else {
        console.warn(`\n⚠ KB_POLISH_FORCE=1，跳过平台规则违规，继续推送`);
      }
    } else {
      throw e;
    }
  }

  // === Step 6.7.5: SOCKS5 隧道自检（仅 wechat 平台 + proxy.enabled） ===
  const publishTargets = platforms.filter((p) => p !== "universal");
  if (!skipPublish && publishTargets.includes("wechat")) {
    const t = await ensureTunnel({ profile });
    if (t.enabled) {
      if (t.status === "already-running") {
        console.log(`\n[Step 6.7.5] WeChat 代理：✓ 已在跑 (${t.url}, port ${t.port}, profile=${profile})`);
      } else if (t.status === "started") {
        console.log(`\n[Step 6.7.5] WeChat 代理：✓ 已自动启动 (${t.url}, pid=${t.pid}, profile=${profile})`);
      }
    } else {
      console.warn(`\n[Step 6.7.5] WeChat 代理：⚠ ${t.reason || "未启用"}`);
    }
  }

  // === Step 6.8: 凭证 / IP 预检（防止 40164 等白名单问题） ===
  if (!skipPublish && publishTargets.length > 0) {
    console.log(`\n[Step 6.8] 凭证预检 (profile=${profile})...`);
    const { execFileSync } = await import("node:child_process");
    for (const p of publishTargets) {
      try {
        execFileSync(
          "node",
          [join(__dirname, "preflight.mjs"), "--platform", p, "--profile", profile, "--input", input],
          { stdio: "inherit", cwd: process.cwd(), env: process.env }
        );
      } catch (e) {
        if (e.status === 1) {
          console.error(`\n✗ ${p} 预检失败！修复后再跑，或用 --skip-publish 跳过推送。`);
          process.exit(1);
        }
        throw e;
      }
    }
  }

  // === Step 7: 推草稿箱 ===
  // "universal" 不是平台名，是「三平台通用版」标记：跳过推送，让用户手动复制
  if (!skipPublish && publishTargets.length > 0) {
    console.log(`\n[Step 7] 推草稿箱（平台=${publishTargets.join(",") || "universal（无实际平台）"}）...`);
    const coverImagePath = await resolveCoverPath(data.cover_image, markdownDir);
    if (coverImagePath) console.log(`  封面: ${coverImagePath}`);
    // 推送 author 取自 profile.wechat.author（james config / default.config.json），
    // 不取源文件 data.author（源文件 author 是转载元数据，如"今日头条"，不该推到 wechat 草稿箱作者栏）
    const profileData = loadFullProfile(profile);
    const profileAuthor = profileData?.wechat?.author || "";
    if (profileAuthor) {
      console.log(`  推送 author: ${profileAuthor} (来自 profile "${profile}".wechat.author)`);
    } else if (data.author) {
      console.warn(`  ⚠ profile "${profile}" 未配置 wechat.author，源文件 author "${data.author}" 不会推到 wechat 草稿箱`);
    }
    const draftResults = [];
    for (const platformName of publishTargets) {
      try {
        const result = await step7_publish(platformName, {
          articleDir,
          articleHtml,
          coverImagePath,
          title: data.title || "",
          author: profileAuthor,
          markdownPath: input,
          data,
          profile,
        });
        if (result?.mediaId || result?.draftId) {
          draftResults.push({
            platform: platformName,
            media_id: result.mediaId || result.draftId,
            pushed_at: new Date().toISOString(),
            article_dir: articleDir,
          });
        }
      } catch (e) {
        // === IP 白名单错误：立即终止整个 step7（其他平台大概率也撞同样 IP）===
        if (e instanceof IpWhitelistError) {
          console.error(e.toHuman());
          console.error(`\n  错误摘要（JSON，可被 Claude / 自动化工具解析）:`);
          console.error(JSON.stringify(e.toJSON()));
          console.error(`\n  退出码 2：IP 白名单未配置，修复后重跑本命令即可。\n`);
          process.exitCode = 2;
          break; // 终止后续平台
        }
        // === 其他错误：保留原行为（继续到下一平台）===
        console.error(`  ✗ ${platformName} 推送失败: ${e.message}`);
        console.log(`  继续到下一平台`);
      }
    }
    // 写回 published_drafts 到 frontmatter
    if (draftResults.length > 0) {
      const existing = Array.isArray(data.published_drafts) ? data.published_drafts : [];
      data.published_drafts = [...existing, ...draftResults];
      const updatedRaw = stringify(data, contentWithImages);
      await writeFile(input, updatedRaw, "utf-8");
      console.log(`  ✓ published_drafts 已写回 ${draftResults.length} 条记录`);
    }
  } else {
    console.log(`\n[Step 7] 跳过（--skip-publish 或默认 universal）`);
  }

  console.log(`\n=== 完成 ===`);
}

/**
 * 兜底：sources/<topic>/NNN-xxx.md → output/<NNN-xxx>/article.md 自动 bridge
 *
 * 触发条件：/kb-orchestrate 调本脚本时 input 是 sources/ 下的文件（status: extracted）
 * 行为：verbatim 复制正文 + 自动加 IMAGE 占位符（封面 1 + 正文 floor(段落/2)）
 *       写 output/<NNN-xxx>/article.md，frontmatter 升级为 output 类型（status: polishing）
 * 返回：output 文件路径
 */
async function bridgeSourceToOutput(srcPath, srcData, srcContent) {
  const filename = basename(srcPath);
  const slug = filename.replace(/\.md$/, "");
  const outDir = join("output", slug);
  const outPath = join(outDir, "article.md");

  // 自动配图：1 封面 + floor(段落数/2) 张正文图（最多 4 张）
  const sectionTitles = [...srcContent.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1].trim());
  const N = Math.min(4, Math.floor(sectionTitles.length / 2));

  // 5 段式英文 prompt 模板
  const coverPrompt =
    `A clean modern cover illustration for an article titled "${srcData.title || "untitled"}". Professional editorial style with warm tones, soft lighting, centered composition. Flat illustration, clean lines, friendly mood.`;

  const images = [
    {
      url: "",
      alt: (srcData.title || "封面") + " 封面",
      context: "封面",
      role: "cover",
      prompt: coverPrompt,
      style: "编辑插画",
      position: "封面",
    },
  ];
  for (let i = 0; i < N; i++) {
    const secIdx = (i + 1) * 2 - 1;
    const refSection = sectionTitles[secIdx] || `part ${i + 1}`;
    images.push({
      url: "",
      alt: refSection,
      context: refSection,
      role: "diagram",
      prompt: `An editorial illustration visualizing the section "${refSection}". Clean flat illustration style, warm tones, soft lighting, centered composition.`,
      style: "编辑插画",
      position: `正文第 ${i + 1} 张`,
    });
  }

  // 插 IMAGE 占位符到 body
  const lines = srcContent.split("\n");
  const newLines = [];
  let sectionSeen = 0;
  let bodyImgInserted = 0;
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      newLines.push(line);
      sectionSeen++;
      if (sectionSeen % 2 === 0 && bodyImgInserted < N) {
        const figNum = bodyImgInserted + 1;
        const img = images.find(
          (im) => im.role === "diagram" && im.position === `正文第 ${figNum} 张`
        );
        newLines.push("", `<!-- IMAGE: ${img.prompt} -->`, "");
        bodyImgInserted++;
      }
    } else {
      newLines.push(line);
    }
  }
  let outputBody = newLines.join("\n");

  // 封面占位符：插 body 开头
  const cover = images.find((im) => im.role === "cover");
  const bodyLines = outputBody.split("\n");
  const titleLineIdx = bodyLines.findIndex((l) => /^#\s+/.test(l));
  if (titleLineIdx >= 0) {
    bodyLines.splice(titleLineIdx + 1, 0, "", `<!-- IMAGE: ${cover.prompt} -->`, "");
  } else {
    bodyLines.unshift(`<!-- IMAGE: ${cover.prompt} -->`, "");
  }
  outputBody = bodyLines.join("\n");

  // 构造 output frontmatter
  const ts = new Date().toISOString();
  const outData = {
    ...srcData,
    type: "output",
    status: "polishing",
    status_updated: ts,
    sources: [srcPath],
    published_platforms: [],
    content_type: "article",
    reading_time: 0,
    summary: srcData.summary || "",
    highlights: srcData.highlights || [],
    related_topics: srcData.related_topics || [],
    cover_image: "cover.jpg",
    images,
    platform: "universal",
    ai_generated: true,
    target_platforms: ["wechat"],
    published_drafts: [],
  };

  const outRaw = stringify(outData, outputBody);
  await mkdir(outDir, { recursive: true });
  await writeFile(outPath, outRaw, "utf-8");
  return outPath;
}

/**
 * 解析封面图路径
 * 约定：frontmatter.cover_image 是相对路径
 *   1. 相对 articleDir（v2: cover.jpg → output/<slug>/cover.jpg）
 *   2. 相对 kbase/output 根（v2: cover_image="<slug>/cover.jpg" → output/<slug>/cover.jpg）
 *   3. 相对 process.cwd()
 *   4. 兼容 v1：cover_image="<slug>-cover.jpg" → output/<slug>-cover.jpg
 * @returns {Promise<string|null>} 绝对路径或 null
 */
async function resolveCoverPath(coverImage, articleDir) {
  if (!coverImage) return null;
  // 直接绝对路径
  if (coverImage.startsWith("/")) {
    return existsSync(coverImage) ? coverImage : null;
  }
  // 尝试多个 base
  const slug = basename(articleDir);  // articleDir 的 basename（v2 形式）就是 slug
  const candidates = [
    join(articleDir, coverImage),                                     // 1. v2: output/<slug>/cover.jpg
    join(process.cwd(), "output", coverImage),                        // 2. v2 相对 output 根
    join(process.cwd(), coverImage),                                  // 3. cwd
    join(process.cwd(), "output", `${slug}-cover.jpg`),               // 4. v1: <slug>-cover.jpg
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0]; // 返回最可能的路径，让调用方报错更明确
}

import { existsSync } from "node:fs";

/**
 * Step 4: 解析 markdown 中的封面/IMAGE 占位符，生成图片，替换为 <img> 标签
 *
 * 约定（v2 结构）：
 *   - 封面：output/<slug>/cover.jpg（与正文图同目录）
 *   - 正文图：output/<slug>/figN.jpg
 *   - markdown 里的引用：相对 articleDir 同级 → 改为 figN.jpg（无子目录前缀）
 */
async function step4_generateImages(content, articleDir, data) {
  // 提取所有 IMAGE 占位符
  const placeholderRe = /<!--\s*IMAGE:\s*(.+?)\s*-->/gs;
  const matches = [...content.matchAll(placeholderRe)];

  if (matches.length === 0) {
    console.log(`  - 无图片占位符`);
    return content;
  }

  console.log(`  找到 ${matches.length} 个 IMAGE 占位符`);

  // 约定：第一个 IMAGE 占位符是封面（21:9），保存为 cover_image 字段指定的文件名
  // 封面图不替换占位符（不入正文）
  // 新结构（v2）：封面 + 正文图都写在 articleDir/（即 output/NNN-slug/）
  //   - 封面：output/NNN-slug/cover.jpg
  //   - 正文图：output/NNN-slug/figN.jpg
  //   - markdown 里的引用：相对 output/ 根 → NNN-slug/cover.jpg, NNN-slug/figN.jpg
  const ext = ".jpg";
  const coverName = data.cover_image ? basename(String(data.cover_image)) : "cover.jpg";
  const coverPath = join(articleDir, coverName);

  let result = content;
  let idx = 1;
  for (const m of matches) {
    const fullMatch = m[0];
    const prompt = m[1].trim();
    const isFirst = idx === 1;
    const aspect = isFirst ? "21:9" : "16:9";
    const filename = isFirst ? coverName : `fig${idx}${ext}`;
    const outputPath = isFirst ? coverPath : join(articleDir, filename);

    try {
      console.log(`  [${idx}/${matches.length}] 生成 ${filename} (${aspect})...`);
      const urls = await generate({ prompt, aspect_ratio: aspect });
      await downloadImage(urls[0], outputPath);
      console.log(`    ✓ ${outputPath}`);

      // 封面不入正文，直接从 markdown 删除占位符；正文图替换为 ![alt](path)
      if (isFirst) {
        result = result.replace(fullMatch, "");
      } else {
        const altMatch = prompt.match(/^([^|]+)/);
        const alt = altMatch ? altMatch[1].trim() : `图${idx}`;
        // v2 结构：fig 在 articleDir/ 下，markdown 也在 articleDir/ 下 → relPath 就是 figN.jpg
        const relPath = relative(articleDir, outputPath);
        const replacement = `![${alt}](${relPath})`;
        result = result.replace(fullMatch, replacement);
      }
    } catch (e) {
      console.error(`    ✗ 失败 (${e.message})，占位符保留`);
    }
    idx++;
  }

  return result;
}

/**
 * Step 7: 推草稿箱
 *
 * publisher 模块按平台动态加载
 */
async function step7_publish(platformName, ctx) {
  const { default: Publisher } = await import(`./lib/publishers/${platformName}.mjs`).catch(async () => {
    const m = await import(`./lib/publishers/${platformName}/index.mjs`).catch(() => null);
    return m || null;
  });
  if (!Publisher) {
    throw new Error(`未找到平台 ${platformName} 的 publisher（在 lib/publishers/）`);
  }

  // 从 ctx.profile 加载平台凭证，注入到 publisher config
  const credentials = ctx.profile ? loadCredentials(platformName, { profile: ctx.profile }) : null;
  const publisher = new Publisher({
    articleDir: ctx.articleDir,
    markdownPath: ctx.markdownPath,
    credentials,
    profile: ctx.profile,
  });

  if (typeof publisher.publish !== "function") {
    throw new Error(`Publisher ${platformName} 缺少 publish() 方法`);
  }

  const result = await publisher.publish({
    articleHtml: ctx.articleHtml,
    coverImagePath: ctx.coverImagePath,
    title: ctx.title,
    author: ctx.author,
    markdownPath: ctx.markdownPath,
    data: ctx.data,
  });

  if (result?.skipped) {
    console.log(`    ${platformName}: ${result.message}`);
    return result;
  }
  if (result?.mediaId || result?.draftId) {
    const id = result.mediaId || result.draftId;
    console.log(`    ✓ ${platformName}: media_id=${id.slice(0, 24)}...`);
    return result;
  }
  console.log(`    ✓ ${platformName}: 已提交（无返回 ID）`);
  return result;
}

/**
 * 生成 preview.html：包一层浏览器友好的 wrapper + 复制按钮 + 顶部封面图
 * @param {string} articleHtml
 * @param {string} title
 * @param {string|null} coverImagePath 绝对路径（用于读取 + 转 data URI 或相对路径）
 */
function wrapPreview(articleHtml, title, coverImagePath) {
  const escapedTitle = title.replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // 封面：相对 preview.html 所在目录（articleDir/）的路径
  // v2 结构：cover.jpg 就在 articleDir/ 里 → relCover = "cover.jpg"
  let coverHtml = "";
  if (coverImagePath && existsSync(coverImagePath)) {
    // preview.html 在 articleDir/ 下；cover 也在 articleDir/ 下（v2 形式）
    // 浏览器从 cwd 加载，rel 路径以 cwd 为准 → 写成相对 cwd 形式
    const previewDir = process.cwd();
    let relCover = relative(previewDir, coverImagePath);
    if (!relCover.startsWith(".")) relCover = `./${relCover}`;
    coverHtml = `
<div class="cover">
  <img src="${relCover}" alt="${escapedTitle}" />
  <div class="cover-label">封面图（21:9）</div>
</div>`;
  }

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapedTitle} - 预览</title>
<style>
  body {
    margin: 0;
    padding: 24px 16px;
    background: #f7f8fa;
    font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    color: #1f2328;
  }
  .toolbar {
    position: fixed;
    top: 16px;
    right: 16px;
    display: flex;
    gap: 8px;
    z-index: 100;
  }
  .toolbar button {
    background: #0969da;
    color: #fff;
    border: none;
    padding: 10px 16px;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 2px 8px rgba(0,0,0,0.1);
  }
  .toolbar button:hover { background: #0860c7; }
  .toolbar button.copied { background: #1a7f37; }
  .toast {
    position: fixed;
    top: 70px;
    right: 16px;
    background: rgba(31,35,40,0.95);
    color: #fff;
    padding: 8px 14px;
    border-radius: 6px;
    font-size: 13px;
    opacity: 0;
    transition: opacity 0.3s;
    pointer-events: none;
  }
  .toast.show { opacity: 1; }
  .article-container {
    max-width: 720px;
    margin: 0 auto;
    background: #fff;
    border-radius: 12px;
    box-shadow: 0 2px 12px rgba(0,0,0,0.06);
    overflow: hidden;
  }
  .cover {
    position: relative;
    margin: 0 auto 0;
    max-width: 720px;
  }
  .cover img {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 12px 12px 0 0;
  }
  .cover-label {
    position: absolute;
    top: 12px;
    left: 12px;
    background: rgba(0,0,0,0.6);
    color: #fff;
    padding: 4px 10px;
    border-radius: 4px;
    font-size: 12px;
  }
</style>
</head>
<body>
<div class="toolbar">
  <button id="copyBtn" onclick="copyToWeChat()">📋 复制到微信</button>
</div>
<div id="toast" class="toast">已复制！粘贴到公众号后台</div>
<div class="article-container">
${coverHtml}
${articleHtml}
</div>
<script>
function copyToWeChat() {
  const article = document.querySelector('.article-container');
  if (!article) return;
  // 复制时跳过封面（封面通过 thumb_media_id 单独传给微信草稿箱，不在 content HTML 里）
  const cover = article.querySelector('.cover');
  if (cover) cover.remove();
  const html = article.innerHTML;
  const blobHtml = new Blob([html], { type: 'text/html' });
  const blobText = new Blob([article.innerText], { type: 'text/plain' });
  const item = new ClipboardItem({
    'text/html': blobHtml,
    'text/plain': blobText,
  });
  navigator.clipboard.write([item]).then(() => {
    const btn = document.getElementById('copyBtn');
    btn.classList.add('copied');
    btn.textContent = '✓ 已复制';
    const toast = document.getElementById('toast');
    toast.classList.add('show');
    setTimeout(() => {
      btn.classList.remove('copied');
      btn.textContent = '📋 复制到微信';
      toast.classList.remove('show');
    }, 3000);
  }).catch((e) => {
    alert('复制失败：' + e.message + '。请手动选择内容复制。');
  });
}
</script>
</body>
</html>
`;
}

// 仅当作为入口文件直接执行时跑 main()；被 import（如 cli.mjs）时不跑
const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((e) => {
    console.error("✗ 错误:", e.message);
    console.error(e.stack);
    process.exit(1);
  });
}

// 导出给 cli.mjs 复用（dry-run 走 polish.mjs --skip-publish 即可）
export { main };

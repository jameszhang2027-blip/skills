#!/usr/bin/env node
/**
 * fetch-hotlist.mjs — 热榜抓取（三源降级，思路借鉴 AIWriteX 的 hotnews，代码自研）
 *
 * 源优先级（每个平台独立降级）：
 *   1. 知微数据 trends.zhiweidata.com（结构化 API，8 个平台）
 *   2. tophub.today（爬首页聚合页，一次拿多平台）
 *   3. vvhan API api.vvhan.com/api/hotlist/all（兜底）
 *
 * 输出 JSON 到 stdout：{fetched_at, platforms: [{name, source, items: [{rank, title, hot, url}]}]}
 * 日志走 stderr。零第三方依赖。
 */

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

// 平台映射：zhiwei_id（知微）/ tophub 名（tophub.today 聚合页上的板块名）
const PLATFORMS = [
  { name: "微博", zhiwei: "weibo", tophub: "微博" },
  { name: "抖音", zhiwei: "douyin", tophub: "抖音" },
  { name: "哔哩哔哩", zhiwei: "bilibili", tophub: "哔哩哔哩" },
  { name: "今日头条", zhiwei: "toutiao", tophub: "今日头条" },
  { name: "百度热点", zhiwei: "baidu", tophub: "百度热点" },
  { name: "知乎热榜", zhiwei: "zhihu", tophub: "知乎热榜" },
  { name: "小红书", zhiwei: "little-red-book", tophub: null },
  { name: "快手", zhiwei: "kuaishou", tophub: null },
  { name: "虎扑", zhiwei: null, tophub: "虎扑" },
  { name: "豆瓣小组", zhiwei: null, tophub: "豆瓣小组" },
  { name: "澎湃新闻", zhiwei: null, tophub: "澎湃新闻" },
];

function err(msg) {
  process.stderr.write(`[fetch-hotlist] ${msg}\n`);
}

async function fetchJson(url, headers = {}) {
  const resp = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

async function fetchText(url, headers = {}) {
  const resp = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.text();
}

// --- 源 1：知微数据 ---
async function fromZhiwei(zhiweiId, cnt = 10) {
  const url = `https://trends.zhiweidata.com/hotSearchTrend/search/longTimeInListSearch?type=${zhiweiId}&sortType=realTime`;
  const data = await fetchJson(url, { Referer: "https://trends.zhiweidata.com/" });
  if (!data?.state || !Array.isArray(data.data)) throw new Error("响应格式异常");
  return data.data.slice(0, cnt).map((it, i) => ({
    rank: Number(it.rank) || i + 1,
    title: String(it.name ?? "").trim(),
    hot: it.lastCount ?? null,
    url: String(it.url ?? "").trim() || null,
  }));
}

// --- 源 2：tophub.today 聚合页（一次抓全站，按板块名过滤） ---
let tophubCache = null; // { 板块名: [{rank,title,hot}] }
async function fromTophub(tophubName, cnt = 10) {
  if (!tophubCache) {
    const html = await fetchText("https://tophub.today/");
    tophubCache = parseTophub(html);
  }
  const items = tophubCache[tophubName];
  if (!items?.length) throw new Error(`tophub 无板块 "${tophubName}"`);
  return items.slice(0, cnt);
}

function parseTophub(html) {
  const boards = {};
  // 结构：<div class="cc-cd">…<div class="cc-cd-lb"><span>板块名</span>…条目 <span class="s">排名</span><span class="t">标题</span><span class="e">热度</span>
  const boardRe = /<div class="cc-cd"[^>]*>[\s\S]*?(?=<div class="cc-cd"|<\/body>|$)/g;
  for (const block of html.matchAll(boardRe)) {
    const nameMatch = block[0].match(/<div class="cc-cd-lb"[^>]*>\s*<span[^>]*>([^<]+)<\/span>/);
    if (!nameMatch) continue;
    const boardName = nameMatch[1].trim();
    const items = [];
    // 条目可能整体包在 <a href> 里（tophub 跳转链接），有就带上；没有则 url 为 null
    const itemRe = /(?:<a[^>]*href="([^"]+)"[^>]*>)?[\s\S]*?<span class="s">(\d+)<\/span>[\s\S]*?<span class="t">([\s\S]*?)<\/span>(?:[\s\S]*?<span class="e">([\s\S]*?)<\/span>)?/g;
    for (const m of block[0].matchAll(itemRe)) {
      items.push({
        rank: Number(m[2]),
        title: m[3].replace(/<[^>]+>/g, "").trim(),
        hot: m[4] ? m[4].replace(/<[^>]+>/g, "").trim() : null,
        url: m[1] ? String(m[1]).trim() : null,
      });
    }
    if (items.length) boards[boardName] = items;
  }
  return boards;
}

// --- 源 3：vvhan 兜底 ---
let vvhanCache = null;
async function fromVvhan(platformName, cnt = 10) {
  if (!vvhanCache) {
    const data = await fetchJson("https://api.vvhan.com/api/hotlist/all");
    if (!data?.success || !Array.isArray(data.data)) throw new Error("vvhan 响应异常");
    vvhanCache = Object.fromEntries(data.data.map((p) => [p.name, p.data ?? []]));
  }
  // vvhan 的平台名与本项目命名可能不同，做宽松匹配（包含即算）
  const key = Object.keys(vvhanCache).find((k) => k.includes(platformName) || platformName.includes(k));
  if (!key) throw new Error(`vvhan 无平台 "${platformName}"`);
  return vvhanCache[key].slice(0, cnt).map((it, i) => ({
    rank: i + 1,
    title: String(it.title ?? it.name ?? "").trim(),
    hot: it.hot ?? null,
    url: String(it.url ?? it.mobil_url ?? "").trim() || null,
  }));
}

// --- 主流程：每平台独立降级 ---
async function main() {
  const results = [];
  for (const p of PLATFORMS) {
    let items = null;
    let source = null;
    for (const [srcName, fn] of [
      ["zhiwei", p.zhiwei ? () => fromZhiwei(p.zhiwei) : null],
      ["tophub", p.tophub ? () => fromTophub(p.tophub) : null],
      ["vvhan", () => fromVvhan(p.name)],
    ]) {
      if (!fn) continue;
      try {
        items = await fn();
        source = srcName;
        break;
      } catch (e) {
        err(`${p.name} 源 ${srcName} 失败: ${e.message}`);
      }
    }
    if (items?.length) {
      results.push({ name: p.name, source, items: items.filter((it) => it.title) });
    } else {
      err(`${p.name} 所有源均失败，跳过`);
    }
  }

  const payload = { fetched_at: new Date().toISOString(), platforms: results };
  process.stdout.write(JSON.stringify(payload, null, 2));
  err(`完成: ${results.length}/${PLATFORMS.length} 个平台有数据`);
}

main().catch((e) => {
  err(`致命错误: ${e.message}`);
  process.exit(1);
});

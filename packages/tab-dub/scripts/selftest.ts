/** Unit self-tests for pure logic (plan §5 mechanisms). Run: pnpm selftest */
import { buildSrt, fmtSrtTime } from '../src/lib/srt'
import { buildAss } from '../src/lib/ass'
import { exportForTranslation, importTranslation, buildTranslatePrompt, sourceLangOf, targetLangOf, TRANSLATE_PROMPT } from '../src/lib/transfer'
import { classify, speedupNeeded, maxWordsForSlot, estimateSpokenSeconds } from '../src/lib/duration'
import { applyTrim, cutKept, keptFromDuration, keptDuration, srcToOutput, outputToSrc } from '../src/lib/trim'
import { detectLang } from '../src/lib/lang'
import { DEFAULT_STYLE, type Segment } from '../src/types'

let pass = 0
let fail = 0
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    pass++
    console.log(`  ✓ ${name}`)
  } else {
    fail++
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

function seg(partial: Partial<Segment>): Segment {
  return { id: Math.random().toString(36), start: 0, end: 3, zh: '', en: '', ...partial }
}

console.log('── SRT ──')
{
  check('time format', fmtSrtTime(3672.456) === '01:01:12,456', fmtSrtTime(3672.456))
  const s = [seg({ start: 1.2, end: 4.8, zh: '你好世界', en: 'Hello world' })]
  const en = buildSrt(s, 'en')
  check('srt en contains index+timing', en.includes('1\n00:00:01,200 --> 00:00:04,800\nHello world'))
  const bi = buildSrt(s, 'bilingual')
  check('srt bilingual has en then zh', bi.includes('Hello world\n你好世界'))
}

console.log('── 翻译协议 ──')
{
  const segs = [
    seg({ zh: '第一句', en: '' }),
    seg({ zh: '第二句', en: '' }),
    seg({ zh: '第三句', en: '' }),
  ]
  const exported = exportForTranslation(segs)
  check('export has line numbers', exported === '[1] 第一句\n[2] 第二句\n[3] 第三句', exported)
  check('prompt mentions line rule', TRANSLATE_PROMPT.includes('行号'))

  // perfect paste
  const r1 = importTranslation('[1] First line\n[2] Second line\n[3] Third line', segs)
  check('perfect paste applied 3/3', r1.report.applied === 3 && r1.report.missing.length === 0)
  check('en filled', r1.segments[1].en === 'Second line')

  // tolerant: "1." style + markdown artifacts
  const r2 = importTranslation('```\n1. First line\n2、Second line\n[3] Third line\n```', segs)
  check('tolerant numbering', r2.report.applied === 3, JSON.stringify(r2.report))

  // missing line → flagged, never silent misalignment
  const r3 = importTranslation('[1] First line\n[3] Third line', segs)
  check('missing flagged', r3.report.missing.length === 1 && r3.report.missing[0] === 2)
  check('missing keeps empty en', r3.segments[1].en === '')
  check('non-missing still applied', r3.segments[2].en === 'Third line')

  // extra line ignored + reported
  const r4 = importTranslation('[1] A\n[2] B\n[3] C\n[4] D', segs)
  check('extra reported', r4.report.extra.includes(4) && r4.report.applied === 3)

  // bare positional fallback
  const r5 = importTranslation('First line\nSecond line\nThird line', segs)
  check('bare positional fallback', r5.report.applied === 3)

  // ── direction awareness: english transcript → target is CHINESE ──
  const enSegs = [
    seg({ zh: '', en: 'Hi Tim, today I show you the priority level feature.' }),
    seg({ zh: '', en: 'So let me first make a waste call.' }),
  ]
  check('source detected as en', sourceLangOf(enSegs) === 'en')
  check('target detected as zh', targetLangOf(enSegs) === 'zh')
  check('reverse prompt asks for chinese', buildTranslatePrompt('zh').includes('翻译成自然、口语化的中文'))
  check('forward prompt asks for english', buildTranslatePrompt('en').includes('翻译成自然、口语化的英文'))
  const exportedEn = exportForTranslation(enSegs, 'en')
  check('export uses en source lines', exportedEn === '[1] Hi Tim, today I show you the priority level feature.\n[2] So let me first make a waste call.', exportedEn)
  const r6 = importTranslation('[1] 你好蒂姆\n[2] 先打个电话', enSegs, 'zh')
  check('reverse import fills zh field', r6.segments[0].zh === '你好蒂姆' && r6.segments[1].zh === '先打个电话')
  check('reverse import leaves en untouched', r6.segments[0].en === 'Hi Tim, today I show you the priority level feature.')
}

console.log('── 时长检查 ──')
{
  const short = seg({ start: 0, end: 4, en: 'one two three four five six seven eight' }) // 8 words → 3.2s ≤ 4s
  const mid = seg({ start: 0, end: 3, en: 'one '.repeat(10).trim() }) // 10 words → 4s vs 3s slot → 1.33x? need=4, slot*1.25=3.75 → over
  const fit = seg({ start: 0, end: 3, en: 'one two three four five six' }) // 6 words → 2.4s ≤ 3 ok
  check('fits → ok', classify(fit) === 'ok', String(estimateSpokenSeconds(fit.en)))
  check('1.25x inside → warn', classify(seg({ start: 0, end: 3, en: 'one two three four five six seven eight' })) === 'warn') // 8w=3.2s vs 3s slot → 1.07x → warn
  const sevenHalf = seg({ start: 0, end: 2.5, en: 'one two three four five six seven eight' }) // 8w=3.2s vs 2.5 slot → 1.28 over
  check('beyond 1.25x → over', classify(sevenHalf) === 'over', `${estimateSpokenSeconds(sevenHalf.en)} vs ${sevenHalf.end - sevenHalf.start}`)
  check('speedupNeeded ≤1.25', speedupNeeded(mid) <= 1.25 || classify(mid) === 'over')
  check('maxWordsForSlot positive', maxWordsForSlot(seg({ start: 0, end: 2 })) >= 3)
}

console.log('── 裁剪级联 ──')
{
  const segs = [
    seg({ id: 'a', start: 1, end: 4, zh: 'A' }),
    seg({ id: 'b', start: 5, end: 8, zh: 'B' }),
    seg({ id: 'c', start: 12, end: 15, zh: 'C' }),
  ]
  // head trim 0-2: A becomes [0,2]? A starts at 1 <2, ends 4>2 → cross → keep left part [1,2]? overlap left = min(4,2)-1=1; right = 4-2=2 → keep right: [2, 4-2=2]?? bug check
  const head = applyTrim(segs, { start: 0, end: 2 }, 20)
  check('head trim shifts after', head.segments.find((s) => s.id === 'c')?.start === 10)
  check('head trim flags crossing A', head.segments.find((s) => s.id === 'a')?.crossTrim === true)

  // middle trim 4-10 (removes B entirely, C shifts)
  const mid = applyTrim(segs, { start: 4, end: 10 }, 20)
  check('inside removed', !mid.segments.find((s) => s.id === 'b') && mid.removed === 1)
  check('after shifted by 6', mid.segments.find((s) => s.id === 'c')?.start === 6)

  // tail trim: nothing changes
  const tail = applyTrim(segs, { start: 16, end: 20 }, 20)
  check('tail keeps all', tail.segments.length === 3 && tail.removed === 0)
}

console.log('── 真实剪切（kept 区间映射）──')
{
  const K = keptFromDuration(100)

  // middle cut [40,50)
  const k1 = cutKept(K, 40, 50)
  check('cut removes middle', keptDuration(k1) === 90)
  check('cut keeps two intervals', k1.length === 2 && k1[0].end === 40 && k1[1].start === 50)
  check('srcToOutput before cut', srcToOutput(k1, 10) === 10)
  check('srcToOutput after cut shifts', srcToOutput(k1, 60) === 50)
  check('srcToOutput inside cut clamps', srcToOutput(k1, 45) === 40)
  check('outputToSrc roundtrip after cut', outputToSrc(k1, 55) === 65)
  check('outputToSrc roundtrip before cut', outputToSrc(k1, 20) === 20)

  // head cut [0,10)
  const k2 = cutKept(K, 0, 10)
  check('head cut drops first interval part', k2.length === 1 && k2[0].start === 10 && keptDuration(k2) === 90)
  check('head cut maps src 10→0', srcToOutput(k2, 10) === 0)

  // two sequential cuts (second given in output coords, like the UI)
  const k3 = cutKept(cutKept(K, 40, 50), 0, 5) // output [0,5) = source [0,5)
  check('sequential cuts compact twice', keptDuration(k3) === 85)
  check('sequential srcToOutput', srcToOutput(k3, 60) === 45) // 60 minus cut(40-50) minus cut(0-5)
  check('sequential outputToSrc', outputToSrc(k3, 0) === 5)

  // regression: UI marks arrive in OUTPUT coords — store must convert via
  // outputToSrc BEFORE cutKept (cutting source [15,20) of the output above)
  const kStore = (() => {
    const prev = k3
    const srcStart = outputToSrc(prev, 10) // output 10
    const srcEnd = outputToSrc(prev, 15) // output 15
    return cutKept(prev, srcStart, srcEnd)
  })()
  check('output-coord region converted before cutKept', keptDuration(kStore) === 80)

  // cut spanning a whole kept interval removes it entirely
  // k1 intervals in output coords: [0,40)=src[0,40), [40,90)=src[50,100)
  const k4 = cutKept(k1, 40, 90)
  check('cut removes whole interval', k4.length === 1 && keptDuration(k4) === 40)

  // roundtrip over the whole timeline
  const k5 = cutKept(cutKept(K, 10, 20), 30, 35)
  let ok = true
  for (let o = 0; o < keptDuration(k5); o += 0.5) {
    const back = srcToOutput(k5, outputToSrc(k5, o))
    if (Math.abs(back - o) > 1e-9) { ok = false; break }
  }
  check('output↔src roundtrip across multiple cuts', ok)
}

console.log('── ASS ──')
{
  const s = [seg({ start: 0.5, end: 2.5, zh: '你好', en: 'Hello there friend' })]
  const ass = buildAss(s, { ...DEFAULT_STYLE, bilingual: true }, { width: 1920, height: 1080 }, true)
  check('ass has style header', ass.includes('[V4+ Styles]') && ass.includes('PlayResX: 1920'))
  check('ass bilingual primary+secondary', ass.includes('Hello there friend') && ass.includes('你好'))
  check('ass dialogue timing', ass.includes('0:00:00.50,0:00:02.50'))
}

console.log('── ASR 语言推断 ──')
{
  check('english transcript → en', detectLang(['Hi Tim, today I show you the priority level feature.', 'I will switch to another account.']) === 'en')
  check('chinese transcript → zh', detectLang(['大家好，今天给大家演示优先级功能。', '我需要静音。']) === 'zh')
  check('mixed zh with latin terms → zh', detectLang(['用 React 写一个组件', '部署到 Vercel 上']) === 'zh')
  check('no letters → default zh', detectLang(['123', '45.6']) === 'zh')
  check('empty list → zh', detectLang([]) === 'zh')
  check('mostly english with one cjk char → en', detectLang(['hello world', 'this is a test with 一 char']) === 'en')
}

console.log('── 项目持久化（Dexie 模拟跳过——需浏览器 IndexedDB，浏览器冒烟测试覆盖） ──')

console.log(`\n结果: ${pass} 通过, ${fail} 失败`)
process.exit(fail > 0 ? 1 : 0)

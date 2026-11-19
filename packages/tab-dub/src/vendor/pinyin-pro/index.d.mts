// ambient types for the vendored pinyin-pro ESM build (pinyin-pro@3.29.5, MIT)
declare function pinyin(text: string, options?: {
  toneType?: 'num' | 'symbol' | 'none'
  type?: 'array' | 'string' | 'all'
  v?: boolean
  nonZh?: 'spaced' | 'consecutive' | 'removed'
  [k: string]: unknown
}): any

export { pinyin }

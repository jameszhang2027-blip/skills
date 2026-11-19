/**
 * Lightweight i18n for TabDub.
 *
 * Design: dictionary keys are the ORIGINAL Chinese strings.
 *  - lang 'zh' → t(key) returns the key itself (identity)
 *  - lang 'en' → t(key) looks up EN[key], falling back to the key (Chinese)
 * This makes migration safe: a missed translation degrades to Chinese, never crashes.
 *
 * Language resolution (user requirement):
 *  1. localStorage 'tabdub-lang' (manual pick, persisted)
 *  2. navigator.language (zh* → 'zh', anything else → 'en')
 *
 * Workers cannot use this module (no localStorage / no React):
 * they receive the locale via postMessage and keep their own tiny string maps.
 */
import React, { createContext, useContext, useEffect, useState } from 'react'
import { EN } from './en'

export type Lang = 'zh' | 'en'

const LS_KEY = 'tabdub-lang'

export const APP_TITLE: Record<Lang, string> = {
  zh: 'TabDub — 浏览器里的字幕翻译配音工坊',
  en: 'TabDub — Subtitle & Dubbing Studio in Your Browser',
}

export function detectBrowserLang(): Lang {
  const saved = localStorage.getItem(LS_KEY)
  if (saved === 'zh' || saved === 'en') return saved
  const nav = typeof navigator !== 'undefined' ? navigator.language || '' : ''
  return nav.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

let currentLang: Lang = detectBrowserLang()
const listeners = new Set<() => void>()

export function getLang(): Lang {
  return currentLang
}

/** manual switch: persist + update <html lang> + document.title + notify subscribers */
export function setLang(l: Lang): void {
  currentLang = l
  localStorage.setItem(LS_KEY, l)
  applyDocumentLang(l)
  listeners.forEach((fn) => fn())
}

function applyDocumentLang(l: Lang): void {
  document.documentElement.lang = l === 'zh' ? 'zh-CN' : 'en'
  document.title = APP_TITLE[l]
}

function fmt(s: string, params?: Record<string, string | number>): string {
  if (!params) return s
  return s.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`))
}

/** non-React translation (zustand stores, plain helpers) — uses the current module language */
export function tNow(key: string, params?: Record<string, string | number>): string {
  return fmt(currentLang === 'en' ? (EN[key] ?? key) : key, params)
}

const LangContext = createContext<Lang>(currentLang)

/** current UI language as a reactive value (for fmtDur-style helpers taking a lang param) */
export function useLang(): Lang {
  return useContext(LangContext)
}

/** React hook: reactive t(). zh → key itself; en → EN dict with Chinese fallback. */
export function useT() {
  const lang = useContext(LangContext)
  return (key: string, params?: Record<string, string | number>): string =>
    fmt(lang === 'en' ? (EN[key] ?? key) : key, params)
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(currentLang)
  useEffect(() => {
    const notify = () => setLangState(currentLang)
    listeners.add(notify)
    return () => {
      listeners.delete(notify)
    }
  }, [])
  // apply <html lang> + <title> on boot and on every language change
  useEffect(() => {
    applyDocumentLang(lang)
  }, [lang])
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>
}

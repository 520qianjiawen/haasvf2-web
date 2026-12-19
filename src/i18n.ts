export type Locale = 'ja' | 'zh-CN'

const LOCALE_KEY = 'vf2-locale'
const listeners = new Set<() => void>()

function normalizeLocale(value: unknown): Locale | null {
  if (value === 'zh-CN' || value === 'zh') return 'zh-CN'
  if (value === 'ja') return 'ja'
  return null
}

function getEnvDefaultLocale(): Locale | null {
  return normalizeLocale(import.meta.env?.VITE_DEFAULT_LOCALE)
}

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh-CN'
  try {
    const param = normalizeLocale(new URLSearchParams(window.location.search).get('lang'))
    if (param) return param
    const saved = normalizeLocale(window.localStorage.getItem(LOCALE_KEY))
    if (saved) return saved
  } catch {
    /* ignore storage access errors */
  }
  return getEnvDefaultLocale() ?? 'zh-CN'
}

let currentLocale: Locale = detectInitialLocale()

function syncDocument(locale: Locale) {
  if (typeof document === 'undefined') return
  document.documentElement.lang = locale
  const desc = document.querySelector('meta[name="description"]')
  if (desc) {
    desc.setAttribute(
      'content',
      locale === 'zh-CN'
        ? '可在浏览器中体验的 Haas VF-2 立式加工中心 3D 操作模拟器，支持点动操作、G 代码编辑与切削仿真。'
        : 'ブラウザで体験できる、VF-2 立形マシニングセンタの3D操作シミュレーター。ジョグ操作からGコードの編集と切削まで。',
    )
  }
}

syncDocument(currentLocale)

export function getLocale(): Locale {
  return currentLocale
}

export function isZh(): boolean {
  return currentLocale === 'zh-CN'
}

export function setLocale(locale: Locale) {
  if (locale === currentLocale) return
  currentLocale = locale
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_KEY, locale)
    } catch {
      /* ignore storage access errors */
    }
  }
  syncDocument(locale)
  for (const fn of listeners) fn()
}

export function onLocaleChange(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function tr(ja: string, zh: string): string {
  return currentLocale === 'zh-CN' ? zh : ja
}

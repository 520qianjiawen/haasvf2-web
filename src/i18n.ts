export type Locale = 'ja' | 'zh-CN'

const LOCALE_KEY = 'vf2-locale'
const listeners = new Set<() => void>()

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'ja'
  try {
    const param = new URLSearchParams(window.location.search).get('lang')
    if (param === 'zh-CN' || param === 'zh') return 'zh-CN'
    if (param === 'ja') return 'ja'
    const saved = window.localStorage.getItem(LOCALE_KEY)
    if (saved === 'zh-CN' || saved === 'ja') return saved
  } catch {
    /* ignore storage access errors */
  }
  return 'ja'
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

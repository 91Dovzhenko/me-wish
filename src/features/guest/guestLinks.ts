// Гостевые ссылки и токен гостя (ТЗ 005-a, D-016, SPEC 7.5).
// - /w/<slug> — общая ссылка на список (D-137).
// - /b/<токен> — личная ссылка гостя. Токен создаётся в браузере при первой брони (32 случайных байта),
//   хранится в localStorage этого устройства; в базе — только sha256. Один токен на устройство, на все списки.
// - Там же — имя гостя (подставляется в форму брони, D-134) и последний открытый список
//   (кнопка «Открыть список», если личная ссылка не действует).

const TOKEN_KEY = 'me-wish:guest-token'
const NAME_KEY = 'me-wish:guest-name'
const LAST_KEY = 'me-wish:guest-last-list'

const appBase = () => `${window.location.origin}${import.meta.env.BASE_URL}`

export const guestListUrl = (slug: string) => `${appBase()}w/${slug}`
export const personalUrl = (token: string) => `${appBase()}b/${token}`

/** Адрес без https:// — для показа в поле. */
export const shortUrl = (url: string) => url.replace(/^https?:\/\//, '')

export const isGuestToken = (t: string) => /^[A-Za-z0-9_-]{43}$/.test(t)

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* приватный режим — живём без памяти */
  }
}

export function getGuestToken(): string | null {
  const t = read(TOKEN_KEY)
  return t && isGuestToken(t) ? t : null
}

/** Токен этого устройства; нет — создать (≥ 32 байта из crypto.getRandomValues, base64url — 43 символа). */
export function ensureGuestToken(): string {
  const have = getGuestToken()
  if (have) return have
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  const t = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
  write(TOKEN_KEY, t)
  return t
}

/** Личная ссылка, открытая на этом устройстве: её токен становится токеном устройства. */
export function adoptGuestToken(t: string) {
  write(TOKEN_KEY, t)
}

export const getGuestName = () => read(NAME_KEY) ?? ''
export const saveGuestName = (name: string) => write(NAME_KEY, name.trim())

export const getLastGuestList = () => read(LAST_KEY)
export const saveLastGuestList = (slug: string) => write(LAST_KEY, slug)

/** Гостевые брони перенесены в аккаунт (005-c) — токен устройства больше не нужен. */
export function forgetGuestToken() {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* не страшно */
  }
}

// «Войти» на гостевой странице (0.29): после входа — обратно на этот /w/<slug>. Вход через Google возвращает
// на главную, поэтому адрес запоминается (как отложенное приглашение 004-a) и забирается один раз.
const RETURN_KEY = 'me-wish:after-login'
const RETURN_TTL_MS = 60 * 60 * 1000

export function saveReturnAfterLogin(slug: string) {
  write(RETURN_KEY, JSON.stringify({ slug, at: Date.now() }))
}

export function takeReturnAfterLogin(): string | null {
  const raw = read(RETURN_KEY)
  if (!raw) return null
  try {
    localStorage.removeItem(RETURN_KEY)
    const v = JSON.parse(raw) as { slug?: unknown; at?: unknown }
    if (typeof v.slug !== 'string' || typeof v.at !== 'number') return null
    if (Date.now() - v.at > RETURN_TTL_MS || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.slug)) return null
    return v.slug
  } catch {
    return null
  }
}

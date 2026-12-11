import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useNavigate } from 'react-router'
import { useToast } from '../../components/Toast.tsx'
import { forgetGuestToken, getGuestToken, takeReturnAfterLogin } from '../guest/guestLinks.ts'
import { claimGuestBookings, fetchLinkLists, type LinkListSummary } from './linkApi.ts'

type Ctx = {
  /** null — ещё не загружены */
  lists: LinkListSummary[] | null
  refresh: () => Promise<void>
  /** убрать из показа сразу («Убрать из моих»), не дожидаясь ответа */
  drop: (listId: string) => void
}

const LinkListsContext = createContext<Ctx | null>(null)

/** подписанные ссылки на фото обложек живут 2 часа; держим прежнюю ссылку не дольше часа */
const PHOTO_REUSE_MS = 60 * 60 * 1000
/** при возвращении в приложение перечитываем не чаще, чем раз в 2 секунды */
const FOCUS_GAP_MS = 2000

/**
 * Списки «по ссылке» для главной и бокового меню (0.24, ТЗ 005-c). Обновляются при входе в приложение,
 * при возвращении на вкладку и после действий на экране списка. Realtime им не нужен (как гостю).
 */
export function LinkListsProvider({ children }: { children: ReactNode }) {
  const [lists, setLists] = useState<LinkListSummary[] | null>(null)
  const photoCache = useRef(new Map<string, { url: string; at: number }>())
  const seq = useRef(0)
  const lastAt = useRef(0)

  const refresh = useCallback(async () => {
    const my = ++seq.current
    lastAt.current = Date.now()
    try {
      const res = await fetchLinkLists()
      if (my !== seq.current) return
      // то же фото — та же ссылка, чтобы обложки не мигали при каждом обновлении
      const now = Date.now()
      const cache = photoCache.current
      for (const l of res) {
        for (const p of l.photos) {
          if (!p.url) continue
          const c = cache.get(p.key)
          if (c && now - c.at < PHOTO_REUSE_MS) p.url = c.url
          else cache.set(p.key, { url: p.url, at: now })
        }
      }
      setLists(res)
    } catch (e) {
      console.warn('Не удалось загрузить списки по ссылке:', e)
      if (my === seq.current) setLists((prev) => prev ?? [])
    }
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => void refresh(), 0)
    const onBack = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastAt.current < FOCUS_GAP_MS) return
      void refresh()
    }
    document.addEventListener('visibilitychange', onBack)
    window.addEventListener('focus', onBack)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('visibilitychange', onBack)
      window.removeEventListener('focus', onBack)
    }
  }, [refresh])

  const drop = useCallback((listId: string) => {
    setLists((prev) => prev?.filter((l) => l.id !== listId) ?? prev)
  }, [])

  const value = useMemo(() => ({ lists, refresh, drop }), [lists, refresh, drop])
  return <LinkListsContext.Provider value={value}>{children}</LinkListsContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLinkLists(): Ctx {
  const ctx = useContext(LinkListsContext)
  if (!ctx) throw new Error('useLinkLists вне LinkListsProvider')
  return ctx
}

/**
 * Служебное после входа (005-c), без своего вида:
 * - «Войти» на гостевой странице (0.29) — после входа обратно на /w/<slug> (дальше — по правилам SPEC 7.8);
 * - гостевые брони этого браузера переносятся в аккаунт (D-141 п. 4), токен устройства удаляется;
 *   что-то перенеслось — тост «Ваши брони перенесены в аккаунт» (0.29a).
 */
export function LinkWatcher() {
  const navigate = useNavigate()
  const toast = useToast()
  const { refresh } = useLinkLists()

  useEffect(() => {
    // сначала — вернуться на /w/<slug>: перенос сделаем уже там, в списке (тост 0.29a — на его экране)
    // адрес забирается один раз; повторный запуск эффекта (StrictMode) видит его в lastReturn
    const slug = takeReturnAfterLogin() ?? lastReturn
    if (slug) {
      lastReturn = slug
      window.setTimeout(() => {
        lastReturn = null
      }, 0)
      navigate(`/w/${slug}`, { replace: true })
      return
    }
    const token = getGuestToken()
    if (!token || claimInFlight) return
    claimInFlight = true
    claimGuestBookings(token)
      .then((n) => {
        forgetGuestToken()
        if (n > 0) {
          toast({ text: 'Ваши брони перенесены в аккаунт' })
          void refresh()
        }
      })
      .catch((e) => {
        // токен остаётся — попробуем при следующем входе в приложение
        console.warn('Не удалось перенести гостевые брони:', e)
      })
      .finally(() => {
        claimInFlight = false
      })
  }, [navigate, toast, refresh])

  return null
}

/** один перенос за раз (StrictMode и повторный монтаж раскладки не должны запускать второй) */
let claimInFlight = false
let lastReturn: string | null = null

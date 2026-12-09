import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import Avatar from '../components/Avatar.tsx'
import Dialog from '../components/Dialog.tsx'
import { CalendarIcon } from '../components/Icons.tsx'
import ListIcon from '../components/ListIcon.tsx'
import { ToastProvider, useToast } from '../components/Toast.tsx'
import BookCard from '../features/guest/BookCard.tsx'
import {
  bookWish,
  cancelBooking,
  fetchGuestPage,
  type GuestPageData,
  type GuestWish,
} from '../features/guest/guestApi.ts'
import { BookForm, DoneSheet, WishDialog, type FormState } from '../features/guest/GuestSheets.tsx'
import {
  ensureGuestToken,
  getGuestName,
  getGuestToken,
  personalUrl,
  saveGuestName,
  saveLastGuestList,
} from '../features/guest/guestLinks.ts'
import { useIsDesktop } from '../hooks/useIsDesktop.ts'
import { formatEventDate } from '../lib/format.ts'

const NET_ERROR = 'Не получилось — проверьте интернет и попробуйте ещё раз'
/** подписанные ссылки на фото живут 2 часа; держим прежнюю ссылку не дольше часа */
const PHOTO_REUSE_MS = 60 * 60 * 1000

type Load =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'error' }
  | { status: 'ready'; data: GuestPageData }

/** Гостевая страница списка /w/<slug> — 0.1–0.11, 0.1D, 0.2D, 0.5D. Без входа, без меню приложения. */
export default function GuestPage() {
  return (
    <ToastProvider>
      <GuestPageInner />
    </ToastProvider>
  )
}

function GuestPageInner() {
  const { slug = '' } = useParams()
  const location = useLocation()
  const personal = !!(location.state as { personal?: boolean } | null)?.personal
  const isDesktop = useIsDesktop()
  const toast = useToast()

  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [filter, setFilter] = useState<'all' | 'mine'>(personal ? 'mine' : 'all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [formFor, setFormFor] = useState<{ id: string; state: FormState } | null>(null)
  const [done, setDone] = useState<{ wish: GuestWish; url: string } | null>(null)
  const [cancelFor, setCancelFor] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const photoCache = useRef(new Map<string, { url: string; at: number }>())
  const seq = useRef(0)

  const fetchNow = useCallback(async () => {
    const my = ++seq.current
    try {
      const res = await fetchGuestPage(slug, getGuestToken())
      if (my !== seq.current) return
      if (res === 'unavailable') {
        setLoad({ status: 'unavailable' })
        return
      }
      // то же фото — та же ссылка, чтобы картинки не мигали при каждом обновлении
      const now = Date.now()
      const cache = photoCache.current
      for (const w of res.wishes) {
        if (!w.photo || !w.photoKey) continue
        const c = cache.get(w.photoKey)
        if (c && now - c.at < PHOTO_REUSE_MS) w.photo = c.url
        else cache.set(w.photoKey, { url: w.photo, at: now })
      }
      saveLastGuestList(res.list.slug)
      setLoad({ status: 'ready', data: res })
    } catch (e) {
      console.warn('Не удалось загрузить список:', e)
      if (my !== seq.current) return
      // уже показанный список не прячем из-за сбоя тихого обновления
      setLoad((prev) => (prev.status === 'ready' ? prev : { status: 'error' }))
    }
  }, [slug])

  useEffect(() => {
    const t = window.setTimeout(() => void fetchNow(), 0)
    return () => window.clearTimeout(t)
  }, [fetchNow])

  // возвращение на вкладку — тихо перечитать (Realtime гостям не нужен)
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchNow()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [fetchNow])

  const data = load.status === 'ready' ? load.data : null
  useEffect(() => {
    document.title = data ? `${data.list.title} — ME:WISH` : 'ME:WISH'
    return () => {
      document.title = 'ME:WISH'
    }
  }, [data])

  const wishes = data?.wishes ?? []
  const mineCount = wishes.filter((w) => w.booking?.state === 'mine').length
  const freeCount = wishes.filter((w) => w.booking?.state === 'free').length
  const showMine = filter === 'mine' && mineCount > 0
  const shown = showMine ? wishes.filter((w) => w.booking?.state === 'mine') : wishes
  const find = (id: string | null) => (id ? (wishes.find((w) => w.id === id) ?? null) : null)
  // желание пропало (купили, удалили) — карточка просто закрывается
  const openWish = find(openId)
  const formWish = formFor ? find(formFor.id) : null

  const submitBooking = async (name: string | null, anonymous: boolean) => {
    if (!formFor || !data) return
    const id = formFor.id
    const wish = find(id)
    setFormFor({ id, state: { step: 'form', sending: true, error: '' } })
    const token = ensureGuestToken()
    try {
      const res = await bookWish({ slug: data.list.slug, wishId: id, token, name, anonymous })
      if (res === 'ok') {
        if (name) saveGuestName(name)
        setFormFor(null)
        setOpenId(null)
        if (wish) setDone({ wish, url: personalUrl(token) })
      } else if (res === 'taken') {
        setFormFor({ id, state: { step: 'taken' } })
      } else if (res === 'name_required') {
        setFormFor({ id, state: { step: 'form', sending: false, error: 'Напишите имя' } })
      } else {
        // список закрыли, бронирование выключили, желание купили или удалили
        setFormFor(null)
        setOpenId(null)
        toast({ text: 'Этот подарок больше нельзя забронировать', kind: 'error' })
      }
    } catch (e) {
      console.warn('Не удалось забронировать:', e)
      setFormFor({ id, state: { step: 'form', sending: false, error: NET_ERROR } })
      return
    }
    void fetchNow()
  }

  const confirmCancel = async () => {
    if (!cancelFor) return
    const token = getGuestToken()
    if (!token) return
    setCancelling(true)
    try {
      await cancelBooking(cancelFor, token)
      setCancelFor(null)
      toast({ text: 'Бронь отменена' })
      await fetchNow()
    } catch (e) {
      console.warn('Не удалось отменить бронь:', e)
      setCancelFor(null)
      toast({ text: NET_ERROR, kind: 'error' })
    } finally {
      setCancelling(false)
    }
  }

  if (load.status === 'loading') {
    return <div className="min-h-dvh bg-bg" aria-busy="true" />
  }

  if (load.status === 'unavailable') return <Unavailable />

  if (load.status === 'error' || !data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-bg p-6 text-center">
        <h1 className="m-0 text-[22px] font-bold">Не удалось загрузить список</h1>
        <p className="m-0 text-[15px] text-text-2">Проверьте интернет и попробуйте ещё раз.</p>
        <button
          type="button"
          onClick={() => {
            setLoad({ status: 'loading' })
            void fetchNow()
          }}
          className="mt-2 h-12 cursor-pointer rounded-[16px] bg-text px-6 text-[15px] font-bold text-white"
        >
          Повторить
        </button>
      </div>
    )
  }

  const { list, owner } = data
  const otherLists = personal ? data.myLists.filter((l) => l.slug !== list.slug) : []

  return (
    <div className="min-h-dvh bg-bg">
      {isDesktop ? (
        <header className="flex h-[72px] items-center justify-between bg-surface px-10">
          <Link
            to="/"
            className="font-display text-lg font-bold tracking-[-0.02em] text-text no-underline"
          >
            ME:WISH
          </Link>
          <span className="text-[13px] text-text-2">Вишлист с бронированием подарков</span>
        </header>
      ) : null}

      <main className="mx-auto flex max-w-[1160px] flex-col gap-3 px-4 pt-[calc(env(safe-area-inset-top)+14px)] pb-10 lg:gap-5 lg:px-6 lg:pt-8 lg:pb-12">
        {!isDesktop ? (
          <header className="flex h-8 items-center justify-between px-1">
            <Link
              to="/"
              className="font-display text-[15px] font-bold tracking-[-0.02em] text-text no-underline"
            >
              ME:WISH
            </Link>
            <span className="text-xs text-text-2">Вишлист</span>
          </header>
        ) : null}

        {personal && data.list.bookingEnabled ? (
          <div className="flex items-start gap-2.5 rounded-[18px] bg-accent-2-soft px-3.5 py-3">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#4B3BC4"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className="mt-px flex-none"
            >
              <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
            </svg>
            <span className="text-[13px] leading-[1.4] text-[#2E2580]">
              Это ваша личная ссылка. Здесь видно, что вы забронировали, — можно отменить или
              выбрать другое.
            </span>
          </div>
        ) : null}

        <ListHeader data={data} isDesktop={isDesktop} />

        {otherLists.length > 0 ? (
          <p className="m-0 px-1 text-[13px] leading-[1.5] text-text-2">
            Ваши брони есть и в других списках:{' '}
            {otherLists.map((l, i) => (
              <span key={l.slug}>
                {i > 0 ? ', ' : ''}
                <Link
                  to={`/w/${l.slug}`}
                  state={{ personal: true }}
                  className="font-semibold text-accent-2-text"
                >
                  {l.title}
                </Link>
              </span>
            ))}
          </p>
        ) : null}

        {wishes.length === 0 ? (
          <div className="mt-9 flex flex-col items-center gap-2.5 px-6 text-center">
            <span className="flex size-[76px] items-center justify-center rounded-[26px] bg-surface">
              <ListIcon icon={list.icon} color={list.color} size={26} box={52} />
            </span>
            <span className="text-[19px] font-bold">Все желания уже исполнены</span>
            <span className="text-sm leading-[1.45] text-text-2">
              Загляните позже — {owner.name} может добавить новые.
            </span>
          </div>
        ) : (
          <>
            {list.bookingEnabled ? (
              <div role="tablist" aria-label="Фильтр" className="flex items-center gap-2">
                <Chip on={!showMine} onClick={() => setFilter('all')}>
                  Все · {wishes.length}
                </Chip>
                {mineCount > 0 ? (
                  <Chip on={showMine} onClick={() => setFilter('mine')}>
                    Мои брони · {mineCount}
                  </Chip>
                ) : null}
                <span className="ml-auto text-xs text-text-2 lg:text-[13px]">
                  {freeCount} свободно из {wishes.length}
                  {isDesktop ? ' · по приоритету' : ''}
                </span>
              </div>
            ) : null}
            <Masonry items={shown} onOpen={(id) => setOpenId(id)} />
          </>
        )}

        <p className="mt-2 mb-0 text-center text-xs text-[#6B6D73] lg:mt-3 lg:text-[13px]">
          Сделано в{' '}
          <Link to="/" className="font-semibold text-text">
            ME:WISH
          </Link>{' '}
          — вишлисты с бронированием
        </p>
      </main>

      {openWish && !formFor ? (
        <WishDialog
          wish={openWish}
          onClose={() => setOpenId(null)}
          onBook={() =>
            setFormFor({ id: openWish.id, state: { step: 'form', sending: false, error: '' } })
          }
          onCancel={() => setCancelFor(openWish.id)}
        />
      ) : null}

      {formFor && formWish ? (
        <BookForm
          wish={formWish}
          mode={list.anonymityMode}
          initialName={getGuestName()}
          state={formFor.state}
          onSubmit={(name, anon) => void submitBooking(name, anon)}
          onClose={() => {
            if (formFor.state.step === 'form' && formFor.state.sending) return
            const taken = formFor.state.step === 'taken'
            setFormFor(null)
            if (taken) {
              setOpenId(null)
              void fetchNow()
            }
          }}
          onBackToList={() => {
            setFormFor(null)
            setOpenId(null)
            void fetchNow()
          }}
        />
      ) : null}

      {done ? (
        <DoneSheet
          wish={done.wish}
          url={done.url}
          onClose={() => setDone(null)}
          onCopied={() => toast({ text: 'Ссылка скопирована' })}
        />
      ) : null}

      {cancelFor ? (
        <Dialog
          title="Отменить бронь?"
          body={`${find(cancelFor)?.title ?? 'Подарок'} снова станет свободным, его сможет забронировать кто-то другой.`}
          primary="Отменить бронь"
          secondary="Оставить"
          busy={cancelling}
          onPrimary={() => void confirmCancel()}
          onSecondary={() => !cancelling && setCancelFor(null)}
        />
      ) : null}
    </div>
  )
}

function ListHeader({ data, isDesktop }: { data: GuestPageData; isDesktop: boolean }) {
  const { list, owner } = data
  // имя не склоняем (D-121): аватар и имя автора стоят отдельно
  const author = (
    <div className="flex items-center gap-2 text-[13px] text-text-2 lg:text-sm">
      <Avatar name={owner.name} src={owner.avatar} size={24} />
      <span className="min-w-0 truncate">Список · {owner.name}</span>
    </div>
  )
  const date = list.eventDate ? (
    <span
      className={`inline-flex flex-none items-center gap-1.5 self-start rounded-full bg-bg font-semibold ${
        isDesktop ? 'h-10 px-3.5 text-sm' : 'h-[30px] px-2.5 text-[13px]'
      }`}
    >
      <CalendarIcon size={isDesktop ? 16 : 14} />
      {formatEventDate(list.eventDate)}
    </span>
  ) : null

  if (isDesktop) {
    return (
      <section className="flex items-start gap-5 rounded-[28px] bg-surface p-6">
        <ListIcon icon={list.icon} color={list.color} size={28} box={64} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {author}
          <h1 className="m-0 font-display text-[32px] font-semibold tracking-[-0.03em] [overflow-wrap:anywhere]">
            {list.title}
          </h1>
          {list.description ? (
            <p className="m-0 max-w-[640px] text-[15px] leading-[1.45] text-text-2">
              {list.description}
            </p>
          ) : null}
        </div>
        {date}
      </section>
    )
  }
  return (
    <section className="flex flex-col gap-2.5 rounded-[24px] bg-surface p-4">
      {author}
      <div className="flex items-center gap-2.5">
        <ListIcon icon={list.icon} color={list.color} size={18} box={36} />
        <h1 className="m-0 min-w-0 font-display text-2xl font-semibold tracking-[-0.03em] [overflow-wrap:anywhere]">
          {list.title}
        </h1>
      </div>
      {list.description ? (
        <p className="m-0 text-sm leading-[1.45] text-text-2">{list.description}</p>
      ) : null}
      {date}
    </section>
  )
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={`h-10 cursor-pointer rounded-full px-3.5 text-sm font-semibold whitespace-nowrap lg:px-4 ${
        on ? 'bg-text text-white' : 'bg-surface text-text'
      }`}
    >
      {children}
    </button>
  )
}

/**
 * Сетка «как в Pinterest» (D-136): колонки; 1-я карточка — в 1-ю колонку, 2-я — во 2-ю…;
 * каждая стоит вплотную под предыдущей в своей колонке. 2 колонки на телефоне, на компьютере — по ширине.
 */
function Masonry({ items, onOpen }: { items: GuestWish[]; onOpen: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [cols, setCols] = useState(2)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const calc = () => {
      const w = el.clientWidth
      const gap = w >= 900 ? 14 : 10
      setCols(Math.min(6, Math.max(2, Math.floor((w + gap) / (180 + gap)))))
    }
    calc()
    const ro = new ResizeObserver(calc)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const columns = Array.from({ length: cols }, (_, k) => items.filter((_, i) => i % cols === k))
  return (
    <div ref={ref} className="flex items-start gap-2.5 min-[900px]:gap-3.5">
      {columns.map((col, k) => (
        <div key={k} className="flex min-w-0 flex-1 flex-col gap-2.5 min-[900px]:gap-3.5">
          {col.map((w) => (
            <BookCard key={w.id} wish={w} onOpen={() => onOpen(w.id)} />
          ))}
        </div>
      ))}
    </div>
  )
}

/** Список недоступен — 0.11: доступ выключен, список удалён, адрес неверный — одинаково. */
export function Unavailable({
  title = 'Список недоступен',
  text = 'Возможно, владелец закрыл доступ или ссылка устарела. Попросите прислать её ещё раз.',
  action,
}: {
  title?: string
  text?: string
  action?: React.ReactNode
}) {
  useEffect(() => {
    document.title = 'ME:WISH'
  }, [])
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-bg p-6 text-center">
      <span className="flex size-[84px] items-center justify-center rounded-[28px] bg-surface text-accent-2-deep">
        <svg
          width="36"
          height="36"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      </span>
      <h1 className="m-0 text-[22px] font-bold">{title}</h1>
      <p className="m-0 max-w-[290px] text-[15px] leading-[1.45] text-text-2">{text}</p>
      {action}
      <p className="mt-[18px] mb-0 text-xs text-[#6B6D73]">ME:WISH — вишлисты с бронированием</p>
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import Avatar from '../components/Avatar.tsx'
import Dialog from '../components/Dialog.tsx'
import { BackIcon, CalendarIcon, LinkIcon, MoreIcon, TrashIcon } from '../components/Icons.tsx'
import ListIcon from '../components/ListIcon.tsx'
import Masonry from '../components/Masonry.tsx'
import { MenuItem, MenuPanel, useDismiss } from '../components/Menu.tsx'
import { SkeletonBlock } from '../components/Skeleton.tsx'
import { useToast } from '../components/Toast.tsx'
import { useAppData } from '../data/AppData.tsx'
import BookCard from '../features/guest/BookCard.tsx'
import { BookForm, Modal, WishDialog, type FormState } from '../features/guest/GuestSheets.tsx'
import { guestListUrl } from '../features/guest/guestLinks.ts'
import { useLinkLists } from '../features/links/LinkLists.tsx'
import {
  fetchLinkPage,
  linkBook,
  linkCancel,
  unfollowLinkList,
  type LinkPageData,
} from '../features/links/linkApi.ts'
import { copyText } from '../features/members/inviteLinks.ts'
import { useIsDesktop } from '../hooks/useIsDesktop.ts'
import { formatEventDate } from '../lib/format.ts'
import { AVATAR_BUCKET, usePhotoUrls } from '../lib/photos.ts'

const NET_ERROR = 'Не получилось — проверьте интернет и попробуйте ещё раз'
/** подписанные ссылки на фото живут 2 часа; держим прежнюю ссылку не дольше часа */
const PHOTO_REUSE_MS = 60 * 60 * 1000

type Load =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'closed'; ownerName: string }
  | { status: 'ready'; data: LinkPageData }

/**
 * Список, открытый по ссылке /w/ вошедшим (ТЗ 005-c, SPEC 7.8): 0.25–0.28a; компьютер — как 0.1D внутри приложения.
 * Человек не участник: видит то же, что гость (только активные желания, имена броней по правилам гостя),
 * бронирует от имени профиля, бронь — в аккаунте. Обновление — при возвращении в приложение и после действий.
 */
export default function LinkListPage() {
  const { listId = '' } = useParams()
  const navigate = useNavigate()
  const isDesktop = useIsDesktop()
  const toast = useToast()
  const app = useAppData()
  const linkLists = useLinkLists()

  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [filter, setFilter] = useState<'all' | 'mine'>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [formFor, setFormFor] = useState<{ id: string; state: FormState } | null>(null)
  const [cancelFor, setCancelFor] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [askRemove, setAskRemove] = useState(false)
  const [removing, setRemoving] = useState(false)
  const photoCache = useRef(new Map<string, { url: string; at: number }>())
  const seq = useRef(0)
  const { refresh: refreshLinkLists } = linkLists

  const fetchNow = useCallback(async () => {
    const my = ++seq.current
    try {
      const res = await fetchLinkPage(listId)
      if (my !== seq.current) return
      if (res.status === 'member') {
        // тем временем стал участником — обычный экран списка
        navigate(`/l/${res.listId}`, { replace: true })
        return
      }
      if (res.status === 'gone') {
        // убрал из моих (на другом устройстве) или адрес чужой — на главную
        navigate('/', { replace: true })
        return
      }
      if (res.status === 'closed') {
        setLoad({ status: 'closed', ownerName: res.ownerName })
        void refreshLinkLists()
        return
      }
      const now = Date.now()
      const cache = photoCache.current
      for (const w of res.data.wishes) {
        if (!w.photo || !w.photoKey) continue
        const c = cache.get(w.photoKey)
        if (c && now - c.at < PHOTO_REUSE_MS) w.photo = c.url
        else cache.set(w.photoKey, { url: w.photo, at: now })
      }
      setLoad({ status: 'ready', data: res.data })
    } catch (e) {
      console.warn('Не удалось загрузить список:', e)
      if (my !== seq.current) return
      setLoad((prev) => (prev.status === 'ready' ? prev : { status: 'error' }))
    }
  }, [listId, navigate, refreshLinkLists])

  useEffect(() => {
    const t = window.setTimeout(() => {
      setLoad({ status: 'loading' })
      setFilter('all')
      setOpenId(null)
      setFormFor(null)
      void fetchNow()
    }, 0)
    return () => window.clearTimeout(t)
  }, [fetchNow])

  // возвращение в приложение — тихо перечитать (Realtime здесь не нужен, как гостю)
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

  // «От имени»: имя и аватар из профиля (0.27)
  const profile = app.status === 'ready' ? app.profile : null
  const avatarUrls = usePhotoUrls([profile?.avatarPath], AVATAR_BUCKET)
  const from = profile
    ? {
        name: profile.displayName,
        avatar: profile.avatarPath ? (avatarUrls[profile.avatarPath] ?? null) : profile.avatarUrl,
      }
    : null

  const wishes = data?.wishes ?? []
  const mineCount = wishes.filter((w) => w.booking?.state === 'mine').length
  const freeCount = wishes.filter((w) => w.booking?.state === 'free').length
  const showMine = filter === 'mine' && mineCount > 0
  const shown = showMine ? wishes.filter((w) => w.booking?.state === 'mine') : wishes
  const find = (id: string | null) => (id ? (wishes.find((w) => w.id === id) ?? null) : null)
  const openWish = find(openId)
  const formWish = formFor ? find(formFor.id) : null

  const submitBooking = async (anonymous: boolean) => {
    if (!formFor || !data) return
    const id = formFor.id
    setFormFor({ id, state: { step: 'form', sending: true, error: '' } })
    try {
      const res = await linkBook(data.list.id, id, anonymous)
      if (res === 'ok') {
        setFormFor(null)
        setOpenId(null)
        toast({ text: 'Забронировано — бронь в вашем аккаунте' })
      } else if (res === 'taken') {
        setFormFor({ id, state: { step: 'taken' } })
      } else {
        // доступ закрыли, бронирование выключили, желание купили или удалили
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
    setCancelling(true)
    try {
      await linkCancel(cancelFor)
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

  const confirmRemove = async () => {
    if (!profile) return
    setRemoving(true)
    try {
      await unfollowLinkList(listId, profile.id)
      linkLists.drop(listId)
      setAskRemove(false)
      toast({ text: 'Список убран' })
      navigate('/', { replace: true })
    } catch (e) {
      console.warn('Не удалось убрать список:', e)
      setAskRemove(false)
      toast({ text: NET_ERROR, kind: 'error' })
    } finally {
      setRemoving(false)
    }
  }

  const copyLink = async () => {
    if (!data) return
    const ok = await copyText(guestListUrl(data.list.slug))
    toast(
      ok ? { text: 'Ссылка скопирована' } : { text: 'Не получилось скопировать', kind: 'error' },
    )
  }

  if (load.status === 'loading') return <LoadingView />

  if (load.status === 'closed') return <ClosedView ownerName={load.ownerName} />

  if (load.status === 'error' || !data) {
    return (
      <main className="flex min-h-[70dvh] flex-col items-center justify-center gap-3 p-6 text-center">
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
      </main>
    )
  }

  const { list, owner } = data
  const menu = (
    <LinkMenu
      title={list.title}
      ownerName={owner.name}
      onCopy={() => void copyLink()}
      onRemove={() => setAskRemove(true)}
    />
  )

  return (
    <>
      <main className="flex flex-col gap-3 px-4 pt-[calc(env(safe-area-inset-top)+10px)] pb-10 lg:gap-[18px] lg:px-8 lg:pt-9 lg:pb-12">
        {/* Телефон: назад и «•••» */}
        <header className="flex items-center justify-between lg:hidden">
          <Link
            to="/"
            aria-label="Назад"
            className="flex size-11 items-center justify-center rounded-full bg-surface"
          >
            <BackIcon size={20} />
          </Link>
          {menu}
        </header>

        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2 px-1 lg:px-0">
            <div className="flex min-w-0 items-center gap-2.5 lg:gap-3">
              <span className="lg:hidden">
                <ListIcon icon={list.icon} color={list.color} size={17} box={32} />
              </span>
              <span className="hidden lg:inline-flex">
                <ListIcon icon={list.icon} color={list.color} size={20} box={40} />
              </span>
              <h1 className="m-0 min-w-0 truncate font-display text-2xl font-semibold tracking-[-0.03em] lg:text-[30px]">
                {list.title}
              </h1>
              <div className="hidden flex-none lg:block">{menu}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* имя не склоняем (D-121): аватар и имя автора стоят отдельно */}
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] text-text-2 lg:text-sm">
                <Avatar name={owner.name} src={owner.avatar} size={22} />
                <span className="truncate">Список · {owner.name}</span>
              </span>
              <span className="inline-flex items-center gap-[5px] rounded-full bg-accent-2-soft px-2.5 py-1 text-xs font-semibold text-accent-2-text">
                <LinkIcon size={12} />
                Вы открыли по ссылке
              </span>
            </div>
            {list.description ? (
              <p className="m-0 text-sm leading-[1.45] text-text-2 lg:max-w-[640px] lg:text-[15px]">
                {list.description}
              </p>
            ) : null}
            {list.eventDate ? (
              <span className="inline-flex h-[30px] items-center gap-1.5 self-start rounded-full bg-surface px-2.5 text-[13px] font-semibold lg:h-9 lg:px-3 lg:text-sm">
                <CalendarIcon size={14} />
                {formatEventDate(list.eventDate)}
              </span>
            ) : null}
          </div>
        </div>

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
            <Masonry
              items={shown}
              keyOf={(w) => w.id}
              render={(w) => <BookCard wish={w} onOpen={() => setOpenId(w.id)} />}
            />
          </>
        )}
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

      {formFor && formWish && from ? (
        <BookForm
          wish={formWish}
          mode={list.anonymityMode}
          initialName=""
          from={from}
          state={formFor.state}
          onSubmit={(_name, anon) => void submitBooking(anon)}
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

      {askRemove ? (
        <Dialog
          title={`Убрать «${list.title}» из ваших списков?`}
          body={
            mineCount > 0
              ? `${mineCount === 1 ? 'Ваша бронь' : 'Ваши брони'} в этом списке ${
                  mineCount === 1 ? 'сохранится' : 'сохранятся'
                }. Вернуть список можно, снова открыв ссылку.`
              : 'Вернуть список можно, снова открыв ссылку.'
          }
          primary="Убрать"
          secondary="Отмена"
          danger
          busy={removing}
          onPrimary={() => void confirmRemove()}
          onSecondary={() => !removing && setAskRemove(false)}
        />
      ) : null}
    </>
  )
}

/** «•••» списка «по ссылке» — 0.28: телефон — шторка с подписью, компьютер — меню под кнопкой. */
function LinkMenu({
  title,
  ownerName,
  onCopy,
  onRemove,
}: {
  title: string
  ownerName: string
  onCopy: () => void
  onRemove: () => void
}) {
  const isDesktop = useIsDesktop()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  useDismiss(rootRef, open && isDesktop, () => setOpen(false))

  const pick = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }
  const items = (
    <>
      <MenuItem
        icon={<LinkIcon size={18} strokeWidth={1.8} className="flex-none" />}
        onClick={pick(onCopy)}
      >
        Скопировать ссылку на список
      </MenuItem>
      <MenuItem
        danger
        icon={<TrashIcon size={18} className="flex-none" />}
        onClick={pick(onRemove)}
      >
        Убрать из моих
      </MenuItem>
    </>
  )

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label="Меню списка"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex size-11 cursor-pointer items-center justify-center rounded-full transition-colors ${
          open ? 'bg-accent-2-soft lg:bg-accent-2-soft' : 'bg-surface hover:bg-[#fafaf7]'
        }`}
      >
        <MoreIcon size={20} />
      </button>
      {open && isDesktop ? (
        <MenuPanel label="Меню списка" className="absolute top-[52px] left-0 z-30 w-[270px]">
          {items}
        </MenuPanel>
      ) : null}
      {open && !isDesktop ? (
        <Modal label="Меню списка" width={400} onClose={() => setOpen(false)}>
          <div
            role="menu"
            aria-label="Меню списка"
            className="flex flex-col gap-1 px-3 pt-[22px] pb-[calc(env(safe-area-inset-bottom)+30px)] [&_[role=menuitem]]:h-14 [&_[role=menuitem]]:gap-3.5 [&_[role=menuitem]]:rounded-2xl [&_[role=menuitem]]:text-base [&_[role=menuitem]]:font-semibold"
          >
            <span className="px-3 pt-1 pb-2 text-[13px] text-text-2">
              {title} · Список · {ownerName}
            </span>
            {items}
          </div>
        </Modal>
      ) : null}
    </div>
  )
}

/** Владелец закрыл доступ или удалил список — 0.25a. */
function ClosedView({ ownerName }: { ownerName: string }) {
  return (
    <main className="flex flex-col px-4 pt-[calc(env(safe-area-inset-top)+10px)] pb-10 lg:px-8 lg:pt-9">
      <Link
        to="/"
        aria-label="Назад"
        className="flex size-11 items-center justify-center rounded-full bg-surface lg:hidden"
      >
        <BackIcon size={20} />
      </Link>
      <div className="mt-[120px] flex flex-col items-center gap-3 px-2 text-center lg:mt-[140px]">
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
        <h1 className="m-0 text-[22px] font-bold">{ownerName} закрыл доступ к списку</h1>
        <p className="m-0 max-w-[300px] text-[15px] leading-[1.45] text-text-2">
          Список убран из «Со мной поделились». Ваши брони в нём сохранились — если доступ откроют
          снова, всё вернётся.
        </p>
        <Link
          to="/"
          replace
          className="mt-2 flex h-[52px] items-center justify-center rounded-[18px] bg-text px-7 text-base font-bold text-white no-underline"
        >
          На главную
        </Link>
      </div>
    </main>
  )
}

function LoadingView() {
  return (
    <main
      aria-busy="true"
      className="flex flex-col gap-3 px-4 pt-[calc(env(safe-area-inset-top)+10px)] lg:gap-[18px] lg:px-8 lg:pt-9"
    >
      <div className="flex justify-between lg:hidden">
        <SkeletonBlock className="size-11 rounded-full" />
        <SkeletonBlock className="size-11 rounded-full" />
      </div>
      <SkeletonBlock className="h-8 w-56 rounded-[10px]" />
      <SkeletonBlock className="h-5 w-72 rounded-[8px]" />
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <SkeletonBlock key={i} className="aspect-[3/4] rounded-[20px]" />
        ))}
      </div>
    </main>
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

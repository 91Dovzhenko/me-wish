import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import Avatar from '../components/Avatar.tsx'
import AvatarStack from '../components/AvatarStack.tsx'
import Button from '../components/Button.tsx'
import {
  BackIcon,
  CheckIcon,
  EditIcon,
  MoreIcon,
  PlusIcon,
  SortIcon,
  TrashIcon,
} from '../components/Icons.tsx'
import ListIcon from '../components/ListIcon.tsx'
import {
  MenuDivider,
  MenuItem,
  MenuItemDisabled,
  MenuPanel,
  useDismiss,
} from '../components/Menu.tsx'
import { SkeletonBlock } from '../components/Skeleton.tsx'
import { isDone, useAppData, type ListSummary, type WishItem } from '../data/AppData.tsx'
import Masonry from '../components/Masonry.tsx'
import WishCard from '../components/WishCard.tsx'
import { useListActions } from '../features/lists/ListActions.tsx'
import { SORT_OPTIONS, sortItems, useListSort, type SortKey } from '../features/wishes/sort.ts'
import { bookingWho } from '../features/wishes/booking.ts'
import { useWishActions } from '../features/wishes/WishActions.tsx'
import { ShareIcon } from '../features/lists/ShareWindow.tsx'
import WishSheet from '../features/wishes/WishSheet.tsx'
import { countSum, formatRub } from '../lib/format.ts'
import { AVATAR_BUCKET, usePhotoUrls } from '../lib/photos.ts'
import NotFoundPage from './NotFoundPage.tsx'

// Экран списка: Mobile-List / Mobile-List-Compact / Mobile-List-Empty / Mobile-List-Loading,
// Desktop-List / Desktop-List-Empty / Desktop-List-Loading. Меню «•••» — Mobile-List-Menu(-Last), Desktop-List-Menu.
// Сетка карточек — WishCard / Spec-Cards; сортировка — Mobile-List-Sort / Desktop-List-Sort;
// «Исполнено» — Mobile-List-DoneGroup / Mobile-List-AllDone. Открытая карточка — /l/<список>/w/<item> (WishSheet).

export default function ListPage() {
  const { listId, '*': rest } = useParams()
  const data = useAppData()
  // /l/<id> — список, /l/<id>/w/<item> — список и поверх него карточка; другое — «не найдено»
  const itemMatch = rest ? /^w\/([^/]+)\/?$/.exec(rest) : null

  if (data.status === 'error') {
    return (
      <main className="flex min-h-dvh flex-col items-start gap-3 px-5 pt-[calc(env(safe-area-inset-top)+16px)] lg:min-h-0 lg:px-8 lg:pt-9">
        <BackButton />
        <p role="alert" className="m-0 text-sm font-medium text-danger">
          Не получилось загрузить список. Проверьте интернет.
        </p>
        <Button variant="dark" onClick={data.reload}>
          Попробовать ещё раз
        </Button>
      </main>
    )
  }

  if (rest && !itemMatch) return <NotFoundPage />
  if (data.status === 'loading') return <ListLoading />

  const list = data.lists.find((l) => l.id === listId)
  // Чужой, удалённый или несуществующий список база не отдаёт
  if (!list) return <NotFoundPage />

  return (
    <ListView
      key={list.id}
      list={list}
      allItems={data.items}
      isLast={list.myRole === 'editor' && data.editorListCount <= 1}
      itemId={itemMatch?.[1] ?? null}
    />
  )
}

function ListView({
  list,
  allItems,
  isLast,
  itemId,
}: {
  list: ListSummary
  allItems: WishItem[]
  isLast: boolean
  itemId: string | null
}) {
  const { sync } = useAppData()
  const navigate = useNavigate()
  const location = useLocation()
  const { openAdd } = useWishActions()
  const { openMembers } = useListActions()
  const add = () => openAdd({ listId: list.id })
  const canEdit = list.myRole === 'editor'
  const shared = list.members.length > 1
  const people = (
    <button
      type="button"
      onClick={() => openMembers(list)}
      className="flex h-11 flex-none cursor-pointer items-center px-0.5 lg:px-1"
    >
      <span className="lg:hidden">
        <AvatarStack people={list.members} size={28} ring="#F4F4EF" />
      </span>
      <span className="hidden lg:inline-flex">
        <AvatarStack people={list.members} size={30} ring="#F4F4EF" />
      </span>
    </button>
  )
  const [sort, setSort] = useListSort(list.id)
  const [showDone, setShowDone] = useState(true)

  // Вход в список — тихо перечитываем всё сразу (карточки, сводки, счётчики — одним снимком)
  useEffect(() => {
    sync()
  }, [list.id, sync])

  const items = allItems.filter((it) => it.listId === list.id)
  const hasItems = items.length > 0
  const active = sortItems(
    items.filter((it) => !isDone(it.status)),
    sort,
  )
  const done = sortItems(
    items.filter((it) => isDone(it.status)),
    sort,
  )

  // ─── Открытая карточка ───
  const cardItem = itemId ? allItems.find((it) => it.itemId === itemId) : undefined
  // карточку, которую уже показывали в этом списке, не меняем на «не найдено», если её перенесли или удалили
  const [seenId, setSeenId] = useState<string | null>(null)
  if (cardItem && cardItem.listId === list.id && seenId !== itemId) setSeenId(itemId)
  const closing = useRef(false)
  useEffect(() => {
    closing.current = false
  }, [itemId])
  const closeCard = () => {
    if (closing.current) return
    closing.current = true
    // открыли из сетки — назад по истории (как кнопка «Назад»); по прямой ссылке — на адрес списка
    if ((location.state as { fromList?: boolean } | null)?.fromList) navigate(-1)
    else navigate(`/l/${list.id}`, { replace: true })
  }
  const vanished = !!itemId && !cardItem && seenId === itemId
  useEffect(() => {
    // желание удалили на другом устройстве, пока карточка была открыта, — просто закрываем
    if (vanished && !closing.current) navigate(`/l/${list.id}`, { replace: true })
  }, [vanished, list.id, navigate])
  const cardNotFound =
    !!itemId && !vanished && (!cardItem || (cardItem.listId !== list.id && seenId !== itemId))
  if (cardNotFound) return <NotFoundPage />

  return (
    <>
      <main className="flex flex-col gap-3 px-4 pt-[calc(env(safe-area-inset-top)+10px)] pb-[120px] lg:gap-[18px] lg:px-8 lg:pt-9 lg:pb-12">
        {/* Телефон: назад и «•••» */}
        <header className="flex items-center justify-between lg:hidden">
          <BackButton />
          <ListMenu list={list} isLast={isLast} />
        </header>

        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-1 lg:gap-2 lg:px-0">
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
              {/* Аватары участников — нажатие открывает «Участники» (2.17 / 2.17D) */}
              {shared ? <span className="ml-auto flex-none lg:ml-0">{people}</span> : null}
              <div className="hidden flex-none lg:block">
                <ListMenu list={list} isLast={isLast} />
              </div>
            </div>
            {!canEdit ? <ViewerBadge /> : null}
            {canEdit && (list.linkAccess || list.surprise) ? (
              <div className="flex flex-wrap gap-1.5">
                {list.linkAccess ? <LinkAccessBadge list={list} /> : null}
                {list.surprise ? <SurpriseBadge /> : null}
              </div>
            ) : null}
            {list.description ? (
              <p className="m-0 text-sm text-text-2 lg:text-[15px]">{list.description}</p>
            ) : null}
            {hasItems ? (
              <ListSummaryLine
                list={list}
                booked={items.filter((it) => it.status === 'booked').length}
              />
            ) : null}
          </div>
          <div className={canEdit ? 'hidden flex-none lg:block' : 'hidden'}>
            <Button
              variant="primary"
              onClick={add}
              className="h-12 rounded-[16px] px-5 text-[15px]"
            >
              <PlusIcon size={18} strokeWidth={2.2} />
              Добавить желание
            </Button>
          </div>
        </div>

        {hasItems ? (
          <>
            <ListChips
              sort={sort}
              onSort={setSort}
              showDone={showDone}
              onToggleDone={() => setShowDone((v) => !v)}
            />
            {active.length > 0 ? (
              <WishGrid items={active} listId={list.id} label="Желания" authors={shared} />
            ) : (
              <AllDoneNote />
            )}
            {showDone && done.length > 0 ? (
              <section aria-labelledby="done-title" className="flex flex-col gap-3 lg:gap-[18px]">
                <h2
                  id="done-title"
                  className="m-0 mx-1 mt-2 text-[17px] font-bold lg:mx-0 lg:mt-2.5 lg:text-lg"
                >
                  Исполнено <span className="font-medium text-text-2">· {done.length}</span>
                </h2>
                <WishGrid items={done} listId={list.id} label="Исполнено" authors={shared} />
              </section>
            ) : null}
          </>
        ) : (
          <EmptyState list={list} onAdd={canEdit ? add : undefined} />
        )}
      </main>

      {canEdit ? <AddFab onClick={add} /> : null}

      {cardItem && !vanished ? <WishSheet item={cardItem} list={list} onClose={closeCard} /> : null}
    </>
  )
}

/** Исполнено всё — Mobile-List-AllDone. */
function AllDoneNote() {
  return (
    <div className="flex items-center gap-3 rounded-[20px] bg-done-bg p-4">
      <span className="flex size-10 flex-none items-center justify-center rounded-full bg-accent">
        <CheckIcon size={20} strokeWidth={2.6} />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-[15px] font-bold">Всё исполнено</span>
        <span className="text-[13px] text-done-text">
          Добавьте новое желание или загляните в другие списки
        </span>
      </span>
    </div>
  )
}

function BackButton() {
  return (
    <Link
      to="/"
      aria-label="Назад"
      className="flex size-11 items-center justify-center rounded-full bg-surface lg:hidden"
    >
      <BackIcon size={20} />
    </Link>
  )
}

/** Плавающая «+» телефона — добавить в этот список. */
function AddFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Добавить желание в этот список"
      onClick={onClick}
      className="fixed right-5 bottom-[calc(env(safe-area-inset-bottom)+28px)] z-10 flex size-16 cursor-pointer items-center justify-center rounded-full bg-accent text-text shadow-fab lg:hidden"
    >
      <PlusIcon size={28} />
    </button>
  )
}

/** «Активные N · сумма | Забронировано N | Исполнено N · сумма» — по этому списку (0.14). */
function ListSummaryLine({ list, booked }: { list: ListSummary; booked: number }) {
  const bar = (
    <span aria-hidden="true" className="mx-2 text-[#c9c8c2] lg:mx-2.5">
      |
    </span>
  )
  return (
    <p aria-label="Сводка списка" className="m-0 mt-0.5 text-[13px] text-text-2 lg:mt-0 lg:text-sm">
      <span className="whitespace-nowrap">
        Активные{' '}
        <b className="font-semibold text-text">{countSum(list.activeCount, list.totalPrice)}</b>
      </span>
      {booked > 0 ? (
        <>
          {bar}
          <span className="whitespace-nowrap">
            Забронировано <b className="font-semibold text-text">{booked}</b>
          </span>
        </>
      ) : null}
      {bar}
      <span className="whitespace-nowrap">
        Исполнено{' '}
        <b className="font-semibold text-text">{countSum(list.doneCount, list.doneSum)}</b>
      </span>
    </p>
  )
}

/** Чипы: сортировка (Mobile-List-Sort / Desktop-List-Sort) и переключатель «Исполненные». */
function ListChips({
  sort,
  onSort,
  showDone,
  onToggleDone,
}: {
  sort: SortKey
  onSort: (k: SortKey) => void
  showDone: boolean
  onToggleDone: () => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  useDismiss(rootRef, open, () => setOpen(false))
  const current = SORT_OPTIONS.find((o) => o.key === sort) ?? SORT_OPTIONS[0]!
  return (
    <div className="flex items-center justify-between gap-2 lg:justify-start lg:gap-2.5">
      <div ref={rootRef} className="relative">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`Сортировка: ${current.label}`}
          onClick={() => setOpen((v) => !v)}
          className={`relative z-[21] inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold whitespace-nowrap ${
            open ? 'bg-accent-2-soft' : 'bg-surface hover:bg-[#fafaf7]'
          }`}
        >
          <SortIcon size={15} />
          {current.label}
        </button>
        {open ? (
          <>
            {/* телефон: лёгкое затемнение, нажатие по нему закрывает */}
            <div
              aria-hidden="true"
              onClick={() => setOpen(false)}
              className="fade-in fixed inset-0 z-20 cursor-pointer bg-[rgba(23,24,28,0.12)] lg:hidden"
            />
            <div
              role="listbox"
              aria-label="Сортировка"
              className="pop-in absolute top-12 left-0 z-30 flex w-[250px] flex-col rounded-[20px] bg-surface p-1.5 shadow-[0_16px_40px_rgba(23,24,28,0.18)] lg:rounded-[18px] lg:shadow-[0_16px_40px_rgba(23,24,28,0.18),0_0_0_1px_var(--divider)]"
            >
              {SORT_OPTIONS.map((o) => {
                const on = o.key === sort
                return (
                  <button
                    key={o.key}
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => {
                      onSort(o.key)
                      setOpen(false)
                    }}
                    className={`flex h-[46px] cursor-pointer items-center justify-between rounded-[14px] px-3 text-left text-[15px] whitespace-nowrap lg:h-11 lg:rounded-item lg:text-sm ${
                      on ? 'bg-bg font-semibold' : 'font-normal hover:bg-bg'
                    }`}
                  >
                    {o.label}
                    {on ? <CheckIcon size={16} strokeWidth={2.4} /> : null}
                  </button>
                )
              })}
            </div>
          </>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={showDone}
        onClick={onToggleDone}
        className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-surface pr-3.5 pl-2 text-sm font-semibold whitespace-nowrap hover:bg-[#fafaf7]"
      >
        <span
          aria-hidden="true"
          className={`inline-flex size-[22px] items-center justify-center rounded-full ${
            showDone ? 'bg-accent' : 'bg-bg shadow-[inset_0_0_0_1.5px_var(--border)]'
          }`}
        >
          {showDone ? <CheckIcon size={12} strokeWidth={3} /> : null}
        </span>
        Исполненные
      </button>
    </div>
  )
}

/** «Здесь пока пусто» — Mobile-List-Empty / Desktop-List-Empty. */
/** «Вы зритель — только просмотр» (2.19). */
/** «Доступ по ссылке» под названием (0.14) — открывает «Поделиться». */
function LinkAccessBadge({ list }: { list: ListSummary }) {
  const { openShare } = useListActions()
  return (
    <button
      type="button"
      onClick={() => openShare(list)}
      className="inline-flex h-7 cursor-pointer items-center gap-1.5 self-start rounded-full bg-surface px-2.5 text-xs font-semibold text-text"
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
      </svg>
      Доступ по ссылке
    </button>
  )
}

/** «Сюрприз: имена скрыты» (0.15) — рядом с «Доступ по ссылке», только у редакторов. */
function SurpriseBadge() {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 self-start rounded-full bg-accent-2-soft px-2.5 text-xs font-semibold text-accent-2-text">
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3-5-3.5-5-1s3 1 5 1zM12 7c1.5-3 5-3.5 5-1s-3 1-5 1z" />
      </svg>
      Сюрприз: имена скрыты
    </span>
  )
}

function ViewerBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-text-2">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
      Вы зритель — только просмотр
    </span>
  )
}

function EmptyState({ list, onAdd }: { list: ListSummary; onAdd?: () => void }) {
  return (
    <div className="mt-10 flex flex-col items-center gap-3 px-5 text-center lg:mt-5 lg:rounded-[28px] lg:bg-surface lg:px-6 lg:py-14">
      <span className="flex size-[76px] items-center justify-center rounded-[26px] bg-surface lg:hidden">
        <ListIcon icon={list.icon} color={list.color} size={26} box={52} />
      </span>
      <span className="hidden lg:inline-flex">
        <ListIcon icon={list.icon} color={list.color} size={28} box={60} />
      </span>
      <span className="text-[19px] font-bold lg:text-[22px]">Здесь пока пусто</span>
      {onAdd ? (
        <>
          <span className="text-sm leading-[1.45] text-text-2 lg:text-[15px]">
            Добавьте первое желание — хватит названия.
            <br />
            Фото и ссылку можно добавить потом.
          </span>
          <Button
            variant="dark"
            onClick={onAdd}
            className="mt-1.5 h-[50px] px-5 text-[15px] lg:mt-2 lg:px-[22px]"
          >
            Добавить первое желание
          </Button>
        </>
      ) : (
        <span className="text-sm leading-[1.45] text-text-2 lg:text-[15px]">
          Когда в списке появятся желания, вы увидите их здесь.
        </span>
      )}
    </div>
  )
}

const GRID =
  'grid grid-cols-2 gap-2.5 lg:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] lg:gap-3.5'

/**
 * Сетка карточек «как в Pinterest» (D-136): телефон — 2 колонки, компьютер — по ширине; карточки стоят
 * колонками вплотную, порядок сортировки — слева направо. Нажатие открывает карточку поверх списка.
 */
function WishGrid({
  items,
  listId,
  label,
  authors,
}: {
  items: WishItem[]
  listId: string
  label: string
  /** список с несколькими участниками — мини-аватар добавившего на карточке (D-115) */
  authors?: boolean
}) {
  const urls = usePhotoUrls(items.map((w) => w.imagePath))
  const avatarUrls = usePhotoUrls(
    authors ? items.map((w) => w.addedBy?.avatarPath) : [],
    AVATAR_BUCKET,
  )
  const data = useAppData()
  const myId = data.status === 'ready' ? data.profile.id : null
  return (
    <Masonry
      label={label}
      minWidth={190}
      items={items}
      keyOf={(w) => w.itemId}
      render={(w) => (
        <Link
          to={`/l/${listId}/w/${w.itemId}`}
          state={{ fromList: true }}
          aria-label={`${w.title}, ${w.price != null ? formatRub(w.price) : 'без цены'}${
            w.status === 'booked'
              ? w.booking?.mine
                ? ', вы забронировали'
                : ', забронировано'
              : ''
          }`}
          className="block rounded-[20px] text-text no-underline transition-transform active:scale-[0.98]"
        >
          <WishCard
            title={w.title}
            price={w.price}
            photoUrl={w.imagePath ? urls[w.imagePath] : null}
            priority={w.priority}
            status={w.status}
            booking={
              w.status === 'booked' ? { mine: !!w.booking?.mine, who: bookingWho(w.booking) } : null
            }
            author={
              authors && w.addedBy ? (
                <Avatar
                  name={w.addedBy.name}
                  src={
                    w.addedBy.avatarPath
                      ? (avatarUrls[w.addedBy.avatarPath] ?? null)
                      : w.addedBy.avatarUrl
                  }
                  size={22}
                  tone={w.addedBy.userId === myId ? undefined : w.addedBy.userId}
                />
              ) : undefined
            }
          />
        </Link>
      )}
    />
  )
}

function GridSkeleton() {
  return (
    <div className={GRID} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className={`flex flex-col gap-2 rounded-[20px] bg-surface px-1.5 pt-1.5 pb-3 ${
            i === 4 ? 'hidden lg:flex' : ''
          }`}
        >
          <SkeletonBlock className="aspect-square rounded-[15px]" />
          <SkeletonBlock className="mx-1.5 h-3.5 w-[45%] rounded-[7px]" />
          <SkeletonBlock tone="soft" className="mx-1.5 h-2.5 w-[85%] rounded-[5px]" />
          <SkeletonBlock tone="soft" className="mx-1.5 h-2.5 w-[60%] rounded-[5px]" />
        </div>
      ))}
    </div>
  )
}

/** Меню «•••»: телефон — под кнопкой справа, компьютер — рядом с названием. */
function ListMenu({ list, isLast }: { list: ListSummary; isLast: boolean }) {
  const { openEdit, askDelete, openMembers, askLeave, openShare } = useListActions()
  const isEditor = list.myRole === 'editor'
  const shared = list.members.length > 1
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  useDismiss(rootRef, open, () => setOpen(false))

  const trash = <TrashIcon size={18} className="flex-none" />

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label="Меню списка"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex size-11 cursor-pointer items-center justify-center rounded-full transition-colors ${
          open ? 'bg-accent-2-soft' : 'bg-surface hover:bg-[#fafaf7]'
        }`}
      >
        <MoreIcon size={20} />
      </button>
      {open ? (
        <>
          {/* Телефон: лёгкое затемнение под меню. Оно лежит внутри rootRef и закрывает весь экран
              вместе с кнопкой «•••», поэтому useDismiss считает нажатие на него «внутренним» —
              закрываем меню нажатием на само затемнение. */}
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="fade-in fixed inset-0 z-20 cursor-pointer bg-[rgba(23,24,28,0.12)] lg:hidden"
          />
          <MenuPanel
            label="Меню списка"
            className="absolute top-[52px] right-0 z-30 w-[220px] lg:top-[52px] lg:right-auto lg:left-0 lg:w-[210px]"
          >
            {/* 2.18 — редактор; 2.20 — зритель: только «Участники» и «Выйти» */}
            {isEditor ? (
              <MenuItem
                icon={<EditIcon size={18} className="flex-none" />}
                onClick={() => {
                  setOpen(false)
                  openEdit(list)
                }}
              >
                Редактировать
              </MenuItem>
            ) : null}
            {isEditor ? (
              <MenuItem
                icon={<ShareIcon />}
                onClick={() => {
                  setOpen(false)
                  openShare(list)
                }}
              >
                Поделиться ссылкой
              </MenuItem>
            ) : null}
            <MenuItem
              icon={<PeopleIcon />}
              onClick={() => {
                setOpen(false)
                openMembers(list)
              }}
            >
              Участники
            </MenuItem>
            <MenuDivider />
            {!isEditor ? null : isLast ? (
              <MenuItemDisabled icon={trash} hint="Нельзя удалить единственный список">
                Удалить
              </MenuItemDisabled>
            ) : (
              <MenuItem
                danger
                icon={trash}
                onClick={() => {
                  setOpen(false)
                  askDelete(list)
                }}
              >
                Удалить
              </MenuItem>
            )}
            {!shared ? null : isLast ? (
              <MenuItemDisabled
                icon={<LeaveIcon disabled />}
                hint="Нельзя выйти из единственного списка"
              >
                Выйти из списка
              </MenuItemDisabled>
            ) : (
              <MenuItem
                danger
                icon={<LeaveIcon />}
                onClick={() => {
                  setOpen(false)
                  askLeave(list)
                }}
              >
                Выйти из списка
              </MenuItem>
            )}
          </MenuPanel>
        </>
      ) : null}
    </div>
  )
}

function PeopleIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M18 14a6 6 0 0 1 4 7" />
    </svg>
  )
}

function LeaveIcon({ disabled }: { disabled?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke={disabled ? '#A9AAAF' : 'currentColor'}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />
    </svg>
  )
}

/** Загрузка — Mobile-List-Loading / Desktop-List-Loading. */
function ListLoading() {
  return (
    <main
      aria-busy="true"
      aria-label="Загрузка списка"
      className="flex flex-col gap-3 px-4 pt-[calc(env(safe-area-inset-top)+10px)] pb-[120px] lg:gap-[18px] lg:px-8 lg:pt-9 lg:pb-12"
    >
      <header className="flex items-center justify-between lg:hidden">
        <BackButton />
        <SkeletonBlock tone="soft" className="size-11 rounded-full" />
      </header>
      <div className="flex flex-col gap-2 px-1 lg:px-0" aria-hidden="true">
        <div className="flex items-center gap-2.5 lg:gap-3">
          <SkeletonBlock className="size-8 rounded-[10px] lg:size-10 lg:rounded-[13px]" />
          <SkeletonBlock
            tone="line"
            className="h-6 w-[180px] rounded-[9px] lg:h-[30px] lg:w-[240px]"
          />
        </div>
        <SkeletonBlock tone="line" className="h-3.5 w-[260px] max-w-full rounded-[7px]" />
        <SkeletonBlock tone="line-2" className="h-3.5 w-[320px] max-w-full rounded-[7px]" />
      </div>
      <div className="hidden gap-2.5 lg:flex" aria-hidden="true">
        <SkeletonBlock tone="line" className="h-10 w-[150px] rounded-full" />
        <SkeletonBlock tone="line" className="h-10 w-[150px] rounded-full" />
      </div>
      <GridSkeleton />
    </main>
  )
}

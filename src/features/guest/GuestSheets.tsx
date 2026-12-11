import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import Avatar from '../../components/Avatar.tsx'
import Hearts from '../../components/Hearts.tsx'
import { CheckIcon, CloseIcon, ExternalIcon } from '../../components/Icons.tsx'
import { LockIcon, PhotoSquare } from '../../components/WishCard.tsx'
import type { AnonymityMode } from '../../data/AppData.tsx'
import { useIsDesktop } from '../../hooks/useIsDesktop.ts'
import { formatRub } from '../../lib/format.ts'
import { priorityLabel } from '../../lib/priority.ts'
import { copyText } from '../members/inviteLinks.ts'
import { bookedName, type GuestWish } from './guestApi.ts'
import { shortUrl } from './guestLinks.ts'

/** Телефон — шторка снизу с ручкой, компьютер — окно по центру. Esc и нажатие на фон закрывают. */
export function Modal({
  label,
  onClose,
  width,
  children,
  className = '',
}: {
  label: string
  onClose: () => void
  width: number
  children: ReactNode
  className?: string
}) {
  const isDesktop = useIsDesktop()
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])

  return createPortal(
    <div className="fixed inset-0 z-50">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fade-in absolute inset-0 bg-[rgba(23,24,28,0.4)] lg:bg-[rgba(23,24,28,0.4)]"
      />
      {isDesktop ? (
        <section
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className={`pop-in absolute top-[min(120px,8dvh)] left-1/2 max-h-[calc(100dvh-80px)] max-w-[calc(100%-48px)] -translate-x-1/2 overflow-y-auto rounded-[32px] bg-surface shadow-[0_30px_80px_rgba(23,24,28,0.3)] ${className}`}
          style={{ width }}
        >
          {children}
        </section>
      ) : (
        <section
          role="dialog"
          aria-modal="true"
          aria-label={label}
          className={`sheet-up absolute inset-x-0 bottom-0 mx-auto flex max-h-[calc(100dvh-48px)] max-w-[560px] flex-col overflow-hidden rounded-t-[28px] bg-surface ${className}`}
        >
          <div
            aria-hidden="true"
            className="absolute top-2.5 left-1/2 z-[2] h-[5px] w-10 -translate-x-1/2 rounded-full bg-border-strong"
          />
          {children}
        </section>
      )}
    </div>,
    document.body,
  )
}

const ShopLink = ({ href, wide }: { href: string; wide?: boolean }) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    className={`flex h-14 items-center justify-center gap-1.5 rounded-[18px] border-[1.5px] border-border px-4 text-[15px] font-bold whitespace-nowrap text-text no-underline hover:bg-[#fafaf7] ${
      wide ? 'flex-1' : 'flex-none'
    }`}
  >
    {wide ? 'Посмотреть в магазине' : 'В магазин'}
    <ExternalIcon size={16} />
  </a>
)

/**
 * Открытая карточка у гостя — 0.2 (свободна), 0.3 (занята), 0.4 (моя), 0.2D на компьютере.
 * Фото, название, цена, приоритет текстом, описание; внизу — действие по состоянию.
 */
export function WishDialog({
  wish,
  onClose,
  onBook,
  onCancel,
}: {
  wish: GuestWish
  onClose: () => void
  onBook: () => void
  onCancel: () => void
}) {
  const isDesktop = useIsDesktop()
  const b = wish.booking
  const state = b?.state ?? null
  const shop = wish.sourceUrl

  const status =
    state === 'booked' && b ? (
      <div className="flex items-center gap-2.5 rounded-2xl bg-bg px-3.5 py-3">
        <LockIcon size={18} className="flex-none text-text-2" />
        <span className="flex flex-col gap-0.5">
          <span className="text-[15px] font-bold">
            {bookedName(b) ? `Забронировано · ${bookedName(b)}` : 'Забронировано'}
          </span>
          <span className="text-[13px] text-text-2">Выберите другой подарок</span>
        </span>
      </div>
    ) : state === 'mine' ? (
      <div className="flex items-center gap-2.5 rounded-2xl bg-done-bg px-3.5 py-3">
        <span className="flex size-6 flex-none items-center justify-center rounded-full bg-accent">
          <CheckIcon size={13} strokeWidth={3} />
        </span>
        <span className="text-[15px] font-bold">Вы забронировали этот подарок</span>
      </div>
    ) : null

  const main =
    state === 'free' ? (
      <button
        type="button"
        onClick={onBook}
        className="flex h-14 flex-1 cursor-pointer items-center justify-center rounded-[18px] bg-accent text-[17px] font-bold hover:brightness-[0.97]"
      >
        Забронировать
      </button>
    ) : state === 'booked' ? (
      <button
        type="button"
        disabled
        className="h-14 flex-1 rounded-[18px] bg-divider text-[17px] font-bold text-[#6B6D73]"
      >
        Забронировать
      </button>
    ) : state === 'mine' ? (
      <button
        type="button"
        onClick={onCancel}
        className="h-14 flex-1 cursor-pointer rounded-[18px] border-[1.5px] border-border bg-surface text-[17px] font-bold hover:bg-[#fafaf7]"
      >
        Отменить бронь
      </button>
    ) : null

  const actions =
    main || shop ? (
      <div className="flex gap-2.5">
        {main}
        {shop ? <ShopLink href={shop} wide={!main} /> : null}
      </div>
    ) : null

  const info = (
    <>
      <h2
        className={`m-0 leading-[1.28] font-bold [overflow-wrap:anywhere] ${isDesktop ? 'text-2xl' : 'text-xl'}`}
      >
        {wish.title}
      </h2>
      <div className="flex items-center justify-between gap-3">
        <span
          className={`font-display font-semibold tracking-[-0.03em] whitespace-nowrap ${
            isDesktop ? 'text-[28px]' : 'text-[22px]'
          } ${wish.price == null ? 'text-[#6b6d73]' : ''}`}
        >
          {wish.price != null ? formatRub(wish.price) : 'Без цены'}
        </span>
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
          <Hearts level={wish.priority} size={14} gap={0} />
          <span className="text-sm font-semibold text-accent-2-text">
            {priorityLabel(wish.priority)}
          </span>
        </span>
      </div>
      {wish.description ? (
        <p className="m-0 text-[15px] leading-[1.5] whitespace-pre-line [overflow-wrap:anywhere]">
          {wish.description}
        </p>
      ) : null}
    </>
  )

  const close = (
    <button
      type="button"
      aria-label="Закрыть"
      onClick={onClose}
      className="flex size-11 flex-none cursor-pointer items-center justify-center rounded-full bg-bg"
    >
      <CloseIcon size={16} />
    </button>
  )

  if (isDesktop) {
    return (
      <Modal label="Желание" onClose={onClose} width={840} className="flex gap-7 p-7">
        <div className="w-[380px] flex-none">
          <PhotoSquare
            url={wish.photo}
            alt={wish.title}
            dim={state === 'booked'}
            radius={24}
            iconSize={64}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3.5">
          <div className="-mb-2.5 flex justify-end">{close}</div>
          {info}
          <div className="mt-auto flex flex-col gap-2.5 pt-2">
            {status}
            {actions}
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal label="Желание" onClose={onClose} width={0} className="min-h-[60dvh]">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 pt-6 pb-4">
        <div className="relative w-full max-w-[270px] self-center">
          <PhotoSquare
            url={wish.photo}
            alt={wish.title}
            dim={state === 'booked'}
            radius={24}
            iconSize={56}
          />
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="absolute top-[-8px] left-[-30px] flex size-11 cursor-pointer items-center justify-center rounded-full bg-surface shadow-[0_1px_4px_rgba(23,24,28,0.14)] max-[360px]:left-[-14px]"
          >
            <CloseIcon size={16} />
          </button>
        </div>
        {info}
      </div>
      {status || actions ? (
        <div className="flex flex-none flex-col gap-2.5 bg-surface px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+30px)] shadow-[0_-1px_0_var(--divider)]">
          {status}
          {actions}
        </div>
      ) : null}
    </Modal>
  )
}

export type FormState = { step: 'form'; sending: boolean; error: string } | { step: 'taken' }

/** Что показываем о подарке в форме и на «Готово»: гостю — GuestWish, участнику — желание из приложения. */
export type BookTarget = Pick<GuestWish, 'title' | 'price' | 'photo'>

/**
 * Форма брони — 0.5 / 0.5D; «Это уже забронировали» — 0.7.
 * «Даритель выбирает» — имя + «Показать имя / Анонимно»; «Только с именем» — только имя;
 * «Только анонимно» — без имени. Имя подставляется с этого устройства (D-134).
 * Участник в приложении (D-129): имя — из профиля, поля имени нет (profileName).
 * Список «по ссылке» в приложении (0.27, 005-c): строка «От имени <аватар> <имя>» (from), бронь — в аккаунте.
 */
export function BookForm({
  wish,
  mode,
  initialName,
  profileName: profileNameProp,
  from,
  state,
  onSubmit,
  onClose,
  onBackToList,
}: {
  wish: BookTarget
  mode: AnonymityMode
  initialName: string
  /** бронь участника: имя из профиля, без поля ввода */
  profileName?: string
  /** бронь «по ссылке» вошедшего: от имени профиля (имя и аватар), без поля ввода */
  from?: { name: string; avatar: string | null }
  state: FormState
  onSubmit: (name: string | null, anonymous: boolean) => void
  onClose: () => void
  onBackToList: () => void
}) {
  const isDesktop = useIsDesktop()
  const profileName = from ? from.name : profileNameProp
  const [name, setName] = useState(profileName ?? initialName)
  const [anon, setAnon] = useState(mode === 'anonymous_only')
  const [nameError, setNameError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const needName = mode === 'open_only' || (mode === 'choice' && !anon)

  const submit = () => {
    if (state.step !== 'form' || state.sending) return
    if (needName && !name.trim()) {
      setNameError('Напишите имя — так другие гости поймут, кто дарит')
      inputRef.current?.focus()
      return
    }
    onSubmit(needName ? name.trim() : null, !needName)
  }

  const head = (
    <div className="flex items-center justify-between">
      <h2 className="m-0 text-[19px] font-bold lg:text-xl">Забронировать подарок</h2>
      <button
        type="button"
        aria-label="Закрыть"
        onClick={onClose}
        className="-mr-2 flex size-11 cursor-pointer items-center justify-center rounded-full bg-bg lg:mr-0"
      >
        <CloseIcon size={14} />
      </button>
    </div>
  )

  const summary = (
    <div className="flex items-center gap-3 rounded-[18px] bg-bg p-2">
      <div className="w-14 flex-none">
        <PhotoSquare url={wish.photo} alt="" radius={12} iconSize={22} />
      </div>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="line-clamp-2 text-sm leading-[1.3] font-semibold [overflow-wrap:anywhere]">
          {wish.title}
        </span>
        <span className="text-sm font-bold">
          {wish.price != null ? formatRub(wish.price) : 'Без цены'}
        </span>
      </span>
    </div>
  )

  const body =
    state.step === 'taken' ? (
      <>
        <div className="flex flex-col items-center gap-2 px-2.5 pt-2.5 pb-1 text-center">
          <span className="flex size-14 items-center justify-center rounded-full bg-[#FFF1E8] text-[#C2551B]">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v6M12 16.5h.01" />
            </svg>
          </span>
          <span className="text-lg font-bold">Это уже забронировали</span>
          <span className="text-sm leading-[1.45] text-text-2">
            Пока вы выбирали, подарок успел забронировать{' '}
            {profileName !== undefined && !from ? 'кто-то другой' : 'другой гость'}. Выберите
            что-нибудь ещё.
          </span>
        </div>
        <button
          type="button"
          onClick={onBackToList}
          className="h-14 cursor-pointer rounded-[18px] bg-text text-[17px] font-bold text-white"
        >
          К списку
        </button>
      </>
    ) : (
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="flex flex-col gap-3.5"
      >
        {from ? (
          <div className="flex items-center gap-2.5 px-0.5 py-0.5">
            <span className="text-sm text-text-2">От имени</span>
            <Avatar name={from.name} src={from.avatar} size={28} />
            <span className="min-w-0 truncate text-base font-bold">{from.name}</span>
            <span className="ml-auto flex-none text-xs text-[#6B6D73]">из профиля</span>
          </div>
        ) : null}
        {!from && profileName !== undefined && needName ? (
          <p className="m-0 mx-0.5 text-[13px] leading-[1.4] text-text-2">
            Бронь будет на имя из профиля: <b className="font-semibold text-text">{profileName}</b>
          </p>
        ) : null}
        {profileName === undefined && mode !== 'anonymous_only' && needName ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="guest-name" className="text-[13px] font-semibold text-text-2">
              Ваше имя
            </label>
            <input
              ref={inputRef}
              id="guest-name"
              type="text"
              value={name}
              maxLength={60}
              autoComplete="name"
              enterKeyHint="done"
              placeholder="Например, Бабушка Таня"
              aria-invalid={!!nameError}
              aria-describedby={nameError ? 'guest-name-error' : undefined}
              onChange={(e) => {
                setName(e.target.value)
                if (nameError && e.target.value.trim()) setNameError('')
              }}
              className={`h-[52px] rounded-[14px] border-[1.5px] px-3.5 text-base text-text outline-none focus:border-text ${
                nameError ? 'border-danger' : name ? 'border-text' : 'border-border'
              }`}
            />
            {nameError ? (
              <span id="guest-name-error" className="text-xs text-danger">
                {nameError}
              </span>
            ) : initialName && name === initialName ? (
              <span className="text-xs text-text-2">
                Запомнили с прошлой брони на этом устройстве
              </span>
            ) : null}
          </div>
        ) : null}

        {mode === 'choice' ? (
          <>
            <div
              role="radiogroup"
              aria-label="Как показать бронь"
              className="grid grid-cols-2 gap-1 rounded-2xl bg-bg p-1"
            >
              {[
                { v: false, t: 'Показать имя' },
                { v: true, t: 'Анонимно' },
              ].map((o) => {
                const on = anon === o.v
                return (
                  <button
                    key={o.t}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setAnon(o.v)
                      setNameError('')
                    }}
                    className={`h-11 cursor-pointer rounded-xl text-sm ${
                      on
                        ? 'bg-surface font-bold text-text shadow-[0_1px_3px_rgba(23,24,28,0.12)]'
                        : 'font-semibold text-text-2'
                    }`}
                  >
                    {o.t}
                  </button>
                )
              })}
            </div>
            <p className="-mt-1 mx-0.5 mb-0 text-[13px] leading-[1.4] text-text-2">
              {anon
                ? 'Ваше имя никто не увидит — только что подарок занят.'
                : 'Имя увидят другие гости — так никто не подарит то же самое.'}
              {from ? ' Бронь сохранится в вашем аккаунте.' : ''}
            </p>
          </>
        ) : (
          <p className="-mt-1 mx-0.5 mb-0 text-[13px] leading-[1.4] text-text-2">
            {mode === 'open_only'
              ? 'Владелец списка просит указывать имя'
              : 'Брони в этом списке анонимные'}
            {from ? '. Бронь сохранится в вашем аккаунте.' : ''}
          </p>
        )}

        {state.error ? (
          <p
            role="alert"
            className="m-0 rounded-[14px] bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
          >
            {state.error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={state.sending}
          className="h-14 cursor-pointer rounded-[18px] bg-accent text-[17px] font-bold disabled:cursor-default disabled:opacity-70"
        >
          {state.sending ? 'Бронируем…' : 'Забронировать'}
        </button>
      </form>
    )

  return (
    <Modal
      label="Забронировать подарок"
      onClose={onClose}
      width={460}
      className={isDesktop ? 'flex flex-col gap-3.5 rounded-[28px] p-6' : ''}
    >
      {isDesktop ? (
        <>
          {head}
          {summary}
          {body}
        </>
      ) : (
        <div className="flex flex-col gap-3.5 overflow-y-auto px-5 pt-[22px] pb-[calc(env(safe-area-inset-bottom)+30px)]">
          {head}
          {summary}
          {body}
        </div>
      )}
    </Modal>
  )
}

/**
 * «Готово, подарок за вами» — 0.6: личная ссылка, «Скопировать», пояснение, «Вернуться к списку».
 * Участнику в приложении (без url) — коротко: бронь привязана к аккаунту, ссылка не нужна.
 */
export function DoneSheet({
  wish,
  url,
  onClose,
  onCopied,
}: {
  wish: BookTarget
  url?: string
  onClose: () => void
  onCopied?: () => void
}) {
  const isDesktop = useIsDesktop()
  const content = (
    <>
      <div className="flex flex-col items-center gap-2 pt-1.5 text-center">
        <span className="flex size-[60px] items-center justify-center rounded-full bg-accent">
          <CheckIcon size={28} strokeWidth={2.6} />
        </span>
        <h2 className="m-0 text-[21px] font-bold">Готово, подарок за вами</h2>
        <span className="text-sm text-text-2 [overflow-wrap:anywhere]">
          {wish.title}
          {wish.price != null ? ` · ${formatRub(wish.price)}` : ''}
        </span>
      </div>
      {url ? (
        <div className="flex flex-col gap-2.5 rounded-[20px] border-[1.5px] border-[#E4DEFF] bg-[#F7F5FF] p-3.5">
          <span className="text-[15px] font-bold">Сохраните личную ссылку</span>
          <span className="text-[13px] leading-[1.45] text-[#3B3A55]">
            По ней можно отменить или поменять бронь с любого устройства. Ссылка только ваша — не
            пересылайте её.
          </span>
          <div className="flex items-center gap-2">
            <span className="flex h-11 min-w-0 flex-1 items-center truncate rounded-xl bg-surface px-3 text-[13px] whitespace-nowrap text-text-2">
              {shortUrl(url)}
            </span>
            <button
              type="button"
              onClick={() => void copyText(url).then((ok) => ok && onCopied?.())}
              className="h-11 flex-none cursor-pointer rounded-xl bg-text px-3.5 text-sm font-bold text-white"
            >
              Скопировать
            </button>
          </div>
        </div>
      ) : (
        <p className="m-0 text-center text-sm leading-[1.45] text-text-2">
          Бронь видна в списке у всех. Отменить её можно в карточке подарка.
        </p>
      )}
      <button
        type="button"
        onClick={onClose}
        className="h-14 cursor-pointer rounded-[18px] bg-bg text-[17px] font-bold hover:bg-[#ebebe5]"
      >
        Вернуться к списку
      </button>
    </>
  )
  return (
    <Modal
      label="Бронь создана"
      onClose={onClose}
      width={460}
      className={isDesktop ? 'flex flex-col gap-3.5 rounded-[28px] p-6' : ''}
    >
      {isDesktop ? (
        content
      ) : (
        <div className="flex flex-col gap-3.5 overflow-y-auto px-5 pt-[22px] pb-[calc(env(safe-area-inset-bottom)+30px)]">
          {content}
        </div>
      )}
    </Modal>
  )
}

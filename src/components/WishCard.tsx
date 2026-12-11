import { formatRub } from '../lib/format.ts'
import { priorityLabel } from '../lib/priority.ts'
import Hearts from './Hearts.tsx'
import { CheckIcon, GiftIcon } from './Icons.tsx'

type Props = {
  title: string
  price: number | null
  /** адрес фото; null — без фото (заглушка), undefined — фото ещё грузится */
  photoUrl: string | null | undefined
  priority: number
  status: 'active' | 'booked' | 'purchased' | 'gifted'
  /** мини-аватар того, кто добавил (совместный список, D-115) */
  author?: React.ReactNode
  /**
   * Бронь (BookCard 0.12, guest=false — фото не приглушается): «Забронировано» и имя под карточкой
   * (who — имя или «Анонимно»; null — без строки), своя — «Вы забронировали».
   */
  booking?: { mine: boolean; who: string | null } | null
}

/**
 * Карточка в сетке — WishCard.dc.html / Spec-Cards.
 * Квадрат фото → цена (или «Без цены») → название до 2 строк → сердечки; у «Очень хочу» и «Мечта» — лаймовая метка.
 * Белая на сером фоне, без рамки (Desktop-List, D-103). Нажатие открывает карточку (ссылка — в ListPage).
 */
export default function WishCard({
  title,
  price,
  photoUrl,
  priority,
  status,
  author,
  booking,
}: Props) {
  const isDone = status === 'purchased' || status === 'gifted'
  const booked = status === 'booked'
  const mine = booked && !!booking?.mine
  const who = booked && !mine ? (booking?.who ?? null) : null
  const hot = !isDone && !booked && priority >= 4
  return (
    <article
      aria-label={`${title}, ${price != null ? formatRub(price) : 'без цены'}, ${
        isDone
          ? status === 'gifted'
            ? 'подарили'
            : 'куплено'
          : mine
            ? 'вы забронировали'
            : booked
              ? `забронировано${who ? `, ${who}` : ''}`
              : priorityLabel(priority)
      }`}
      className="flex h-full min-w-0 flex-col gap-2 rounded-[20px] bg-surface px-1.5 pt-1.5 pb-2.5"
    >
      <div className="relative">
        <PhotoSquare url={photoUrl} alt={title} dim={isDone} radius={15} />
        {hot ? (
          <span className="absolute top-1.5 left-1.5 rounded-full bg-accent px-2 py-[3px] text-[11px] font-bold whitespace-nowrap text-text">
            {priorityLabel(priority)}
          </span>
        ) : null}
        {/* кто добавил — в совместном списке (WishCard.dc, by), справа внизу фото */}
        {author ? (
          // при метке брони внизу аватар уходит наверх — иначе метка на узкой карточке наезжает на него
          <span
            className={`absolute right-1.5 inline-flex rounded-full shadow-[0_0_0_2px_#fff] ${
              booked ? 'top-1.5' : 'bottom-1.5'
            }`}
          >
            {author}
          </span>
        ) : null}
        {isDone ? (
          <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-text py-[3px] pr-2 pl-1.5 text-[11px] font-bold whitespace-nowrap text-white">
            <CheckIcon size={11} strokeWidth={3} className="text-accent" />
            {status === 'gifted' ? 'Подарили' : 'Куплено'}
          </span>
        ) : null}
        {booked && !mine ? (
          <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-text py-1 pr-[9px] pl-[7px] text-[11px] font-bold whitespace-nowrap text-white">
            <LockIcon className="text-accent-2" />
            Забронировано
          </span>
        ) : null}
        {mine ? (
          <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-accent py-1 pr-[9px] pl-[7px] text-[11px] font-bold whitespace-nowrap text-text">
            <CheckIcon size={11} strokeWidth={3} />
            Вы забронировали
          </span>
        ) : null}
      </div>
      <div className={`flex flex-col gap-[3px] px-1.5 ${isDone ? 'opacity-60' : ''}`}>
        <span
          className={`text-base font-bold tracking-[-0.01em] ${price != null ? 'text-text' : 'text-[#6b6d73]'}`}
        >
          {price != null ? formatRub(price) : 'Без цены'}
        </span>
        <span className="line-clamp-2 min-h-[2.6em] text-[13px] leading-[1.3] [overflow-wrap:anywhere]">
          {title}
        </span>
        <span className="mt-0.5 flex">
          <Hearts level={priority} size={11} gap={0} />
        </span>
      </div>
      {who ? (
        <span className="flex items-center gap-[5px] overflow-hidden px-1.5 text-xs font-semibold whitespace-nowrap text-accent-2-text">
          <PersonIcon />
          <span className="truncate">{who}</span>
        </span>
      ) : null}
    </article>
  )
}

/** Замок на метке «Забронировано» (BookCard 0.12). */
export function LockIcon({ size = 11, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  )
}

/** Человек — перед именем дарителя под карточкой. */
export function PersonIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  )
}

/** Квадратное фото товара (Photo.dc.html); без фото — серая заглушка с подарком. */
export function PhotoSquare({
  url,
  alt,
  dim,
  radius = 16,
  iconSize = 40,
}: {
  url: string | null | undefined
  alt: string
  dim?: boolean
  radius?: number
  iconSize?: number
}) {
  return (
    <div
      className="relative aspect-square w-full overflow-hidden bg-bg"
      style={{ borderRadius: radius }}
    >
      {url ? (
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 block size-full object-cover"
          style={{ opacity: dim ? 0.5 : 1 }}
        />
      ) : url === null ? (
        <div className="absolute inset-0 flex items-center justify-center bg-surface-2 text-text-3">
          <GiftIcon size={iconSize} />
        </div>
      ) : null}
    </div>
  )
}

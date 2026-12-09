import Hearts from '../../components/Hearts.tsx'
import { CheckIcon } from '../../components/Icons.tsx'
import { PhotoSquare } from '../../components/WishCard.tsx'
import { formatRub } from '../../lib/format.ts'
import { priorityLabel } from '../../lib/priority.ts'
import { bookedName, type GuestWish } from './guestApi.ts'

export const LockIcon = ({ size = 11, className = '' }: { size?: number; className?: string }) => (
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

/**
 * Карточка с бронью у гостя — BookCard.dc.html (0.12).
 * Свободна — как обычно; забронирована — тёмная плашка «Забронировано», фото приглушено, под карточкой имя
 * или «Анонимно»; моя — лаймовая плашка «Вы забронировали». Бронирование выключено — без меток.
 */
export default function BookCard({ wish, onOpen }: { wish: GuestWish; onOpen: () => void }) {
  const state = wish.booking?.state ?? 'free'
  const booked = state === 'booked'
  const hot = wish.priority >= 4 && state === 'free'
  const who = booked && wish.booking ? bookedName(wish.booking) : null
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${wish.title}, ${wish.price != null ? formatRub(wish.price) : 'без цены'}, ${
        booked
          ? 'забронировано'
          : state === 'mine'
            ? 'вы забронировали'
            : priorityLabel(wish.priority)
      }`}
      className="flex w-full cursor-pointer flex-col gap-2 rounded-[20px] bg-surface px-1.5 pt-1.5 pb-2.5 text-left transition-transform hover:-translate-y-px"
    >
      <div className="relative w-full">
        <PhotoSquare url={wish.photo} alt={wish.title} dim={booked} radius={15} />
        {hot ? (
          <span className="absolute top-1.5 left-1.5 rounded-full bg-accent px-2 py-[3px] text-[11px] font-bold whitespace-nowrap text-text">
            {priorityLabel(wish.priority)}
          </span>
        ) : null}
        {booked ? (
          <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-text py-1 pr-[9px] pl-[7px] text-[11px] font-bold whitespace-nowrap text-white">
            <LockIcon className="text-accent-2" />
            Забронировано
          </span>
        ) : null}
        {state === 'mine' ? (
          <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-accent py-1 pr-[9px] pl-[7px] text-[11px] font-bold whitespace-nowrap text-text">
            <CheckIcon size={11} strokeWidth={3} />
            Вы забронировали
          </span>
        ) : null}
      </div>
      <div className={`flex w-full flex-col gap-[3px] px-1.5 ${booked ? 'opacity-60' : ''}`}>
        <span
          className={`text-base font-bold tracking-[-0.01em] ${wish.price != null ? 'text-text' : 'text-[#6b6d73]'}`}
        >
          {wish.price != null ? formatRub(wish.price) : 'Без цены'}
        </span>
        <span className="line-clamp-2 min-h-[2.6em] text-[13px] leading-[1.3] [overflow-wrap:anywhere]">
          {wish.title}
        </span>
        <span className="mt-0.5 flex">
          <Hearts level={wish.priority} size={11} gap={0} />
        </span>
      </div>
      {who ? (
        <span className="flex w-full items-center gap-[5px] overflow-hidden px-1.5 text-xs font-semibold whitespace-nowrap text-accent-2-text">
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
          <span className="truncate">{who}</span>
        </span>
      ) : null}
    </button>
  )
}

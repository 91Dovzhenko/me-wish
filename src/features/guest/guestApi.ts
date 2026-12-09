// Запросы гостевой страницы к Edge Functions public-list и guest-booking (ТЗ 005-a).
// Без входа: напрямую к таблицам гость не обращается вовсе.
import { asListColor, asListIcon, type ListColor, type ListIconName } from '../../lib/listStyle.ts'
import { supabaseUrl } from '../../lib/supabase.ts'
import type { AnonymityMode } from '../../data/AppData.tsx'

export type BookState = 'free' | 'booked' | 'mine'

export type GuestWish = {
  id: string
  title: string
  price: number | null
  description: string | null
  sourceUrl: string | null
  priority: number
  /** подписанная ссылка на фото; null — без фото */
  photo: string | null
  /** не меняется, пока фото то же (чтобы не перезагружать картинку при каждом обновлении) */
  photoKey: string | null
  /** null — бронирование в списке выключено */
  booking: { state: BookState; name: string | null; anonymous: boolean } | null
}

export type GuestPageData = {
  list: {
    slug: string
    title: string
    description: string | null
    eventDate: string | null
    icon: ListIconName
    color: ListColor
    bookingEnabled: boolean
    anonymityMode: AnonymityMode
  }
  owner: { name: string; avatar: string | null }
  wishes: GuestWish[]
  /** списки, где у этого гостя активные брони (последние сверху) */
  myLists: { slug: string; title: string }[]
}

async function call<T>(fn: string, body: unknown): Promise<T> {
  const res = await fetch(`${supabaseUrl}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${fn}: ${res.status}`)
  return (await res.json()) as T
}

type RawPage = {
  status: 'ok'
  list: {
    slug: string
    title: string
    description: string | null
    event_date: string | null
    icon: string
    color: string
    booking_enabled: boolean
    anonymity_mode: AnonymityMode
  }
  owner: { name: string; avatar: string | null }
  wishes: {
    id: string
    title: string
    price: number | null
    description: string | null
    source_url: string | null
    priority: number
    photo: string | null
    photo_key: string | null
    booking: GuestWish['booking']
  }[]
  my_lists: { slug: string; title: string }[]
}

export async function fetchGuestPage(
  slug: string,
  token: string | null,
): Promise<GuestPageData | 'unavailable'> {
  const r = await call<RawPage | { status: 'unavailable' }>('public-list', { slug, token })
  if (r.status !== 'ok') return 'unavailable'
  return {
    list: {
      slug: r.list.slug,
      title: r.list.title,
      description: r.list.description,
      eventDate: r.list.event_date,
      icon: asListIcon(r.list.icon),
      color: asListColor(r.list.color),
      bookingEnabled: r.list.booking_enabled,
      anonymityMode: r.list.anonymity_mode,
    },
    owner: r.owner,
    wishes: r.wishes.map((w) => ({
      id: w.id,
      title: w.title,
      price: w.price,
      description: w.description,
      sourceUrl: w.source_url,
      priority: w.priority,
      photo: w.photo,
      photoKey: w.photo_key,
      booking: w.booking,
    })),
    myLists: r.my_lists,
  }
}

/** Личная ссылка: адрес списка с последней бронью гостя или null — ссылка не действует. */
export async function resolvePersonalLink(token: string): Promise<string | null> {
  const r = await call<{ status: 'personal'; slug: string } | { status: 'invalid' }>(
    'public-list',
    { token },
  )
  return r.status === 'personal' ? r.slug : null
}

export type BookResult = 'ok' | 'taken' | 'unavailable' | 'disabled' | 'gone' | 'name_required'

export async function bookWish(p: {
  slug: string
  wishId: string
  token: string
  name: string | null
  anonymous: boolean
}): Promise<BookResult> {
  const r = await call<{ status: BookResult }>('guest-booking', {
    action: 'book',
    slug: p.slug,
    wish_id: p.wishId,
    token: p.token,
    name: p.name,
    anonymous: p.anonymous,
  })
  return r.status
}

export async function cancelBooking(wishId: string, token: string): Promise<'ok' | 'not_found'> {
  const r = await call<{ status: 'ok' | 'not_found' }>('guest-booking', {
    action: 'cancel',
    wish_id: wishId,
    token,
  })
  return r.status
}

/** Имя под забронированной карточкой: имя открытой брони или «Анонимно». */
export function bookedName(b: NonNullable<GuestWish['booking']>): string | null {
  if (b.name) return b.name
  return b.anonymous ? 'Анонимно' : null
}

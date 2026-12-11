// Списки «по ссылке» для вошедшего (ТЗ 005-c, SPEC 7.8). Человек «по ссылке» — не участник: прямого доступа
// к таблицам списка у него нет. Чтение — через Edge Function link-list (она же подписывает фото),
// запись «по ссылке», бронь, отмена и перенос гостевых броней — функциями базы.
import type { AnonymityMode } from '../../data/AppData.tsx'
import type { CoverMode } from '../../data/AppData.tsx'
import { asListColor, asListIcon, type ListColor, type ListIconName } from '../../lib/listStyle.ts'
import { supabase } from '../../lib/supabase.ts'
import type { GuestWish } from '../guest/guestApi.ts'

export type LinkListSummary = {
  id: string
  slug: string
  title: string
  icon: ListIconName
  color: ListColor
  coverMode: CoverMode
  eventDate: string | null
  ownerName: string
  activeCount: number
  /** подписанные ссылки на фото обложки (до 4, новые первыми) */
  photos: { url: string | null; key: string }[]
}

export type LinkPageData = {
  list: {
    id: string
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
}

export type LinkPage =
  | { status: 'ok'; data: LinkPageData }
  | { status: 'closed'; ownerName: string }
  | { status: 'member'; listId: string }
  /** записи «по ссылке» нет: убрал из моих или не открывал */
  | { status: 'gone' }

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('supabase не настроен')
  const { data, error } = await supabase.functions.invoke('link-list', { body })
  if (error) throw error
  return data as T
}

type RawHome = {
  lists: {
    id: string
    slug: string
    title: string
    icon: string
    color: string
    cover_mode: string
    event_date: string | null
    owner_name: string
    active_count: number
    photos: { url: string | null; key: string }[]
  }[]
}

export async function fetchLinkLists(): Promise<LinkListSummary[]> {
  const r = await invoke<RawHome>({ home: true })
  return r.lists.map((l) => ({
    id: l.id,
    slug: l.slug,
    title: l.title,
    icon: asListIcon(l.icon),
    color: asListColor(l.color),
    coverMode: l.cover_mode === 'icon' ? 'icon' : 'collage',
    eventDate: l.event_date,
    ownerName: l.owner_name,
    activeCount: l.active_count,
    photos: l.photos,
  }))
}

type RawPage =
  | {
      status: 'ok'
      list: {
        id: string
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
    }
  | { status: 'closed'; owner: { name: string } }
  | { status: 'member'; list_id: string }
  | { status: 'gone' }

export async function fetchLinkPage(listId: string): Promise<LinkPage> {
  const r = await invoke<RawPage>({ list_id: listId })
  if (r.status === 'closed') return { status: 'closed', ownerName: r.owner.name }
  if (r.status === 'member') return { status: 'member', listId: r.list_id }
  if (r.status !== 'ok') return { status: 'gone' }
  return {
    status: 'ok',
    data: {
      list: {
        id: r.list.id,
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
    },
  }
}

export type FollowResult =
  | { status: 'member'; listId: string }
  | { status: 'followed'; listId: string }
  | { status: 'unavailable' }

/** Открыл /w/<slug> вошедшим: свой или участник — обычный экран; иначе запись «по ссылке». */
export async function followLinkList(slug: string): Promise<FollowResult> {
  if (!supabase) throw new Error('supabase не настроен')
  const { data, error } = await supabase.rpc('follow_link_list', { p_slug: slug })
  if (error) throw error
  const r = data as { status: string; list_id?: string }
  if ((r.status === 'member' || r.status === 'followed') && r.list_id)
    return { status: r.status, listId: r.list_id }
  return { status: 'unavailable' }
}

export type LinkBookResult = 'ok' | 'taken' | 'disabled' | 'gone' | 'unavailable' | 'forbidden'

export async function linkBook(listId: string, wishId: string, anonymous: boolean) {
  if (!supabase) throw new Error('supabase не настроен')
  const { data, error } = await supabase.rpc('link_book', {
    p_list_id: listId,
    p_wish_id: wishId,
    p_anonymous: anonymous,
  })
  if (error) throw error
  return data as LinkBookResult
}

export async function linkCancel(wishId: string) {
  if (!supabase) throw new Error('supabase не настроен')
  const { data, error } = await supabase.rpc('link_cancel', { p_wish_id: wishId })
  if (error) throw error
  return data as 'ok' | 'not_found'
}

/** «Убрать из моих»: удаляется только своя запись «по ссылке», брони остаются. */
export async function unfollowLinkList(listId: string, userId: string) {
  if (!supabase) throw new Error('supabase не настроен')
  const { error } = await supabase
    .from('list_link_followers')
    .delete()
    .eq('list_id', listId)
    .eq('user_id', userId)
  if (error) throw error
}

/** Гостевые брони этого браузера → в аккаунт. Возвращает, сколько перенесено. */
export async function claimGuestBookings(token: string) {
  if (!supabase) throw new Error('supabase не настроен')
  const { data, error } = await supabase.rpc('claim_guest_bookings', { p_token: token })
  if (error) throw error
  return (data as number) ?? 0
}

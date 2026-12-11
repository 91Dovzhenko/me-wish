import type { Booking } from '../../data/AppData.tsx'

/**
 * Имя под забронированной карточкой (SPEC 7.6, D-131): имя открытой брони, «Анонимно» или ничего
 * (при «Сюрпризе» у редактора — сервер имя не отдаёт).
 */
export function bookingWho(b: Booking | null | undefined): string | null {
  if (!b || b.hidden) return null
  if (b.name) return b.name
  return b.anonymous ? 'Анонимно' : null
}

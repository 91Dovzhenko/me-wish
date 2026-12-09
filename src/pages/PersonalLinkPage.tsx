import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { resolvePersonalLink } from '../features/guest/guestApi.ts'
import { adoptGuestToken, getLastGuestList, isGuestToken } from '../features/guest/guestLinks.ts'
import { Unavailable } from './GuestPage.tsx'

/**
 * Личная ссылка гостя /b/<токен> (0.9, SPEC 7.5). Токен сохраняется на этом устройстве, открывается
 * список с последней бронью в режиме «личная ссылка». Адрес меняется на /w/<slug> — токен не остаётся
 * в адресной строке. Неверный токен — «Ссылка не действует» (+ «Открыть список», если на этом устройстве
 * уже открывали какой-то список).
 */
export default function PersonalLinkPage() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const [state, setState] = useState<'loading' | 'invalid' | 'error'>(
    isGuestToken(token) ? 'loading' : 'invalid',
  )

  useEffect(() => {
    if (!isGuestToken(token)) return
    let alive = true
    resolvePersonalLink(token)
      .then((slug) => {
        if (!alive) return
        if (!slug) return setState('invalid')
        adoptGuestToken(token)
        navigate(`/w/${slug}`, { replace: true, state: { personal: true } })
      })
      .catch((e) => {
        console.warn('Не удалось открыть личную ссылку:', e)
        if (alive) setState('error')
      })
    return () => {
      alive = false
    }
  }, [token, navigate])

  if (state === 'loading') return <div className="min-h-dvh bg-bg" aria-busy="true" />

  if (state === 'error') {
    return (
      <Unavailable
        title="Не удалось открыть ссылку"
        text="Проверьте интернет и попробуйте ещё раз."
        action={
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-2 h-12 cursor-pointer rounded-[16px] bg-text px-6 text-[15px] font-bold text-white"
          >
            Повторить
          </button>
        }
      />
    )
  }

  const last = getLastGuestList()
  return (
    <Unavailable
      title="Ссылка не действует"
      text="Возможно, брони по ней уже нет или владелец закрыл доступ к списку."
      action={
        last ? (
          <button
            type="button"
            onClick={() => navigate(`/w/${last}`, { replace: true })}
            className="mt-2 h-12 cursor-pointer rounded-[16px] bg-text px-6 text-[15px] font-bold text-white"
          >
            Открыть список
          </button>
        ) : undefined
      }
    />
  )
}

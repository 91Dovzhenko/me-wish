import { useId, useState } from 'react'
import Switch from '../../components/Switch.tsx'
import { SAVE_ERROR, useToast } from '../../components/Toast.tsx'
import type { AnonymityMode, ListSharing } from '../../data/AppData.tsx'
import { guestListUrl, shortUrl } from '../guest/guestLinks.ts'
import { copyText } from '../members/inviteLinks.ts'

const MODES: { mode: AnonymityMode; title: string; text: string }[] = [
  { mode: 'choice', title: 'Даритель выбирает', text: 'С именем или анонимно — как захочет' },
  { mode: 'open_only', title: 'Только с именем', text: 'Все видят, кто что дарит' },
  { mode: 'anonymous_only', title: 'Только анонимно', text: 'Имён не видит никто, и вы тоже' },
]

/**
 * Настройки списка — блоки доступа и бронирования (Booking-Settings, 0.13):
 * «Доступ по ссылке» (ссылка и «Скопировать»), «Бронирование», «Что видят гости», «Что вижу я» («Сюрприз»).
 * Сохраняются вместе с остальной формой. Slug создаётся при первом включении доступа (для показа ссылки сразу).
 */
export default function SharingSettings({
  value,
  onChange,
  slug,
  ensureSlug,
  wasOn,
  hasBookings,
}: {
  value: ListSharing
  onChange: (v: ListSharing) => void
  slug: string | null
  /** получить slug (создаётся один раз на сервере) */
  ensureSlug: () => Promise<string>
  /** доступ был включён при открытии настроек */
  wasOn: boolean
  /** в списке есть забронированные желания */
  hasBookings: boolean
}) {
  const id = useId()
  const toast = useToast()
  const [slugBusy, setSlugBusy] = useState(false)
  const set = <K extends keyof ListSharing>(k: K, v: ListSharing[K]) =>
    onChange({ ...value, [k]: v })

  const toggleAccess = async (on: boolean) => {
    set('linkAccess', on)
    if (on && !slug) {
      setSlugBusy(true)
      try {
        await ensureSlug()
      } catch (e) {
        console.warn('Не удалось создать ссылку:', e)
        toast({ text: SAVE_ERROR, kind: 'error' })
        onChange({ ...value, linkAccess: false })
      } finally {
        setSlugBusy(false)
      }
    }
  }

  const url = slug ? guestListUrl(slug) : null

  return (
    <div className="flex flex-col gap-3">
      <section
        aria-labelledby={`${id}-acc`}
        className="flex flex-col gap-2.5 rounded-[22px] border-[1.5px] border-border bg-surface px-4 pt-1.5 pb-3.5"
      >
        <div className="flex min-h-[52px] items-center justify-between gap-3">
          <span id={`${id}-acc`} className="text-base font-bold">
            Доступ по ссылке
          </span>
          <Switch
            checked={value.linkAccess}
            onChange={(v) => void toggleAccess(v)}
            labelledBy={`${id}-acc`}
            disabled={slugBusy}
          />
        </div>
        {value.linkAccess ? (
          <>
            <div className="flex gap-2">
              <span className="flex h-11 min-w-0 flex-1 items-center truncate rounded-xl bg-bg px-3 text-[13px] whitespace-nowrap">
                {url ? shortUrl(url) : 'Создаём ссылку…'}
              </span>
              <button
                type="button"
                disabled={!url}
                onClick={() => {
                  if (url)
                    void copyText(url).then((ok) => ok && toast({ text: 'Ссылка скопирована' }))
                }}
                className="h-11 flex-none cursor-pointer rounded-xl bg-text px-3.5 text-sm font-bold text-white disabled:opacity-60"
              >
                Скопировать
              </button>
            </div>
            <span className="text-[13px] leading-[1.4] text-text-2">
              Список увидит любой, у кого есть ссылка. Купленное и подаренное гости не видят.
              {!wasOn ? ' Ссылка заработает после «Сохранить».' : ''}
            </span>
          </>
        ) : wasOn && hasBookings ? (
          <span className="text-[13px] leading-[1.4] text-text-2">
            Гости перестанут видеть список. Брони сохранятся
          </span>
        ) : null}
      </section>

      <section
        aria-labelledby={`${id}-bk`}
        className="rounded-[22px] border-[1.5px] border-border bg-surface px-4 pt-1.5 pb-2"
      >
        <div className="flex min-h-14 items-center justify-between gap-3">
          <span className="flex flex-col gap-0.5">
            <span id={`${id}-bk`} className="text-base font-bold">
              Бронирование
            </span>
            <span className="text-[13px] text-text-2">Все видят, что подарок уже занят</span>
          </span>
          <Switch
            checked={value.bookingEnabled}
            onChange={(v) => set('bookingEnabled', v)}
            labelledBy={`${id}-bk`}
          />
        </div>
      </section>

      <section
        aria-labelledby={`${id}-gv`}
        className="flex flex-col gap-1.5 rounded-[22px] border-[1.5px] border-border bg-surface px-4 pt-3.5 pb-2.5"
      >
        <span className="flex flex-col gap-0.5 px-0.5 pb-1">
          <span id={`${id}-gv`} className="text-base font-bold">
            Что видят гости
          </span>
          <span className="text-[13px] text-text-2">Показывать ли имя того, кто забронировал</span>
        </span>
        <div role="radiogroup" aria-labelledby={`${id}-gv`} className="flex flex-col gap-0.5">
          {MODES.map((m) => {
            const on = value.anonymityMode === m.mode
            return (
              <button
                key={m.mode}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set('anonymityMode', m.mode)}
                className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-[14px] px-2.5 py-1.5 text-left ${
                  on ? 'bg-bg' : 'hover:bg-[#fafaf7]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`box-border size-5 flex-none rounded-full bg-surface ${
                    on ? 'border-[6px] border-text' : 'border-[1.5px] border-[#C9C8C2]'
                  }`}
                />
                <span className="flex flex-col gap-px">
                  <span className={`text-[15px] ${on ? 'font-bold' : 'font-medium'}`}>
                    {m.title}
                  </span>
                  <span className="text-xs text-text-2">{m.text}</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section
        aria-labelledby={`${id}-me`}
        className="flex flex-col gap-2.5 rounded-[22px] border-[1.5px] border-border bg-surface p-3.5 px-4"
      >
        <span id={`${id}-me`} className="px-0.5 text-base font-bold">
          Что вижу я
        </span>
        <div className="flex items-start justify-between gap-3 rounded-2xl bg-[#F7F5FF] p-3">
          <span className="flex flex-col gap-1">
            <span id={`${id}-sp`} className="text-[15px] font-bold">
              Сюрприз — не показывать мне, кто что забронировал
            </span>
            <span className="text-[13px] leading-[1.4] text-[#3B3A55]">
              Вы увидите только, что подарок занят. Гости по-прежнему видят имена друг друга. Удобно
              для своего дня рождения.
            </span>
          </span>
          <Switch
            checked={value.surprise}
            onChange={(v) => set('surprise', v)}
            labelledBy={`${id}-sp`}
          />
        </div>
      </section>
    </div>
  )
}

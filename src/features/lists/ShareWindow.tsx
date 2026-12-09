import { useState } from 'react'
import Panel from '../../components/Panel.tsx'
import { SAVE_ERROR, useToast } from '../../components/Toast.tsx'
import { useAppData, type ListSummary } from '../../data/AppData.tsx'
import { guestListUrl, shortUrl } from '../guest/guestLinks.ts'
import { canShare, copyText, copyTextLater } from '../members/inviteLinks.ts'

const MODE_TEXT = {
  choice: 'даритель выбирает сам',
  open_only: 'только с именем',
  anonymous_only: 'только анонимно',
} as const

const LinkIcon = ({ size = 18 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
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
)

export const ShareIcon = ({ size = 18 }: { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className="flex-none"
  >
    <path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </svg>
)

/**
 * «Поделиться списком» — Owner-Mobile-Share (0.17): доступ выключен → «Включить и скопировать»;
 * Owner-Mobile-ShareOn (0.18): ссылка, «Скопировать», «Отправить в мессенджер», «Настройки».
 * Телефон — шторка, компьютер — окно (Panel).
 */
export default function ShareWindow({
  list,
  onClose,
  onSettings,
}: {
  list: ListSummary
  onClose: () => void
  onSettings: () => void
}) {
  const data = useAppData()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const on = list.linkAccess && !!list.publicSlug
  const url = list.publicSlug ? guestListUrl(list.publicSlug) : null

  const enable = async () => {
    setBusy(true)
    const slugP = data.setLinkAccess(list.id, true).then((s) => {
      if (!s) throw new Error('нет slug')
      return guestListUrl(s)
    })
    // копирование запускается сразу по нажатию — иначе Safari не даст доступ к буферу
    const copied = copyTextLater(slugP)
    try {
      await slugP
      if (await copied) toast({ text: 'Ссылка скопирована' })
    } catch (e) {
      console.warn('Не удалось включить доступ:', e)
      toast({ text: SAVE_ERROR, kind: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (url && (await copyText(url))) toast({ text: 'Ссылка скопирована' })
  }

  const send = async () => {
    if (!url) return
    if (!canShare()) return void copy()
    try {
      await navigator.share({ title: `${list.title} — ME:WISH`, url })
    } catch {
      /* закрыли системное меню */
    }
  }

  return (
    <Panel title="Поделиться списком" onClose={onClose} width={460}>
      {!on ? (
        <>
          <div className="flex items-start gap-3 rounded-[18px] bg-bg p-3.5">
            <span className="flex size-10 flex-none items-center justify-center rounded-full bg-surface">
              <LinkIcon />
            </span>
            <span className="flex flex-col gap-1">
              <span className="text-[15px] font-bold">Включить доступ по ссылке?</span>
              <span className="text-[13px] leading-[1.45] text-text-2">
                Список увидит любой, у кого есть ссылка, — без регистрации. Гости смогут бронировать
                подарки. Купленное и подаренное они не видят.
              </span>
            </span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void enable()}
            className="h-14 flex-none cursor-pointer rounded-[18px] bg-accent text-[17px] font-bold disabled:opacity-70"
          >
            {busy ? 'Включаем…' : 'Включить и скопировать'}
          </button>
          <button
            type="button"
            onClick={onSettings}
            className="cursor-pointer self-center p-1.5 text-sm font-semibold text-accent-2-text"
          >
            Настроить бронирование
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <span className="flex h-[52px] min-w-0 flex-1 items-center truncate rounded-[14px] bg-bg px-3.5 text-sm whitespace-nowrap">
              {url ? shortUrl(url) : ''}
            </span>
            <button
              type="button"
              onClick={() => void copy()}
              className="h-[52px] flex-none cursor-pointer rounded-[14px] bg-text px-4 text-[15px] font-bold text-white"
            >
              Скопировать
            </button>
          </div>
          <button
            type="button"
            onClick={() => void send()}
            className="flex h-14 flex-none cursor-pointer items-center justify-center gap-2 rounded-[18px] bg-accent text-[17px] font-bold"
          >
            <ShareIcon />
            Отправить в мессенджер
          </button>
          <p className="m-0 text-[13px] leading-[1.45] text-text-2">
            Гости бронируют без регистрации.{' '}
            {list.bookingEnabled
              ? `Имена дарителей: ${MODE_TEXT[list.anonymityMode]}.`
              : 'Бронирование выключено.'}{' '}
            <button
              type="button"
              onClick={onSettings}
              className="cursor-pointer font-semibold text-accent-2-text"
            >
              Настройки
            </button>
          </p>
        </>
      )}
    </Panel>
  )
}

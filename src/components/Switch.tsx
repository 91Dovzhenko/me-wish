/** Переключатель — Booking-Settings (0.13): 52×32, включён — лаймовый с чёрной ручкой справа. */
export default function Switch({
  checked,
  onChange,
  labelledBy,
  disabled,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  labelledBy?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`flex h-8 w-[52px] flex-none cursor-pointer rounded-full p-[3px] transition-colors disabled:cursor-default disabled:opacity-60 ${
        checked ? 'justify-end bg-accent' : 'justify-start bg-border'
      }`}
    >
      <span
        className={`size-[26px] rounded-full shadow-[0_1px_3px_rgba(23,24,28,0.2)] ${
          checked ? 'bg-text' : 'bg-surface'
        }`}
      />
    </button>
  )
}

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Сетка «как в Pinterest» (D-136): колонки; 1-я карточка — в 1-ю колонку, 2-я — во 2-ю…;
 * каждая стоит вплотную под предыдущей в своей колонке, без пустот. Порядок (сортировка) сохраняется
 * слева направо. Колонок — по ширине: не уже minWidth, от 2 до 6 (телефон — 2).
 */
export default function Masonry<T>({
  items,
  keyOf,
  render,
  minWidth = 180,
  label,
  className = '',
}: {
  items: T[]
  keyOf: (item: T) => string
  render: (item: T) => ReactNode
  minWidth?: number
  /** подпись для чтения с экрана (список карточек) */
  label?: string
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [cols, setCols] = useState(2)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const calc = () => {
      const w = el.clientWidth
      const gap = w >= 900 ? 14 : 10
      setCols(Math.min(6, Math.max(2, Math.floor((w + gap) / (minWidth + gap)))))
    }
    calc()
    const ro = new ResizeObserver(calc)
    ro.observe(el)
    return () => ro.disconnect()
  }, [minWidth])
  const columns = Array.from({ length: cols }, (_, k) => items.filter((_, i) => i % cols === k))
  return (
    <div
      ref={ref}
      role={label ? 'list' : undefined}
      aria-label={label}
      className={`flex items-start gap-2.5 min-[900px]:gap-3.5 ${className}`}
    >
      {columns.map((col, k) => (
        <div
          key={k}
          role={label ? 'presentation' : undefined}
          className="flex min-w-0 flex-1 flex-col gap-2.5 min-[900px]:gap-3.5"
        >
          {col.map((it) => (
            <div key={keyOf(it)} role={label ? 'listitem' : undefined} className="min-w-0">
              {render(it)}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

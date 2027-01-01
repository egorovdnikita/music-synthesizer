import { useRef, useId, type ReactNode } from 'react'
import { Button, IconButton, type StatusTone } from '@box-ui/react'
import { Icon, type IconName } from '@box-ui/icons'
import type { Sound } from './soundColor'

export function Action({
  name,
  label,
  pressed,
  status,
  onClick,
  small = false,
  linear = false,
  disabled = false,
  side = 'right',
}: {
  name: IconName
  label: string
  pressed?: boolean
  status?: StatusTone
  onClick: () => void
  small?: boolean
  linear?: boolean
  disabled?: boolean
  side?: 'right' | 'top' | 'bottom'
}) {
  return (
    <span className={'action ' + side}>
      <IconButton
        family={status ? 'status' : name === 'repeat' && pressed ? 'accent' : 'neutral'}
        status={status}
        appearance={pressed && (!small || name === 'repeat') ? 'soft' : 'ghost'}
        size={small ? 'xs' : 's'}
        icon={<Icon name={name} iconStyle={linear ? 'linear' : undefined} />}
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
      />
      <span className="tip caption" aria-hidden="true">
        {label}
      </span>
    </span>
  )
}
export function Range({
  label,
  value,
  min = 0,
  max,
  step = 1,
  sound,
  unit = '%',
  change,
}: {
  label: string
  value: number
  min?: number
  max: number
  step?: number
  unit?: string
  sound?: Sound
  change: (v: number) => void
}) {
  const shown = value + ' ' + unit
  return (
    <label className="range" data-sound={sound}>
      <span>
        {label}
        <span>{shown}</span>
      </span>
      <span className="track">
        <span aria-hidden="true">
          <i style={{ width: ((value - min) / (max - min)) * 100 + '%' }} />
        </span>
        <input
          type="range"
          aria-label={label}
          aria-valuetext={shown}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => change(e.target.valueAsNumber)}
        />
      </span>
    </label>
  )
}
export function Choice({
  title,
  options,
  value,
  change,
}: {
  title: string
  options: string[]
  value: boolean
  change: (v: boolean) => void
}) {
  const id = useId()
  return (
    <section>
      <h3 id={id}>{title}</h3>
      <div className="pair choice" role="radiogroup" aria-labelledby={id}>
        {options.map((label, i) => (
          <label key={label}>
            <input type="radio" name={id} checked={Number(value) === i} onChange={() => change(!!i)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </section>
  )
}
export function Tabs({
  labels,
  index,
  select,
  children,
}: {
  labels: string[]
  index: number
  select: (i: number) => void
  children: ReactNode
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()
  return (
    <>
      <div
        role="tablist"
        aria-label="Как играть"
        onKeyDown={(e) => {
          const next = (
            {
              ArrowRight: (index + 1) % labels.length,
              ArrowLeft: (index + labels.length - 1) % labels.length,
              Home: 0,
              End: labels.length - 1,
            } as Record<string, number>
          )[e.key]
          if (next === undefined) return
          e.preventDefault()
          select(next)
          refs.current[next]?.focus()
        }}
      >
        {labels.map((label, i) => (
          <Button
            family="neutral"
            appearance={i === index ? 'soft' : 'ghost'}
            size="xs"
            role="tab"
            key={label}
            id={id + i}
            aria-controls={id}
            aria-selected={i === index}
            tabIndex={index === i ? 0 : -1}
            ref={(el) => {
              refs.current[i] = el
            }}
            onClick={() => select(i)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div role="tabpanel" id={id} aria-labelledby={id + index}>
        {children}
      </div>
    </>
  )
}

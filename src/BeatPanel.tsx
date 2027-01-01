import { rhythmSounds } from './soundColor'
import { useSyncExternalStore, useRef, useState } from 'react'
import { Icon } from '@box-ui/icons'
import { Button } from '@box-ui/react'
import { Action, Range } from './controls'
import { lanes, patterns } from './rhythm'
import type { Studio } from './studio'

export function BeatSettings({ studio }: { studio: Studio }) {
  const bpm = useSyncExternalStore(studio.subscribe, () => studio.snapshot.bpm)
  const swing = useSyncExternalStore(studio.subscribe, () => studio.snapshot.swing)
  const level = useSyncExternalStore(studio.subscribe, () => studio.snapshot.level)
  return (
    <section className="beat-settings">
      <h3>Бит</h3>
      <Range
        label="Темп"
        min={60}
        max={180}
        unit="BPM"
        value={bpm}
        change={(bpm) => studio.setTempo({ bpm })}
      />
      <Range label="Свинг" max={60} value={swing} change={(swing) => studio.setTempo({ swing })} />
      <Range label="Громкость бита" max={100} value={level} change={(v) => studio.setLevel(v)} />
    </section>
  )
}

export function BeatPanel({
  studio,
  camera,
  togglePreview,
}: {
  studio: Studio
  camera: boolean
  togglePreview: () => void
}) {
  const s = useSyncExternalStore(studio.subscribe, studio.getState)
  const [focus, setFocus] = useState(0)
  const cells = useRef<(HTMLButtonElement | null)[]>([])
  const playing = s.mode === 'preview'
  const empty = !s.rows.some((row) => row.some(Boolean))
  const message = s.choosing
    ? 'Отпусти для выбора'
    : s.queued !== null
      ? 'Дальше · ' + patterns[s.queued].name
      : !s.enabled && camera
        ? 'Бит выключен'
        : empty
          ? 'Счёт на четыре'
          : s.mode === 'hand'
            ? lanes[s.lane]
            : camera
              ? 'Покажи вторую руку'
              : ''
  return (
    <aside className="panel beats" aria-label="Секвенсор ударных">
      <div className="beat-head">
        {camera ? (
          <Action
            name={s.enabled ? 'volume-loud' : 'volume-cross'}
            label={s.enabled ? 'Отключить бит' : 'Включить бит'}
            pressed={s.enabled}
            small
            onClick={() => studio.enable()}
            side="top"
          />
        ) : (
          <Action
            name={playing ? 'pause' : 'play'}
            status="positive"
            label={playing ? 'Остановить бит' : 'Послушать бит'}
            small
            onClick={togglePreview}
            side="top"
          />
        )}
        <strong>Бит</strong>
        <span className="tempo">{s.chosenTempo ?? s.queuedTempo ?? s.bpm} BPM</span>
        <div className="patterns" role="group" aria-label="Рисунок бита">
          {patterns.map(({ name }, i) => (
            <span key={name} className="pattern" data-pending={s.choosing ? s.lane === i : s.queued === i}>
              <Button
                size="xs"
                family="neutral"
                appearance={(s.choosing ? s.lane : s.style) === i ? 'soft' : 'ghost'}
                aria-pressed={s.style === i}
                onClick={() => studio.select(i)}
              >
                {name}
              </Button>
            </span>
          ))}
        </div>
        <span className="beat-message caption" role="status">
          {message}
        </span>
        <div className="beat-actions">
          <Action
            name="undo-left"
            linear
            label="Отменить правку"
            side="top"
            small
            onClick={() => studio.undo()}
            disabled={!s.canUndo}
          />
          <Action
            name="eraser"
            linear
            label="Очистить такт"
            side="top"
            small
            onClick={() => studio.clear()}
            disabled={empty}
          />
          <Action
            name="restart"
            linear
            label="Вернуть исходный ритм"
            side="top"
            small
            onClick={() => studio.restore()}
          />
        </div>
      </div>
      <div className="beat-row beat-ruler caption" aria-hidden="true">
        <span>4/4</span>
        {Array.from({ length: 16 }, (_, i) => (
          <span key={i} data-cursor={s.step === i}>
            {i % 4 === 0 ? i / 4 + 1 : ''}
          </span>
        ))}
      </div>
      <div
        role="group"
        aria-label="Шаги такта. Выбирай стрелками, переключай пробелом"
        className="steps"
        onKeyDown={(e) => {
          const ix = Number((e.target as HTMLElement).dataset.step)
          if (!Number.isInteger(ix)) return
          const target = (
            {
              ArrowLeft: ix % 16 ? ix - 1 : ix,
              ArrowRight: ix % 16 === 15 ? ix : ix + 1,
              ArrowUp: ix >= 16 ? ix - 16 : ix,
              ArrowDown: ix < 48 ? ix + 16 : ix,
              Home: ix - (ix % 16),
              End: ix - (ix % 16) + 15,
            } as Record<string, number>
          )[e.key]
          if (target === undefined) return
          e.preventDefault()
          cells.current[target]?.focus()
        }}
      >
        {s.rows.map((row, i) => (
          <div
            key={lanes[i]}
            className="beat-row"
            data-sound={rhythmSounds[i]}
            data-muted={s.muted[i]}
            data-lane={s.lane === i && !s.choosing}
          >
            <button
              className="lane"
              aria-pressed={!s.muted[i]}
              aria-label={lanes[i]}
              onClick={() => studio.mute(i)}
            >
              <Icon name={s.muted[i] ? 'volume-cross' : 'volume-loud'} iconStyle="linear" size="min" />
              <span>{lanes[i]}</span>
            </button>
            {row.map((on, j) => {
              const index = i * 16 + j
              return (
                <button
                  key={j}
                  aria-label={lanes[i] + ', шаг ' + (j + 1)}
                  aria-pressed={on}
                  className="step"
                  data-step={index}
                  data-current={j === s.step}
                  ref={(el) => {
                    cells.current[index] = el
                  }}
                  tabIndex={index === focus ? 0 : -1}
                  onFocus={() => setFocus(index)}
                  onClick={() => studio.toggle(i, j)}
                />
              )
            })}
          </div>
        ))}
      </div>
    </aside>
  )
}

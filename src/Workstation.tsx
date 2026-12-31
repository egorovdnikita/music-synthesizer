import { useState, useEffect, useSyncExternalStore, useRef, type ReactNode } from 'react'
import { Button } from '@box-ui/react'
import { Icon } from '@box-ui/icons'
import { Action, Range, Choice } from './controls'
import { tracks, caption, keys, modes, padEvent } from './score'
import { occupied, type Composer } from './composer'

const useScore = (c: Composer) => useSyncExternalStore(c.subscribe, c.getState)
export function Mode({ creating, change }: { creating: boolean; change: (v: boolean) => void }) {
  return (
    <Choice title="Режим" options={['Студия', 'Терменвокс']} value={!creating} change={(v) => change(!v)} />
  )
}
const shortcuts = [
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyF',
  'KeyG',
  'KeyH',
  'KeyJ',
  'KeyK',
]
export function StudioField({ composer: c, running }: { composer: Composer; running: boolean }) {
  const s = useScore(c)
  const controls = c.controls
  const tools = s.tools.split(','),
    hover = s.hover.split(',')
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement
      )
        return
      const i = shortcuts.indexOf(e.code)
      if (i !== -1) {
        e.preventDefault()
        c.playPad(i)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [c])
  return (
    <div className="performance" data-camera={running}>
      <div className="instruments" role="group" aria-label="Управление игрой">
        {controls.map((label, i) =>
          !running ? (
            i >= 2 && i < 6 ? (
              <Button
                key={i}
                size="xs"
                family="neutral"
                appearance={s.lane === i + 2 ? 'soft' : 'ghost'}
                aria-pressed={s.lane === i + 2}
                onClick={() => c.tool(i)}
              >
                {label}
              </Button>
            ) : null
          ) : (
            <button
              key={i}
              className="air"
              type="button"
              aria-pressed={
                s.arranging
                  ? undefined
                  : i === 0
                    ? s.armed
                    : i === 1
                      ? s.playing
                      : i >= 6
                        ? undefined
                        : s.lane === i + 2
              }
              data-over={tools.includes(String(i))}
              disabled={c.disabled(i)}
              onClick={() => c.tool(i)}
            >
              {label}
            </button>
          ),
        )}
      </div>
      <div className="pads" role="group" aria-label="Пэды для живой игры">
        {Array.from({ length: 12 }, (_, i) => {
          const pad = padEvent(i, s.lane, s.octave, s.song.scale, !!s.clip)
          const name = c.padName(i)
          const beat = s.playing ? s.song.bars[s.bar][pad.lane][s.step] : null
          const playing = beat && (i < 4 || beat.pitch === pad.pitch) && !s.song.muted[pad.lane]
          return (
            <button
              key={i}
              type="button"
              className="air pad"
              data-hit={!!s.flashes[i]}
              data-over={hover.includes(String(i))}
              data-sounding={!!playing}
              aria-label={'Сыграть · ' + name}
              onPointerDown={(e) => {
                if (e.button === 0) c.playPad(i)
              }}
              onClick={(e) => {
                if (e.detail === 0) c.playPad(i)
              }}
            >
              <span>{name}</span>
              <small className="caption">{shortcuts[i].slice(-1)}</small>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function StudioInspector({
  composer: c,
  mode,
  visible,
}: {
  composer: Composer
  mode: ReactNode
  visible: boolean
}) {
  const s = useScore(c)
  const song = s.song
  const file = useRef<HTMLInputElement>(null)
  const [mix, showMix] = useState(false)
  const [confirm, ask] = useState(false)
  const populated = song.bars.some(occupied)
  return (
    <aside aria-label="Параметры" className="panel inspector studio-inspector" inert={!visible}>
      {mode}
      <section className="beat-settings">
        <h3>Темп и ритм</h3>
        <Range
          label="Темп"
          min={60}
          max={180}
          unit="BPM"
          value={song.bpm}
          change={(bpm) => c.config({ bpm })}
        />
        <Range label="Свинг" max={60} value={song.swing} change={(swing) => c.config({ swing })} />
        <label className="tick">
          <input type="checkbox" checked={s.click} onChange={(e) => c.set({ click: e.target.checked })} />
          Метроном при записи
        </label>
      </section>
      <section>
        <h3>Тональность</h3>
        <div className="keypair">
          <select
            aria-label="Тоника"
            value={song.root}
            onChange={(e) => c.config({ root: +e.target.value }, true)}
          >
            {keys.map((k, i) => (
              <option value={i} key={k}>
                {k}
              </option>
            ))}
          </select>
          <select
            aria-label="Лад"
            value={song.scale}
            onChange={(e) => c.config({ scale: +e.target.value }, true)}
          >
            {modes.map((k, i) => (
              <option value={i} key={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
        <div className="octaves">
          <span>Октава</span>
          {['−1', '0', '+1'].map((o, i) => (
            <Button
              key={o}
              family="neutral"
              size="xs"
              appearance={s.octave === i ? 'soft' : 'ghost'}
              aria-pressed={s.octave === i}
              onClick={() => c.set({ octave: i })}
            >
              {o}
            </Button>
          ))}
        </div>
      </section>
      <section>
        <div className="subhead">
          <h3>Сэмпл</h3>
          {s.clip && (
            <Action
              small
              linear
              name="restart"
              label="Вернуть встроенный звук"
              side="top"
              onClick={() => void c.importClip()}
            />
          )}
        </div>
        <div className="clip-name caption" title={s.clip}>
          {s.clip || 'Встроенная маримба'}
        </div>
        <input
          type="file"
          hidden
          ref={file}
          accept="audio/*"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void c.importClip(f)
            e.target.value = ''
          }}
        />
        <Button
          fullWidth
          size="s"
          family="neutral"
          appearance="soft"
          startIcon={<Icon name="upload" iconStyle="linear" />}
          disabled={s.busy}
          onClick={() => file.current?.click()}
        >
          {s.clip ? 'Заменить сэмпл' : 'Загрузить свой звук'}
        </Button>
        <p className="caption muted">Первые 12 секунд делятся на 8 пэдов</p>
      </section>
      <section className="beat-settings">
        <button className="mix-open" aria-expanded={mix} onClick={() => showMix(!mix)}>
          Микшер <Icon name={mix ? 'arrow-up' : 'arrow-down'} size="3xs" iconStyle="linear" />
        </button>
        {mix &&
          tracks.map((label, i) => (
            <Range key={label} label={label} value={song.levels[i]} max={100} change={(v) => c.mixer(i, v)} />
          ))}
      </section>
      <section className="export">
        <Button
          fullWidth
          family="neutral"
          appearance="soft"
          size="s"
          startIcon={<Icon name="download" iconStyle="linear" />}
          disabled={s.busy || !populated}
          onClick={() => void c.download()}
        >
          Скачать трек WAV
        </Button>
        {confirm ? (
          <div className="confirm">
            <Button
              family="neutral"
              appearance="soft"
              size="xs"
              onClick={() => {
                c.newSong()
                ask(false)
              }}
            >
              Начать заново
            </Button>
            <Button family="neutral" appearance="ghost" size="xs" onClick={() => ask(false)}>
              Отмена
            </Button>
          </div>
        ) : (
          <Button size="xs" family="neutral" appearance="ghost" onClick={() => ask(true)}>
            Новый трек
          </Button>
        )}
        <span className="muted caption" role="status">
          {s.notice || 'Автосохранение в этом браузере'}
        </span>
      </section>
    </aside>
  )
}

type Editor = { lane: number; step: number; left: number; top: number }
export function Timeline({ composer: c }: { composer: Composer }) {
  const s = useScore(c)
  const [editing, edit] = useState<Editor | null>(null)
  const cells = useRef<(HTMLButtonElement | null)[]>([])
  const [focus, select] = useState(0)
  const { bars } = s.song,
    bar = bars[s.bar]
  const close = () => edit(null)
  useEffect(() => {
    if (!editing) return
    const outside = (e: Event) => {
      if (!(e.target as Element).closest('.pitch-editor')) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
        cells.current[editing.lane * 16 + editing.step]?.focus()
      }
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', outside)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', close)
    }
  }, [editing])
  useEffect(close, [s.bar])
  const track = (lane: number) => tracks[lane]
  return (
    <aside className="panel beats timeline" aria-label="Секвенсор трека">
      <div className="beat-head">
        <Action
          name={s.playing ? 'pause' : 'play'}
          label={s.playing ? 'Пауза' : 'Воспроизвести'}
          onClick={() => c.transport()}
          side="top"
          small
        />
        <span className="arm" data-armed={s.armed}>
          <Button
            size="xs"
            family="neutral"
            appearance={s.armed ? 'soft' : 'ghost'}
            aria-pressed={s.armed}
            startIcon={<Icon name="record-circle" />}
            onClick={() => c.set({ armed: !s.armed })}
          >
            {s.armed ? (s.playing ? 'Пишем' : 'Жду удар') : 'Запись'}
          </Button>
        </span>
        <span className="tempo">{s.song.bpm} BPM</span>
        <div className="navigation">
          <Action
            small
            linear
            side="top"
            name="arrow-left"
            label="Предыдущий такт"
            disabled={s.bar === 0}
            onClick={() => c.bar(s.bar - 1)}
          />
          <span className="bar-counter">
            <span>Такт </span>
            {s.bar + 1} / {bars.length}
          </span>
          <Action
            small
            linear
            side="top"
            name="arrow-right"
            label="Следующий такт"
            disabled={s.bar === bars.length - 1}
            onClick={() => c.bar(s.bar + 1)}
          />
          <Action
            small
            linear
            side="top"
            name="add"
            label="Добавить пустой такт"
            disabled={bars.length >= 128}
            onClick={() => c.insert()}
          />
          <Action
            small
            linear
            side="top"
            name="copy"
            label="Дублировать такт"
            disabled={bars.length >= 128}
            onClick={() => c.insert(true)}
          />
          <Action
            small
            linear
            side="top"
            name="repeat"
            label={s.loop ? 'Зациклен один такт. Играть весь трек' : 'Играет весь трек. Зациклить такт'}
            pressed={s.loop}
            onClick={() => c.set({ loop: !s.loop })}
          />
          <span className="mode-label caption">{s.loop ? 'Один такт' : 'Весь трек'}</span>
        </div>
        <div className="beat-actions">
          <Action
            small
            linear
            side="top"
            name="undo-left"
            label="Отменить правку"
            onClick={() => c.undo()}
            disabled={!s.canUndo}
          />
          <Action
            small
            linear
            side="top"
            name="eraser"
            label="Очистить такт"
            onClick={() => c.clear()}
            disabled={!occupied(bar)}
          />
          <Action
            small
            linear
            side="top"
            name="trash-bin"
            label="Удалить такт"
            onClick={() => c.clear(true)}
            disabled={bars.length === 1}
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
        className="steps"
        role="group"
        aria-label="Ноты и удары"
        onKeyDown={(e) => {
          const index = Number((e.target as HTMLElement).dataset.step)
          if (!Number.isInteger(index)) return
          const delta = (
            { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16 } as Record<string, number>
          )[e.key]
          if (delta) {
            e.preventDefault()
            cells.current[index + delta]?.focus()
          }
          if (e.key === 'Backspace' || e.key === 'Delete') {
            e.preventDefault()
            c.cell(Math.floor(index / 16), index % 16, null)
          }
        }}
      >
        {bar.map((row, i) => (
          <div className="beat-row" key={i} data-muted={s.song.muted[i]} data-lane={s.lane === i}>
            <button
              className="lane"
              onClick={() => c.mixer(i)}
              aria-pressed={!s.song.muted[i]}
              aria-label={track(i)}
            >
              <Icon name={s.song.muted[i] ? 'volume-cross' : 'volume-loud'} size="min" iconStyle="linear" />
              {track(i)}
            </button>
            {row.map((hit, j) => {
              const id = i * 16 + j
              const label = i >= 4 && hit ? caption(s.song, i, hit.pitch, !!s.clip) : ''
              return (
                <button
                  key={j}
                  className="step"
                  ref={(el) => {
                    cells.current[id] = el
                  }}
                  tabIndex={id === focus ? 0 : -1}
                  data-step={id}
                  data-current={s.step === j}
                  aria-label={track(i) + ', шаг ' + (j + 1) + (label ? ', ' + label : '')}
                  aria-pressed={!!hit}
                  onFocus={() => select(id)}
                  onClick={(e) => {
                    if (i < 4) c.cell(i, j, hit ? null : 0)
                    else {
                      const rect = e.currentTarget.getBoundingClientRect()
                      c.set({ lane: i })
                      edit({
                        lane: i,
                        step: j,
                        left: Math.min(innerWidth - 380, Math.max(12, rect.left - 155)),
                        top: rect.top - 10,
                      })
                    }
                  }}
                >
                  {label}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      {editing && (
        <div
          className="panel pitch-editor"
          role="dialog"
          aria-label="Выбор ноты"
          style={{ left: editing.left, top: editing.top }}
        >
          <div className="subhead">
            <strong>
              {track(editing.lane)} · Шаг {editing.step + 1}
            </strong>
            <Button
              size="xs"
              family="neutral"
              appearance="ghost"
              onClick={() => {
                c.cell(editing.lane, editing.step, null)
                close()
              }}
            >
              Убрать
            </Button>
          </div>
          <div className="pitch-options">
            {Array.from(
              { length: s.song.scale === 3 && !(editing.lane === 7 && s.clip) ? 12 : 8 },
              (_, k) => {
                const pad = k + 4,
                  pitch = padEvent(pad, editing.lane, s.octave, s.song.scale, !!s.clip).pitch
                return (
                  <Button
                    size="xs"
                    key={pad}
                    family="neutral"
                    appearance={bar[editing.lane][editing.step]?.pitch === pitch ? 'solid' : 'soft'}
                    onClick={() => {
                      c.cell(editing.lane, editing.step, pitch)
                      close()
                      cells.current[editing.lane * 16 + editing.step]?.focus()
                    }}
                  >
                    {c.padName(pad, editing.lane)}
                  </Button>
                )
              },
            )}
          </div>
        </div>
      )}
    </aside>
  )
}

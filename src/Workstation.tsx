import { commandSound, padSound, sounds } from './soundColor'
import { fingers, methodIds, methods } from './fingers'
import { useId, useState, useEffect, useSyncExternalStore, useRef, type ReactNode } from 'react'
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
  if (s.tuning)
    return (
      <div className="performance tuning-panel">
        <div className="tuning-head panel">
          <span className="caption played-label">{s.tuningStep + 1} / 5</span>
          <span role="status">{s.tuning}</span>
          <Button family="neutral" size="xs" appearance="ghost" onClick={() => c.cancelTuning()}>
            Отмена
          </Button>
        </div>
        <div className="tuning-hint caption muted">
          Звук и запись на паузе. Удерживай жест до заполнения кольца.
        </div>
      </div>
    )
  const fingerMode = s.method !== 'strike'
  const groups = s.groups.split(',')
  const selected = (group: number) => groups.includes(String(group))
  const control = (label: string, i: number) => (
    <button
      key={i}
      className="air"
      data-sound={commandSound(i, s.arranging, s.armed, s.playing)}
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
      {fingerMode && <span className="finger-key caption">{(i % 4) + 1}</span>}
      {label}
    </button>
  )
  const padButton = (i: number) => {
    const pad = padEvent(i, s.lane, s.octave, s.song.scale, !!s.clip)
    const name = c.padName(i)
    const beat = s.playing ? s.song.bars[s.bar][pad.lane][s.step] : null
    const playing =
      beat &&
      (i < 4 || beat.pitch === pad.pitch || beat.extra?.includes(pad.pitch)) &&
      !s.song.muted[pad.lane]
    const key = shortcuts[i].slice(-1)
    return (
      <button
        key={i}
        type="button"
        className="air pad"
        data-sound={sounds[pad.lane]}
        data-hit={!!s.flashes[i]}
        data-over={hover.includes(String(i))}
        data-sounding={!!playing}
        aria-label={'Сыграть · ' + name + (fingerMode ? ', ' + fingers[i % 4].toLowerCase() : '')}
        title={(fingerMode ? fingers[i % 4] + ' · ' : '') + 'Клавиша ' + key}
        onPointerDown={(e) => {
          if (e.button === 0) c.playPad(i)
        }}
        onClick={(e) => {
          if (e.detail === 0) c.playPad(i)
        }}
      >
        {fingerMode && <span className="finger-key caption">{(i % 4) + 1}</span>}
        <span>{name}</span>
        {!fingerMode && <small className="caption">{key}</small>}
      </button>
    )
  }
  return (
    <div className="performance" data-camera={running} data-fingers={fingerMode}>
      <div className="instruments" role="group" aria-label="Управление игрой">
        {!running
          ? tracks.slice(4).map((label, i) => (
              <Button
                key={label}
                family="neutral"
                size="xs"
                appearance={s.lane === i + 4 ? 'soft' : 'ghost'}
                aria-pressed={s.lane === i + 4}
                onClick={() => c.tool(i + 2)}
              >
                <span className="instrument-label" data-sound={sounds[i + 4]}>
                  <span className="sound-dot" aria-hidden="true" />
                  {label}
                </span>
              </Button>
            ))
          : fingerMode
            ? [0, 1].map((part) => (
                <div className="command-group" key={part} data-selected={selected(part + 3)}>
                  {controls.slice(part * 4, part * 4 + 4).map((label, i) => control(label, i + part * 4))}
                </div>
              ))
            : controls.map(control)}
      </div>
      <div className="pads" role="group" aria-label="Пэды для живой игры">
        {fingerMode
          ? [0, 1, 2].map((group) => (
              <div
                className="pad-group"
                key={group}
                data-sound={group === 0 ? 'snare' : sounds[s.lane]}
                data-selected={selected(group)}
              >
                <div className="group-label caption">
                  <span>
                    {group === 0 ? 'Ударные' : tracks[s.lane] + (group === 1 ? ' · 1–4' : ' · 5–8')}
                  </span>
                </div>
                <div className="pad-row">{Array.from({ length: 4 }, (_, i) => padButton(group * 4 + i))}</div>
              </div>
            ))
          : Array.from({ length: 12 }, (_, i) => padButton(i))}
      </div>
    </div>
  )
}

export function FingerGuide({ composer: c, running }: { composer: Composer; running: boolean }) {
  const s = useScore(c)
  const groups = s.groups.split(',')
  const tuned = s.tuned.includes(s.method)
  const id = useId()
  return (
    <>
      <h3 className="guide-title" id={id}>
        Способ игры
      </h3>
      <div className="choice playing-method" role="radiogroup" aria-labelledby={id}>
        {methodIds.map((m, i) => (
          <label key={m}>
            <input type="radio" name={id} checked={s.method === m} onChange={() => c.method(m)} />
            <span>{methods[i]}</span>
          </label>
        ))}
      </div>
      <div className="gesture-instruction">
        {s.method === 'touch'
          ? 'Коснись большим пальцем одного из четырёх. Разведи пальцы для повтора.'
          : s.method === 'bend'
            ? 'Согни палец к ладони и выпрями. Можно сгибать несколько сразу.'
            : 'Наведи ладонь на пэд и резко опусти её или сведи большой и указательный пальцы.'}
      </div>
      {s.method !== 'strike' && (
        <>
          <div className="finger-map" inert={!!s.tuning}>
            <div className="finger-line caption muted">
              <span>Палец</span>
              <span>Слева</span>
              <span>Центр</span>
              <span>Справа</span>
            </div>
            {fingers.map((f, i) => (
              <div className="finger-line" key={f}>
                <span>
                  <span className="finger-key caption">{i + 1}</span>
                  {f}
                </span>
                {[0, 1, 2].map((g) => {
                  const pad = i + 4 * g
                  return (
                    <button
                      key={g}
                      className="map-key caption"
                      data-sound={padSound(pad, s.lane)}
                      aria-label={f + ' · ' + c.padName(pad)}
                      data-selected={groups.includes(String(g))}
                      data-hit={!!s.flashes[pad] || s.hover.split(',').includes(String(pad))}
                      onClick={() => c.playPad(pad)}
                    >
                      {c.padName(pad)}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
          <div className="row shift-help">
            <Icon name="arrow-right" size="3xs" iconStyle="linear" />
            Сдвигай ладонь для смены группы
          </div>
          {running && (
            <div className="tuning-controls">
              <Button
                size="xs"
                family="neutral"
                appearance="soft"
                fullWidth
                disabled={s.armed || s.playing}
                onClick={() => (s.tuning ? c.cancelTuning() : c.startTuning())}
              >
                {s.tuning ? 'Отменить настройку' : tuned ? 'Настроить заново' : 'Настроить пальцы'}
              </Button>
              {tuned && !s.tuning && (
                <Action
                  name="restart"
                  small
                  side="top"
                  linear
                  label="Сбросить настройку пальцев"
                  onClick={() => c.clearTuning()}
                />
              )}
            </div>
          )}
        </>
      )}
      <h3 className="guide-title">Запись и инструменты</h3>
      <div className="row">
        <Icon name="arrow-up" iconStyle="linear" size="3xs" />
        {s.method === 'strike'
          ? 'Сведи пальцы над кнопкой вверху'
          : 'Подними точку выше пунктира. Выбери сторону и номер команды'}
      </div>
      <div className="row">
        <span className="record-icon">
          <Icon name="record" size="3xs" />
        </span>
        {s.method === 'strike'
          ? 'Для записи удерживай щипок над «Запись» до заполнения кольца'
          : 'Для записи вверху слева удерживай щипок № 1 до заполнения кольца'}
      </div>
      <div className="row extra-guide">
        <Icon name="music-notes" size="3xs" />В «Тактах» можно менять темп и добавлять такты
      </div>
    </>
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
          <h3 className="instrument-label" data-sound="sample">
            <span className="sound-dot" aria-hidden="true" />
            Сэмпл
          </h3>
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
            <Range
              key={label}
              label={label}
              sound={sounds[i]}
              value={song.levels[i]}
              max={100}
              change={(v) => c.mixer(i, v)}
            />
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
              family="status"
              status="negative"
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
        <span
          className="muted caption signal"
          data-status={s.notice ? s.noticeTone : undefined}
          role="status"
        >
          {s.notice || 'Автосохранение в этом браузере'}
        </span>
      </section>
    </aside>
  )
}

type Editor = { lane: number; step: number; left: number; top: number; multiple: boolean }
export function Timeline({ composer: c }: { composer: Composer }) {
  const s = useScore(c)
  const [editing, edit] = useState<Editor | null>(null)
  const cells = useRef<(HTMLButtonElement | null)[]>([])
  const [focus, select] = useState(0)
  const { bars } = s.song,
    bar = bars[s.bar]
  const close = () => edit(null)
  const finish = () => {
    if (editing) cells.current[editing.lane * 16 + editing.step]?.focus()
    close()
  }
  const selected = editing ? bar[editing.lane][editing.step] : null
  const pitches = selected ? [selected.pitch, ...(selected.extra ?? [])] : []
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
    <aside
      className="panel beats timeline"
      data-recording={s.armed && s.playing}
      aria-label="Секвенсор трека"
      inert={!!s.tuning}
    >
      <div className="beat-head">
        <Action
          name={s.playing ? 'pause' : 'play'}
          status="positive"
          label={s.playing ? 'Пауза' : 'Воспроизвести'}
          onClick={() => c.transport()}
          side="top"
          small
        />
        <span className="arm" data-armed={s.armed}>
          <Button
            size="xs"
            family="status"
            status={s.armed && !s.playing ? 'warning' : 'negative'}
            appearance={s.armed ? 'soft' : 'ghost'}
            aria-pressed={s.armed}
            startIcon={<Icon name="record" />}
            onClick={() => c.set({ armed: !s.armed })}
          >
            {c.recordLabel}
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
            status={bars.length > 1 ? 'negative' : undefined}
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
          <div
            className="beat-row"
            data-sound={sounds[i]}
            key={i}
            data-muted={s.song.muted[i]}
            data-lane={s.lane === i}
          >
            <button
              className="lane"
              onClick={() => c.mixer(i)}
              aria-pressed={!s.song.muted[i]}
              aria-label={track(i)}
            >
              <Icon name={s.song.muted[i] ? 'volume-cross' : 'volume-loud'} size="min" iconStyle="linear" />
              <span>{track(i)}</span>
            </button>
            {row.map((hit, j) => {
              const id = i * 16 + j
              const labels =
                i >= 4 && hit
                  ? [hit.pitch, ...(hit.extra ?? [])].map((p) => caption(s.song, i, p, !!s.clip))
                  : []
              const label = labels.length > 1 ? labels.length + '×' : (labels[0] ?? '')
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
                  title={labels.length > 1 ? labels.join(' + ') : undefined}
                  aria-label={track(i) + ', шаг ' + (j + 1) + (label ? ', ' + labels.join(' + ') : '')}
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
                        multiple: !!hit?.extra?.length,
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
          data-sound={sounds[editing.lane]}
          role="dialog"
          aria-label="Выбор ноты"
          style={{ left: editing.left, top: editing.top }}
        >
          <div className="subhead">
            <strong className="instrument-label">
              <span className="sound-dot" aria-hidden="true" />
              {track(editing.lane)} · Шаг {editing.step + 1}
            </strong>
            <Button
              size="xs"
              family="neutral"
              appearance="ghost"
              onClick={() => {
                c.cell(editing.lane, editing.step, null)
                finish()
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
                    family={pitches.includes(pitch) ? 'accent' : 'neutral'}
                    appearance={pitches.includes(pitch) ? 'solid' : 'soft'}
                    aria-pressed={pitches.includes(pitch)}
                    disabled={editing.multiple && pitches.length === 8 && !pitches.includes(pitch)}
                    onClick={() => {
                      c.cell(editing.lane, editing.step, pitch, editing.multiple)
                      if (!editing.multiple) finish()
                    }}
                  >
                    {c.padName(pad, editing.lane)}
                  </Button>
                )
              },
            )}
          </div>
          <div className="subhead">
            <label className="tick">
              <input
                type="checkbox"
                checked={editing.multiple}
                onChange={(e) => edit({ ...editing, multiple: e.target.checked })}
              />
              Несколько нот
            </label>
            <Button size="xs" family="neutral" appearance="soft" onClick={finish}>
              Готово
            </Button>
          </div>
        </div>
      )}
    </aside>
  )
}

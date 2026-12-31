import { useEffect, useRef, useState, type RefObject } from 'react'
import { BeatSettings } from './BeatPanel'
import type { Studio } from './studio'
import { Button } from '@box-ui/react'
import { Icon, type IconName } from '@box-ui/icons'
import { Action, Choice, Range, Tabs } from './controls'
import { defaults, note, type Settings } from './gesture.ts'
import type { Session, Status } from './session'

export const hints = {
  idle: 'Включи камеру, чтобы начать',
  permission: 'Разреши доступ к камере в браузере',
  loading: 'Настраиваем распознавание…',
  ready: 'Покажи ладонь и разведи большой и указательный пальцы',
  closed: 'Разведи пальцы для звука',
  quiet: 'Звук выключен',
  resting: 'Разведи пальцы для звука',
  playing: 'Покажи вторую ладонь, чтобы добавить бит',
  duo: 'Разведи пальцы второй руки в ритм. Удар повторится в следующем такте',
  rhythm: 'Верни первую руку для мелодии',
  lost: '',
  return: 'Верни руку в кадр',
  narrow: 'Поверни ладонь к камере',
}
export function SessionBar({ status }: { status: Status }) {
  const { phase, error } = status
  const label = error
    ? 'Ошибка запуска'
    : phase === 'idle'
      ? 'Камера выключена'
      : phase === 'permission'
        ? 'Ждём разрешения'
        : phase === 'loading'
          ? 'Камера включена · Настройка'
          : 'Камера включена'
  const statusRef = useRef<HTMLSpanElement>(null)
  const [clipped, clip] = useState(false)
  useEffect(() => {
    const node = statusRef.current!
    const check = () => clip(node.scrollWidth > node.clientWidth)
    const observer = new ResizeObserver(check)
    observer.observe(node)
    return () => observer.disconnect()
  }, [label])
  return (
    <div className="pill session">
      <div className="mark">
        <Icon name="soundwave" size="3xs" />
      </div>
      <strong>Эфир</strong>
      <span>·</span>
      <span className="status" ref={statusRef} tabIndex={clipped ? 0 : undefined} role="status">
        {label}
      </span>
      {clipped && (
        <span className="tip caption" aria-hidden="true">
          {label}
        </span>
      )}
    </div>
  )
}
export function TransportBar({
  running,
  pending,
  muted,
  mute,
  stop,
}: {
  running: boolean
  pending: boolean
  muted: boolean
  mute: () => void
  stop: () => void
}) {
  const [full, setFull] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const update = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  return (
    <div className="pill transport">
      <Action
        name={muted ? 'volume-cross' : 'volume-loud'}
        label={muted ? 'Включить звук' : 'Выключить звук'}
        disabled={!running || pending}
        pressed={muted}
        onClick={mute}
        small
        side="bottom"
      />
      <Action
        name={full ? 'quit-full-screen' : 'full-screen'}
        pressed={full}
        label={full ? 'Выйти из полного экрана' : 'Полный экран'}
        onClick={() =>
          void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() =>
            setFull(!!document.fullscreenElement),
          )
        }
        small
        linear
        side="bottom"
      />
      <Button
        family="neutral"
        appearance="ghost"
        size="xs"
        startIcon={<Icon name="stop" />}
        disabled={!running}
        onClick={stop}
      >
        Стоп
      </Button>
    </div>
  )
}
export const tools = { guide: true, video: false, wave: true, beats: true, inspector: true }
const actions: [keyof typeof tools, IconName, string][] = [
  ['guide', 'question-circle', 'Как играть'],
  ['video', 'videocamera', 'Показать видео'],
  ['wave', 'soundwave', 'Осциллограмма'],
  ['beats', 'music-library', 'Секвенсор'],
  ['inspector', 'tuning-2', 'Параметры'],
]
export function ToolRail({
  active,
  toggle,
}: {
  active: typeof tools
  toggle: (k: keyof typeof tools) => void
}) {
  return (
    <nav className="panel rail" aria-label="Инструменты">
      {actions.map(([key, name, label]) => (
        <Action key={key} name={name} pressed={active[key]} label={label} onClick={() => toggle(key)} />
      ))}
    </nav>
  )
}
const gestures: [IconName, string][] = [
  ['arrow-up', 'Выше рука — выше нота'],
  ['arrow-right', 'Правее — ярче тембр'],
  ['volume-cross', 'Сведи пальцы, чтобы убрать ноту'],
]
const commands = [
  ['Выключить или вернуть звук', 'Пробел'],
  ['Закрыть регулятор', 'Esc'],
  ['Остановить игру', 'Esc'],
  ['Перейти к действию', 'Tab'],
  ['Сменить вкладку', '← →'],
]
export function GuidePanel({
  creating,
  visible,
  status,
  hint,
}: {
  creating: boolean
  visible: boolean
  status: Status
  hint: string
}) {
  const [tab, setTab] = useState(0)
  const hand =
    status.phase === 'duo'
      ? 'Две руки в кадре'
      : status.phase === 'rhythm'
        ? 'Рука бита в кадре'
        : ['closed', 'quiet', 'playing', 'resting'].includes(status.phase)
          ? 'Рука в кадре'
          : status.phase === 'narrow'
            ? 'Ладонь не видна целиком'
            : 'Руки нет в кадре'
  return (
    <aside className="panel guide" inert={!visible} aria-label="Как играть">
      <Tabs labels={['Жесты', 'Управление']} index={tab} select={setTab}>
        {!tab && creating ? (
          <>
            <h3 className="guide-title">Играй любой рукой</h3>
            <div className="row">
              <Icon name="arrow-right" iconStyle="linear" size="3xs" />
              Наведи ладонь на пэд внизу. Слева ударные, справа ноты
            </div>
            <div className="row">
              <Icon name="arrow-down" iconStyle="linear" size="3xs" />
              Резко опусти ладонь или сведи большой и указательный пальцы
            </div>
            <div className="row">
              <Icon name="pulse" size="3xs" />
              Чем быстрее взмах, тем громче удар
            </div>
            <h3 className="guide-title">Собери свой трек</h3>
            <div className="row">
              <Icon name="record-circle" size="3xs" />
              Выбери «Запись». Первый удар запустит такт
            </div>
            <div className="row">
              <Icon name="repeat" size="3xs" />
              Добавляй партии по кругу. Отключи запись для импровизации
            </div>
            <div className="row">
              <Icon name="music-notes" size="3xs" />
              Щипок в верхней полосе выбирает инструмент. В «Тактах» можно менять темп и добавлять такты
            </div>
          </>
        ) : !tab ? (
          <>
            <h3 className="guide-title">Первая рука · Мелодия</h3>
            {gestures.map(([icon, label]) => (
              <div className="row" key={icon}>
                <Icon name={icon} size="3xs" iconStyle={icon === 'volume-cross' ? 'bold' : 'linear'} />
                {label}
              </div>
            ))}
            <h3 className="guide-title">Вторая рука · Бит</h3>
            <div className="row">
              <Icon name="play" size="3xs" />
              Раскрой ладонь для бита
            </div>
            <div className="row">
              <Icon name="slider-vertical" size="3xs" />
              Выбери инструмент по высоте
            </div>
            <div className="row">
              <Icon name="pulse" size="3xs" />
              Быстро сведи и разведи пальцы, чтобы добавить или убрать удар
            </div>
            <div className="row">
              <Icon name="music-library" size="3xs" />
              Удерживай щипок. По вертикали — ритм, по горизонтали — темп
            </div>
            <div className="row">
              <Icon name="pause" size="3xs" />
              Убери вторую руку для паузы
            </div>
          </>
        ) : (
          commands.map(([label, key]) => (
            <div className="row" key={label}>
              {label}
              <kbd className="caption">{key}</kbd>
            </div>
          ))
        )}
      </Tabs>
      <div className="guide-note">
        <div className="caption">{hand}</div>
        {hint}
      </div>
    </aside>
  )
}

type Edit = (s: Partial<Settings>) => void
function Readout({ session }: { session: RefObject<Session | null> }) {
  const [hz, set] = useState(0)
  useEffect(() => {
    const read = () => set(session.current?.voice?.hz ?? 0)
    read()
    if (!session.current) return
    const id = setInterval(read, 80)
    return () => clearInterval(id)
  }, [session])
  return (
    <div className="pair">
      <div className="field">
        <span>Нота</span>
        {hz ? note(hz) : '—'}
      </div>
      <div className="field">
        <span>Частота</span>
        {hz ? Math.round(hz) + ' Гц' : '—'}
      </div>
    </div>
  )
}
export function Inspector({
  mode,
  studio,
  visible,
  session,
  settings: s,
  edit,
  running,
}: {
  visible: boolean
  session: RefObject<Session | null>
  mode: React.ReactNode
  studio: Studio
  settings: Settings
  edit: Edit
  running: boolean
}) {
  return (
    <aside className="panel inspector" aria-label="Параметры" inert={!visible}>
      {mode}
      <section>
        <h2>Звук</h2>
        <Readout key={String(running)} session={session} />
      </section>
      <Choice
        title="Тембр"
        options={['Мягкий', 'Яркий']}
        value={s.bright}
        change={(bright) => edit({ bright })}
      />
      <Choice
        title="Высота"
        options={['Плавно', 'По нотам']}
        value={s.discrete}
        change={(discrete) => edit({ discrete })}
      />
      <section>
        <h3>Эффекты</h3>
        <Range label="Эхо" value={s.echo} max={40} change={(echo) => edit({ echo })} />
      </section>
      <section>
        <h3>Отклик</h3>
        <Range
          label="Сглаживание"
          min={15}
          max={80}
          unit="мс"
          step={5}
          value={s.smoothing}
          change={(smoothing) => edit({ smoothing })}
        />
      </section>
      <BeatSettings studio={studio} />
      <section>
        <Button
          size="s"
          fullWidth
          family="neutral"
          appearance="soft"
          startIcon={<Icon name="restart" iconStyle="linear" />}
          onClick={() => {
            studio.reset()
            edit({ ...defaults, muted: s.muted })
          }}
        >
          Сбросить настройки
        </Button>
      </section>
    </aside>
  )
}
export function LevelControl({
  volume,
  edit,
  open,
  toggle,
}: {
  volume: number
  edit: Edit
  open: boolean
  toggle: (v: boolean) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    ref.current?.querySelector('input')?.focus()
    const dismiss = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) toggle(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open, toggle])
  return (
    <div className="pill level" ref={ref}>
      <Action
        name="minus"
        label="Тише"
        side="top"
        linear
        disabled={!volume}
        onClick={() => edit({ volume: Math.max(0, volume - 5) })}
      />
      <button
        className="percent"
        aria-label={'Громкость ' + volume + ' %'}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {volume} %
      </button>
      <Action
        name="add"
        label="Громче"
        side="top"
        linear
        disabled={volume === 100}
        onClick={() => edit({ volume: Math.min(100, volume + 5) })}
      />
      {open && (
        <div className="panel popup">
          <Range label="Громкость" max={100} value={volume} change={(volume) => edit({ volume })} />
        </div>
      )}
    </div>
  )
}

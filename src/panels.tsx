import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { FingerGuide } from './Workstation'
import type { Composer } from './composer'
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
  const tone = error
    ? 'negative'
    : phase === 'idle'
      ? undefined
      : phase === 'permission' || phase === 'loading'
        ? 'warning'
        : 'positive'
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
      <span className="camera-dot signal" data-status={tone} aria-hidden="true" />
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
  children,
  running,
  pending,
  muted,
  mute,
  stop,
}: {
  children: ReactNode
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
        status={muted && running ? 'warning' : undefined}
        onClick={mute}
        small
        side="bottom"
      />
      {children}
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
  focus,
  stage,
  active,
  toggle,
}: {
  focus: () => void
  stage: boolean
  active: typeof tools
  toggle: (k: keyof typeof tools) => void
}) {
  return (
    <nav className="pill rail" aria-label="Инструменты">
      {actions.map(([key, name, label]) => (
        <Action
          key={key}
          name={name}
          side="bottom"
          pressed={active[key]}
          label={label}
          onClick={() => toggle(key)}
        />
      ))}
      <Action
        name={stage ? 'minimize-square' : 'maximize-square'}
        side="bottom"
        linear
        pressed={stage}
        label={stage ? 'Вернуть панели' : 'Развернуть инструмент'}
        onClick={focus}
      />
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
  composer,
  creating,
  visible,
  status,
  hint,
}: {
  composer: Composer
  creating: boolean
  visible: boolean
  status: Status
  hint: string
}) {
  const [tab, setTab] = useState(0)
  const feedback = useSyncExternalStore(composer.subscribe, () => composer.snapshot.feedback)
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
          <FingerGuide
            composer={composer}
            running={!['idle', 'permission', 'loading'].includes(status.phase)}
          />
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
          (creating
            ? [
                ['Ударные', '1 – 4'],
                ['Пэды в центре', 'A S D F'],
                ['Пэды справа', 'G H J K'],
                ['Убрать шаг', 'Delete'],
                ...commands,
              ]
            : commands
          ).map(([label, key]) => (
            <div className="row" key={label}>
              {label}
              <kbd className="caption">{key}</kbd>
            </div>
          ))
        )}
      </Tabs>
      <div className="guide-note">
        <div
          className="caption signal"
          data-status={
            ['duo', 'rhythm', 'closed', 'quiet', 'playing', 'resting'].includes(status.phase)
              ? 'positive'
              : ['narrow', 'return'].includes(status.phase)
                ? 'warning'
                : undefined
          }
        >
          {hand}
        </div>
        {creating && feedback ? <span className="played-label">{feedback}</span> : hint}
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
    <div className="level" ref={ref} role="group" aria-label="Громкость">
      <Action
        name="minus"
        label="Тише"
        side="bottom"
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
        side="bottom"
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

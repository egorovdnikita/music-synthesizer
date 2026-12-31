import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { BoxUIProvider, Button } from '@box-ui/react'
import { Icon } from '@box-ui/icons'
import '@box-ui/react/styles.css'
import './style.css'
import {
  GuidePanel,
  Inspector,
  LevelControl,
  SessionBar,
  ToolRail,
  TransportBar,
  hints,
  tools,
} from './panels'
import { Session, type Status } from './session'
import { cancelPreparation, prepareVision } from './recognition'
import { defaults, type Settings } from './gesture'
import { errors } from './camera'
import { mountCanvas } from './draw'

import { Studio } from './studio'
import { Composer } from './composer'
import { StudioField, StudioInspector, Timeline, Mode } from './Workstation'
import { BeatPanel } from './BeatPanel'

function App() {
  const [composer] = useState(() => new Composer())
  const [creating, mode] = useState(true)
  const activeAudio = useSyncExternalStore(composer.subscribe, () => composer.snapshot.active)
  useEffect(() => {
    void composer.restoreClip()
    window.addEventListener('pagehide', composer.persist)
    return () => window.removeEventListener('pagehide', composer.persist)
  }, [composer])
  const [studio] = useState(() => new Studio())
  const preview = useSyncExternalStore(studio.subscribe, () => studio.snapshot.mode === 'preview')

  const [status, setStatus] = useState<Status>({
    phase: 'idle',
    error: window.isSecureContext ? undefined : 'insecure',
  })
  const [s, set] = useState(defaults)
  const [active, toggle] = useState(tools)
  const method = useSyncExternalStore(composer.subscribe, () => composer.snapshot.method)
  const tuning = useSyncExternalStore(composer.subscribe, () => !!composer.snapshot.tuning)
  const [beforeStage, saveStage] = useState<typeof tools | null>(null)
  const focus = () => {
    if (beforeStage) {
      toggle({ ...beforeStage, video: active.video, wave: active.wave })
      saveStage(null)
    } else {
      saveStage(active)
      toggle({ ...active, guide: false, beats: false, inspector: false })
    }
  }
  const [open, popup] = useState(false)
  const session = useRef<Session | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { phase, error, blocked } = status
  const running = phase !== 'idle',
    pending = phase === 'permission' || phase === 'loading'
  const options = useRef({ wave: true, silent: false })
  const edit = (patch: Partial<Settings>) => {
    const next = { ...s, ...patch }
    if (session.current) session.current.configure(next)
    else if (creating) composer.configure(next)
    else studio.configure(next)
    set(next)
  }
  const mute = () => edit({ muted: !s.muted })
  const stop = () => {
    cancelPreparation()
    session.current?.stop()
    studio.stopPreview()
    composer.stop()
  }
  const togglePreview = () => {
    if (studio.previewing) studio.stopPreview()
    else studio.preview(s)
  }
  function start() {
    if (session.current) return
    studio.stopPreview()
    composer.stop()
    try {
      session.current = new Session(
        video.current!,
        s,
        studio,
        (next) => {
          if (next.phase === 'idle') session.current = null
          setStatus(next)
        },
        creating ? composer : undefined,
      )
    } catch {
      setStatus({ phase: 'idle', error: 'audio' })
    }
  }
  useEffect(() => {
    options.current = { wave: active.wave, silent: !!blocked || s.muted || !s.volume }
  }, [active.wave, s.muted, s.volume, blocked])
  useEffect(
    () =>
      mountCanvas(
        canvas.current!,
        video.current!,
        () => session.current,
        () => options.current,
        studio,
        creating ? composer : undefined,
      ),
    [running, preview, studio, creating, composer, activeAudio, method],
  )
  useEffect(() => {
    const connection = (
      navigator as Navigator & { connection?: { saveData: boolean; effectiveType: string } }
    ).connection
    // Дать студии отрисоваться. На очень медленной сети или в режиме
    // экономии трафика скачивать модель только по запросу.
    const idle = requestAnimationFrame(() => {
      if (
        document.hidden ||
        session.current ||
        connection?.saveData ||
        connection?.effectiveType?.endsWith('2g')
      )
        return
      prepareVision()
    })
    function hide() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', stop)
    return () => {
      cancelAnimationFrame(idle)
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.metaKey || e.ctrlKey) return
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        if (open) {
          popup(false)
          document.querySelector<HTMLButtonElement>('.percent')?.focus()
        } else if (tuning) composer.cancelTuning()
        else if (!document.fullscreenElement) stop()
      }
      if (
        e.code === 'Space' &&
        (running || preview || activeAudio) &&
        !pending &&
        !(e.target as Element).closest('button,input,select,textarea,[contenteditable]')
      ) {
        e.preventDefault()
        mute()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const hint = error
    ? errors[error]
    : creating && phase === 'ready'
      ? method === 'strike'
        ? 'Покажи ладонь и ударь вниз над пэдом'
        : 'Покажи раскрытую ладонь'
      : creating && phase === 'idle'
        ? 'Играй с камеры или нажимай на пэды'
        : creating && (phase === 'playing' || phase === 'duo')
          ? method === 'strike'
            ? 'Сведи большой и указательный пальцы или резко опусти ладонь'
            : method === 'bend'
              ? 'Согни один из четырёх пальцев'
              : 'Сомкни два пальца для звука'
          : hints[phase]
  const switcher = (
    <Mode
      creating={creating}
      change={(value) => {
        if (value === creating) return
        stop()
        mode(value)
        composer.configure(s)
      }}
    />
  )
  const blockedAudio = running && !pending && blocked
  return (
    <main
      data-creating={creating}
      data-guide={active.guide}
      data-inspector={active.inspector}
      data-beats={active.beats}
    >
      <div className="playfield">
        <video ref={video} muted playsInline className={active.video ? 'visible' : ''} />
        <canvas ref={canvas} aria-hidden="true" />
        {creating && <StudioField composer={composer} running={running && !pending} />}
        {!tuning && (
          <div className="prompt" aria-live="polite">
            {!running && error !== 'insecure' ? (
              <Button
                size="m"
                family="accent"
                appearance="solid"
                startIcon={<Icon name="videocamera" />}
                onClick={start}
              >
                {error ? 'Повторить' : 'Включить камеру'}
              </Button>
            ) : blockedAudio ? (
              <Button size="m" onClick={() => session.current?.resume()}>
                Включить звук
              </Button>
            ) : (
              phase !== 'playing' &&
              phase !== 'resting' &&
              phase !== 'duo' &&
              phase !== 'rhythm' && (
                <span className={error ? 'error' : ''} data-status={error ? 'negative' : undefined}>
                  {hint}
                  {phase === 'loading' && !!status.progress && status.progress < 100 && (
                    <span aria-hidden="true"> {status.progress} %</span>
                  )}
                </span>
              )
            )}
          </div>
        )}
        <div className="below" aria-live="polite">
          {pending ? (
            <Button family="neutral" size="xs" appearance="ghost" onClick={stop}>
              Отмена
            </Button>
          ) : (
            !running &&
            error !== 'insecure' &&
            (error ? (
              <span data-status="negative" className="error">
                {hint}
              </span>
            ) : (
              'Кадры обрабатываются на этом устройстве'
            ))
          )}
        </div>
      </div>
      <SessionBar status={status} />
      <TransportBar
        running={running || preview || activeAudio}
        pending={pending}
        stop={stop}
        muted={s.muted}
        mute={mute}
      >
        <LevelControl volume={s.volume} edit={edit} open={open} toggle={popup} />
      </TransportBar>
      <ToolRail
        stage={!!beforeStage}
        focus={focus}
        active={active}
        toggle={(k) => {
          if (k !== 'video' && k !== 'wave') saveStage(null)
          toggle({ ...active, [k]: !active[k] })
        }}
      />
      <GuidePanel
        composer={composer}
        creating={creating}
        visible={active.guide}
        status={status}
        hint={tuning ? 'Идёт настройка пальцев' : hint}
      />
      {active.beats && creating && <Timeline composer={composer} />}
      {active.beats && !creating && (
        <BeatPanel studio={studio} camera={running} togglePreview={togglePreview} />
      )}
      {creating ? (
        <StudioInspector composer={composer} mode={switcher} visible={active.inspector} />
      ) : (
        <Inspector
          mode={switcher}
          studio={studio}
          visible={active.inspector}
          session={session}
          settings={s}
          edit={edit}
          running={running}
        />
      )}
    </main>
  )
}
const media = matchMedia('(min-width:1440px)')
function Root() {
  const [lg, set] = useState(media.matches)
  useEffect(() => {
    const resize = () => set(media.matches)
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  return (
    <BoxUIProvider
      target="root"
      theme="dark"
      accent="indigo"
      radius="high"
      font="inter-tight"
      iconStyle="bold"
      device={lg ? 'lg' : 'md'}
    >
      <App />
    </BoxUIProvider>
  )
}
createRoot(document.getElementById('root')!).render(<Root />)

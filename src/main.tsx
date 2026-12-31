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
import { defaults, type Settings } from './gesture'
import { errors } from './camera'
import { mountCanvas } from './draw'

import { Studio } from './studio'
import { BeatPanel } from './BeatPanel'

function App() {
  const [studio] = useState(() => new Studio())
  const preview = useSyncExternalStore(studio.subscribe, () => studio.snapshot.mode === 'preview')

  const [status, setStatus] = useState<Status>({
    phase: 'idle',
    error: window.isSecureContext ? undefined : 'insecure',
  })
  const [s, set] = useState(defaults)
  const [active, toggle] = useState(tools)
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
    else studio.configure(next)
    set(next)
  }
  const mute = () => edit({ muted: !s.muted })
  const stop = () => {
    session.current?.stop()
    studio.stopPreview()
  }
  const togglePreview = () => {
    if (studio.previewing) studio.stopPreview()
    else studio.preview(s)
  }
  function start() {
    if (session.current) return
    studio.stopPreview()
    try {
      session.current = new Session(video.current!, s, studio, (next) => {
        if (next.phase === 'idle') session.current = null
        setStatus(next)
      })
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
      ),
    [running, preview, studio],
  )
  useEffect(() => {
    function hide() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.metaKey || e.ctrlKey) return
      if (e.key === 'Escape') {
        if (open) {
          popup(false)
          document.querySelector<HTMLButtonElement>('.percent')?.focus()
        } else if (!document.fullscreenElement) stop()
      }
      if (
        e.code === 'Space' &&
        (running || preview) &&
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
  const hint = error ? errors[error] : hints[phase]
  const blockedAudio = running && !pending && blocked
  return (
    <main data-guide={active.guide} data-inspector={active.inspector} data-beats={active.beats}>
      <div className="playfield">
        <video ref={video} muted playsInline className={active.video ? 'visible' : ''} />
        <canvas ref={canvas} aria-hidden="true" />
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
              </span>
            )
          )}
        </div>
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
      <TransportBar running={running || preview} pending={pending} stop={stop} muted={s.muted} mute={mute} />
      <ToolRail active={active} toggle={(k) => toggle({ ...active, [k]: !active[k] })} />
      <GuidePanel visible={active.guide} status={status} hint={hint} />
      {active.beats && <BeatPanel studio={studio} camera={running} togglePreview={togglePreview} />}
      <Inspector
        studio={studio}
        visible={active.inspector}
        session={session}
        settings={s}
        edit={edit}
        running={running}
      />
      <LevelControl volume={s.volume} edit={edit} open={open} toggle={popup} />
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
      accent="monochrome"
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

import type { Composer } from './composer.ts'
import { Synth } from './audio.ts'
import { cameraError, capture, release, type Failure } from './camera.ts'
import { stale, type Settings, type Voice } from './gesture.ts'
import { DuoTracker, type Candidate } from './duo.ts'
import type { Studio } from './studio.ts'
import { cancelPreparation, prepareVision, Recognition } from './recognition.ts'

export type Phase =
  | 'idle'
  | 'permission'
  | 'loading'
  | 'ready'
  | 'closed'
  | 'quiet'
  | 'resting'
  | 'playing'
  | 'duo'
  | 'rhythm'
  | 'lost'
  | 'return'
  | 'narrow'
export type Status = { phase: Phase; blocked?: boolean; error?: Failure; progress?: number }
export class Session {
  private controller = new AbortController()
  private stream?: MediaStream
  private recognition?: Recognition
  private tracker = new DuoTracker()
  readonly studio: Studio
  readonly composer?: Composer
  beat: Voice | null = null
  private phase: Phase = 'permission'
  private played = false
  private found = false
  private blocked = false
  private timeout?: number
  private lostTimer?: number
  private stalled?: number
  private audio: Synth
  private video: HTMLVideoElement
  private notify: (s: Status) => void
  private settings: Settings
  voice: Voice | null = null
  get analyser() {
    return this.audio.analyser
  }
  constructor(
    video: HTMLVideoElement,
    settings: Settings,
    studio: Studio,
    notify: (s: Status) => void,
    composer?: Composer,
  ) {
    this.studio = studio
    this.video = video
    this.settings = settings
    this.notify = notify
    this.audio = new Synth()
    this.audio.context.onstatechange = () => this.checkAudio()
    this.resume()
    this.composer = composer
    if (composer) composer.attach(this.audio, settings)
    else this.studio.attach(this.audio, settings)
    notify({ phase: this.phase })
    // При мгновенном клике загрузка идёт уже во время запроса разрешения.
    prepareVision()
    void this.start()
  }
  private checkAudio() {
    if (this.controller.signal.aborted) return
    const blocked = this.audio.context.state !== 'running'
    if (this.blocked !== blocked) {
      this.blocked = blocked
      this.notify({ phase: this.phase, blocked })
    }
  }
  resume() {
    void this.audio.context.resume().then(
      () => this.checkAudio(),
      () => this.checkAudio(),
    )
  }
  private state(phase: Phase) {
    if (this.phase === phase) return
    this.phase = phase
    this.notify({ phase, blocked: this.blocked })
  }
  private async start() {
    const { signal } = this.controller
    try {
      const stream = await capture(signal)
      if (!stream) return
      if (signal.aborted) {
        release(stream)
        return
      }
      this.stream = stream
      const track = stream.getVideoTracks()[0]
      if (!track || track.readyState === 'ended') return this.stop('missing')
      track.addEventListener('mute', () => this.stop('missing'), { signal })
      track.addEventListener('ended', () => this.stop('missing'), { signal })
      stream.addEventListener('inactive', () => this.stop('missing'), { signal })
      this.state('loading')
      this.video.srcObject = stream
      await this.video.play()
    } catch (error) {
      this.stop(cameraError(error))
      return
    }
    if (signal.aborted) return
    try {
      this.recognition = new Recognition(
        this.video,
        () => {
          this.checkAudio()
          this.state('ready')
          this.watch()
        },
        this.update,
        () => this.stop('model'),
        (progress) => this.notify({ phase: 'loading', progress, blocked: this.blocked }),
      )
    } catch {
      this.stop('model')
    }
  }
  private watch() {
    clearTimeout(this.stalled)
    this.stalled = window.setTimeout(() => this.stop(this.video.readyState < 2 ? 'missing' : 'model'), 15000)
  }
  private lost = () => {
    this.composer?.lost()
    this.studio.lost()
    this.beat = null
    this.audio.silence()
    this.voice = null
    if (!this.found) {
      this.state('ready')
      return
    }
    if (this.lostTimer === undefined) {
      this.state('lost')
      this.lostTimer = window.setTimeout(() => this.state('return'), 700)
    }
  }
  private update = (hands: Candidate[], w: number, h: number, start: number) => {
    this.watch()
    if (stale(performance.now() - start)) {
      this.tracker.reset()
      this.lost()
      return
    }
    const { melody, beat, narrow } = this.tracker.update(hands, w, h, start, this.settings, !!this.composer)
    // Одиночное перекрытие кистей не прерывает такт. Таймер от последней
    // надёжной пары всё равно заглушит звук через 100 мс.
    if (this.composer && !melody && !beat && !narrow && (this.voice || this.beat)) return
    clearTimeout(this.timeout)
    this.voice = melody
    this.beat = beat
    if (this.composer) {
      if (melody || beat) this.composer.update([melody, beat], start)
      else this.composer.lost()
    } else {
      this.audio.play(melody, this.settings)
      this.studio.hand(beat, start)
    }
    if (!melody && !beat) {
      if (!narrow) {
        this.lost()
        return
      }
      clearTimeout(this.lostTimer)
      this.lostTimer = undefined
      this.state('narrow')
      return
    }
    this.found = true
    clearTimeout(this.lostTimer)
    this.lostTimer = undefined
    this.timeout = window.setTimeout(() => {
      this.tracker.reset()
      this.lost()
    }, 100)
    if (melody?.level && !this.settings.muted && this.settings.volume && !this.blocked) this.played = true
    if (this.composer) this.state(melody && beat ? 'duo' : 'playing')
    else if (beat) this.state(melody ? 'duo' : 'rhythm')
    else if (!melody?.open) this.state(this.played ? 'resting' : 'closed')
    else this.state(this.played ? 'playing' : 'quiet')
  }
  configure(settings: Settings) {
    this.settings = settings
    if (this.composer) {
      this.composer.configure(settings)
      return
    }
    this.studio.configure(settings)
    this.audio.play(this.voice, settings, false)
  }
  stop(error?: Failure) {
    if (this.controller.signal.aborted) return
    cancelPreparation()
    this.controller.abort()
    this.audio.context.onstatechange = null
    this.composer?.stop()
    this.studio.detach()
    this.audio.close()
    clearTimeout(this.lostTimer)
    clearTimeout(this.timeout)
    clearTimeout(this.stalled)
    this.recognition?.stop()
    if (this.stream) release(this.stream)
    this.video.pause()
    this.video.srcObject = null
    this.voice = this.beat = null
    this.tracker.reset()
    this.notify({ phase: 'idle', error })
  }
}

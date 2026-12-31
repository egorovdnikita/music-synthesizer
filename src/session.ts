import { Synth } from './audio.ts'
import { cameraError, capture, release, type Failure } from './camera.ts'
import { Tracker, stale, type Settings, type Voice, type Hand } from './gesture.ts'
import { Recognition } from './recognition.ts'

export type Phase =
  | 'idle'
  | 'permission'
  | 'loading'
  | 'ready'
  | 'closed'
  | 'quiet'
  | 'resting'
  | 'playing'
  | 'lost'
  | 'return'
  | 'narrow'
export type Status = { phase: Phase; blocked?: boolean; error?: Failure }
export class Session {
  private controller = new AbortController()
  private stream?: MediaStream
  private recognition?: Recognition
  private tracker = new Tracker()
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
  constructor(video: HTMLVideoElement, settings: Settings, notify: (s: Status) => void) {
    this.video = video
    this.settings = settings
    this.notify = notify
    this.audio = new Synth()
    this.audio.context.onstatechange = () => this.checkAudio()
    this.resume()
    notify({ phase: this.phase })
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
    this.tracker.reset()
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
  private update = (hands: Hand[], w: number, h: number, start: number) => {
    this.watch()
    const now = performance.now()
    if (stale(now - start)) {
      this.lost()
      return
    }
    const voice = this.tracker.update(hands, w, h, start, this.settings)
    if (!voice) {
      if (this.tracker.last) {
        this.dropPending()
        return
      }
      if (!this.tracker.narrow) return this.lost()
      this.dropPending()
      clearTimeout(this.lostTimer)
      this.lostTimer = undefined
      this.state('narrow')
      return
    }
    this.voice = voice
    this.found = true
    clearTimeout(this.lostTimer)
    this.lostTimer = undefined
    clearTimeout(this.timeout)
    this.timeout = window.setTimeout(this.lost, 100)
    this.audio.play(voice, this.settings)
    if (voice.level > 0 && !this.settings.muted && this.settings.volume && !this.blocked) this.played = true
    if (!voice.open) this.state(this.played ? 'resting' : 'closed')
    else this.state(this.played ? 'playing' : 'quiet')
  }
  private dropPending() {
    this.voice = null
    this.audio.silence()
    clearTimeout(this.timeout)
  }
  configure(settings: Settings) {
    this.settings = settings
    this.audio.play(this.voice, settings, false)
  }
  stop(error?: Failure) {
    if (this.controller.signal.aborted) return
    this.controller.abort()
    this.audio.context.onstatechange = null
    this.audio.close()
    clearTimeout(this.lostTimer)
    clearTimeout(this.timeout)
    clearTimeout(this.stalled)
    this.recognition?.stop()
    if (this.stream) release(this.stream)
    this.video.pause()
    this.video.srcObject = null
    this.voice = null
    this.tracker.reset()
    this.notify({ phase: 'idle', error })
  }
}

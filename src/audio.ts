import type { Settings, Voice } from './gesture.ts'

function ramp(param: AudioParam, value: number, t: number, duration: number) {
  param.cancelAndHoldAtTime(t)
  param.linearRampToValueAtTime(value, t + duration)
}

export class Synth {
  context = new AudioContext({ latencyHint: 'interactive' })
  private filter = this.context.createBiquadFilter()
  private envelope = this.context.createGain()
  private master = this.context.createGain()
  private wet = this.context.createGain()
  private delay?: DelayNode
  private feedback?: GainNode
  private playing = false
  private last = -Infinity
  analyser = this.context.createAnalyser()
  readonly mix = this.context.createDynamicsCompressor()
  private tones = [1, 2, 3].map(() => {
    const osc = this.context.createOscillator()
    const gain = this.context.createGain()
    gain.gain.value = 0
    osc.connect(gain).connect(this.filter)
    osc.start()
    return { osc, gain }
  })
  constructor() {
    this.filter.type = 'lowpass'
    this.filter.Q.value = -3
    for (const node of [this.master, this.envelope, this.wet])
      node.gain.setValueAtTime(0, this.context.currentTime)
    const limiter = this.mix
    limiter.threshold.value = -4
    limiter.ratio.value = 18
    limiter.knee.value = 2
    limiter.attack.value = 0.002
    limiter.release.value = 0.08
    this.analyser.fftSize = 1024
    this.filter.connect(this.envelope).connect(this.master)
    this.wet.connect(this.master)
    this.master.connect(limiter).connect(this.analyser).connect(this.context.destination)
  }
  private startEcho() {
    const delay = (this.delay = this.context.createDelay())
    const feedback = (this.feedback = this.context.createGain())
    feedback.gain.value = 0.2
    delay.delayTime.value = 0.26
    this.envelope.connect(delay).connect(feedback).connect(delay)
    delay.connect(this.wet)
  }
  private releaseEcho(t: number) {
    if (!this.delay || !this.feedback) return
    // Старая ветка плавно затихает, следующая атака начинает с пустой задержки.
    const old = this.delay,
      back = this.feedback,
      oldWet = this.wet
    this.envelope.disconnect(old)
    this.delay = this.feedback = undefined
    ramp(oldWet.gain, 0, t, 0.025)
    this.wet = this.context.createGain()
    this.wet.gain.value = 0
    this.wet.connect(this.master)
    setTimeout(() => {
      old.disconnect()
      back.disconnect()
      oldWet.disconnect()
    }, 70)
  }
  play(v: Voice | null, s: Settings, fresh = true) {
    const t = this.context.currentTime
    if (!v || !v.open || s.muted || !s.volume || !v.level) {
      this.silence()
      return
    }
    if (fresh) this.last = t
    if (t - this.last >= 0.1) return
    const harmonics = [1, v.color * (s.bright ? 0.45 : 0.18), v.color * (s.bright ? 0.22 : 0.08)]
    const norm = 0.43 / Math.hypot(...harmonics)
    this.tones.forEach(({ osc, gain }, i) => {
      const hz = v.hz * (i + 1)
      if (!this.playing) osc.frequency.cancelScheduledValues(t).setValueAtTime(hz, t)
      else osc.frequency.setTargetAtTime(hz, t, 0.009)
      if (this.playing) gain.gain.setTargetAtTime(harmonics[i] * norm, t, 0.012)
      else gain.gain.cancelScheduledValues(t).setValueAtTime(harmonics[i] * norm, t)
    })
    this.filter.frequency.setTargetAtTime(900 * (7000 / 900) ** v.color, t, 0.012)
    if (s.echo && !this.delay) this.startEcho()
    if (!s.echo) this.releaseEcho(t)
    this.wet.gain.setTargetAtTime(s.echo / 100, t, 0.008)
    ramp(this.envelope.gain, v.level, t, 0.02)
    const level = s.volume / 100
    ramp(this.master.gain, level, t, Math.min(0.015, this.last + 0.1 - t))
    // Защита планируется на аудиопотоке и сработает даже при блокировке JS.
    this.master.gain.setValueAtTime(level, this.last + 0.1).linearRampToValueAtTime(0, this.last + 0.168)
    this.playing = true
  }
  silence() {
    if (!this.playing) return
    this.playing = false
    const t = this.context.currentTime
    ramp(this.envelope.gain, 0, t, 0.04)
    ramp(this.master.gain, 0, t, Math.max(0, Math.min(0.055, this.last + 0.168 - t)))
    this.releaseEcho(t)
  }
  close() {
    this.silence()
    const c = this.context
    for (const { osc } of this.tones) osc.stop(c.currentTime + 0.05)
    if (c.state === 'running') setTimeout(() => void c.close(), 70)
    else void c.close()
  }
}

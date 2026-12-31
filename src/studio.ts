import { Synth } from './audio.ts'
import type { Settings, Voice } from './gesture.ts'
import { BeatGesture, Clock, patterns, sequence, type Step } from './rhythm.ts'
import { drumSamples } from './kit.ts'

type Pattern = ReturnType<typeof sequence>
type Setup = { bpm: number; swing: number; rows: Pattern }
type State = Setup & {
  style: number
  queued: number | null
  chosenTempo: number | null
  queuedTempo: number | null
  level: number
  muted: boolean[]
  canUndo: boolean
  step: number
  lane: number
  choosing: boolean
  mode: 'idle' | 'hand' | 'preview'
  enabled: boolean
}
function factory(i: number): Setup {
  const { bpm, swing } = patterns[i]
  return { bpm, swing, rows: sequence(i) }
}
class DrumOutput {
  context: AudioContext
  private gain: GainNode
  private kit: AudioBuffer[]
  private sources = new Set<AudioBufferSourceNode>()
  private last = -Infinity
  constructor(synth: Synth) {
    const ctx = (this.context = synth.context)
    this.gain = ctx.createGain()
    this.gain.gain.setValueAtTime(0, ctx.currentTime)
    this.gain.connect(synth.mix)
    this.kit = drumSamples(ctx.sampleRate).map((data) => {
      const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate)
      buffer.copyToChannel(data, 0)
      return buffer
    })
  }
  volume(value: number, manual: boolean, fresh: boolean) {
    const time = this.context.currentTime
    if (fresh) this.last = time
    const param = this.gain.gain
    param.cancelAndHoldAtTime(time)
    if (!manual && this.last + 0.1 <= time) value = 0
    param.linearRampToValueAtTime(value, time + 0.009)
    // Ритм имеет собственную защиту. Ноты другой руки не продлевают ему жизнь.
    if (value && !manual) {
      param.setValueAtTime(value, Math.max(time + 0.009, this.last + 0.1))
      param.linearRampToValueAtTime(0, this.last + 0.165)
    }
  }
  hit(lane: number, time: number, level: number) {
    const node = this.context.createBufferSource()
    const velocity = this.context.createGain()
    velocity.gain.value = level
    node.buffer = this.kit[lane]
    node.connect(velocity).connect(this.gain)
    this.sources.add(node)
    node.onended = () => {
      this.sources.delete(node)
      node.disconnect()
      velocity.disconnect()
    }
    node.start(Math.max(this.context.currentTime, time))
  }
  silence() {
    this.volume(0, true, false)
    for (const node of this.sources) node.stop(this.context.currentTime + 0.012)
    this.sources.clear()
  }
}

export class Studio {
  lastEdit?: { lane: number; text: string; until: number }
  private setups = patterns.map((_, i) => factory(i))
  private history: Pattern[][] = patterns.map(() => [])
  private state: State = {
    ...this.setups[0],
    style: 0,
    queued: null,
    chosenTempo: null,
    queuedTempo: null,
    level: 72,
    muted: [false, false, false, false],
    canUndo: false,
    step: -1,
    lane: -1,
    choosing: false,
    mode: 'idle',
    enabled: true,
  }
  constructor() {
    if (typeof sessionStorage === 'undefined') return
    try {
      const saved = JSON.parse(sessionStorage.getItem('efir.legacy') ?? 'null')
      if (
        !Array.isArray(saved?.saved) ||
        saved.saved.length !== patterns.length ||
        !Number.isInteger(saved.style) ||
        !patterns[saved.style]
      )
        return
      const valid = saved.saved.every(
        (v: Setup) =>
          Number.isInteger(v.bpm) &&
          v.bpm >= 60 &&
          v.bpm <= 180 &&
          Number.isInteger(v.swing) &&
          v.swing >= 0 &&
          v.swing <= 60 &&
          v.rows.length === 4 &&
          v.rows.every((row) => row.length === 16 && row.every((x) => typeof x === 'boolean')),
      )
      if (valid) {
        this.setups = saved.saved
        this.state = { ...this.state, ...this.setups[saved.style], style: saved.style }
      }
    } catch {}
  }
  private save() {
    if (typeof sessionStorage === 'undefined') return
    try {
      sessionStorage.setItem('efir.legacy', JSON.stringify({ saved: this.setups, style: this.state.style }))
    } catch {}
  }
  private listeners = new Set<() => void>()
  private output?: DrumOutput
  private manual?: Synth
  private clock?: Clock
  private monitored = new WeakMap<Step, Set<number>>()
  private timer?: ReturnType<typeof setInterval>
  private gesture = new BeatGesture()
  private master = 0.3
  private dropped?: ReturnType<typeof setTimeout>
  private lastHand = 0
  private get now() {
    return this.output!.context.currentTime
  }
  get analyser() {
    return this.manual?.analyser
  }
  get previewing() {
    return !!this.manual
  }
  get snapshot() {
    return this.state
  }
  getState = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private patch(values: Partial<State>) {
    if (!Object.keys(values).some((k) => this.state[k as keyof State] !== values[k as keyof State])) return
    this.state = { ...this.state, ...values }
    if (values.rows || values.bpm !== undefined || values.swing !== undefined) this.save()
    for (const fn of this.listeners) fn()
  }
  private changeStyle(i: number, tempo: number | null = null) {
    if (tempo !== null) this.setups[i].bpm = tempo
    this.patch({
      ...this.setups[i],
      style: i,
      queued: null,
      queuedTempo: null,
      canUndo: this.history[i].length > 0,
    })
  }
  select(i: number, tempo: number | null = null) {
    if (this.clock) {
      const same = i === this.state.style && (tempo === null || tempo === this.state.bpm)
      this.patch({ queued: same ? null : i, queuedTempo: same ? null : tempo })
    } else this.changeStyle(i, tempo)
  }
  setTempo(values: Partial<Pick<Setup, 'bpm' | 'swing'>>) {
    Object.assign(this.setups[this.state.style], values)
    this.patch(values)
  }
  setLevel(level: number) {
    this.patch({ level })
    this.gain(false)
  }
  reset() {
    const { bpm, swing } = patterns[this.state.style]
    this.setTempo({ bpm, swing })
    this.setLevel(72)
    this.patch({ muted: [false, false, false, false] })
  }
  mute(row: number) {
    this.patch({ muted: this.state.muted.map((v, i) => (i === row ? !v : v)) })
  }
  private edit(rows: Pattern, remember = true) {
    const { style } = this.state,
      stack = this.history[style]
    if (remember) {
      stack.push(this.state.rows)
      if (stack.length > 64) stack.shift()
    }
    this.setups[style].rows = rows
    this.patch({ rows, canUndo: stack.length > 0 })
  }
  toggle(row: number, step: number) {
    this.edit(this.state.rows.map((r, i) => (i === row ? r.map((hit, j) => (j === step ? !hit : hit)) : r)))
  }
  clear() {
    this.edit(this.state.rows.map((row) => row.map(() => false)))
  }
  restore() {
    this.edit(sequence(this.state.style))
  }
  undo() {
    const old = this.history[this.state.style].pop()
    if (old) this.edit(old, false)
  }
  private gain(fresh: boolean) {
    if (this.output && this.clock)
      this.output.volume((this.master * this.state.level) / 100, this.previewing, fresh)
  }
  configure(s: Settings) {
    this.master = s.muted ? 0 : s.volume / 100
    this.gain(false)
  }
  attach(synth: Synth, s: Settings) {
    this.stopPreview()
    this.output = new DrumOutput(synth)
    this.configure(s)
    this.patch({ enabled: true })
  }
  detach() {
    this.lost()
    this.output = undefined
  }
  preview(s: Settings) {
    if (this.output) return
    const synth = new Synth()
    void synth.context.resume().catch(() => {
      if (this.manual === synth) this.stopPreview()
    })
    this.attach(synth, s)
    this.manual = synth
    this.start('preview')
  }
  stopPreview() {
    if (!this.manual) return
    this.detach()
    this.manual.close()
    this.manual = undefined
  }
  enable() {
    if (this.state.enabled) this.lost()
    this.patch({ enabled: !this.state.enabled })
  }
  private schedule = (step: Step) => {
    const { index, time } = step
    if (index === 0 && this.state.queued !== null) this.changeStyle(this.state.queued, this.state.queuedTempo)
    const { rows, muted } = this.state
    const empty = rows.every((row) => !row.some(Boolean))
    if (empty && index % 4 === 0) this.output!.hit(4, time, index === 0 ? 0.9 : 0.55)
    rows.forEach((row, lane) => {
      if (!row[index] || muted[lane] || this.monitored.get(step)?.has(lane)) return
      const accent = index % 4 === 0 ? 1 : index % 2 === 0 ? 0.87 : 0.66
      this.output!.hit(lane, time, accent)
    })
  }
  private tick = () => {
    if (!this.clock) return
    const time = this.now
    this.clock.schedule(time, this.getState, this.schedule)
    this.patch({ step: this.clock.at(time) })
  }
  private start(mode: 'preview' | 'hand') {
    if (this.clock || !this.output) return
    this.clock = new Clock(this.now + 0.012)
    this.patch({ mode })
    this.gain(true)
    this.tick()
    this.timer = setInterval(this.tick, 18)
  }
  private halt() {
    if (!this.clock) return
    clearInterval(this.timer)
    this.output?.silence()
    this.clock = undefined
    this.patch({ step: -1, mode: 'idle' })
    if (this.state.queued !== null) this.changeStyle(this.state.queued, this.state.queuedTempo)
  }
  lost() {
    this.lastEdit = undefined
    clearTimeout(this.dropped)
    this.dropped = undefined
    this.gesture.reset()
    this.halt()
    this.patch({ lane: -1, choosing: false, chosenTempo: null })
  }
  hand(v: Voice | null, time: number) {
    if (!this.output || this.manual || !this.state.enabled) return
    if (!v) {
      // Пропуск одного результата при перекрытии рук не сбивает начало такта.
      if (this.dropped === undefined && this.state.lane !== -1)
        this.dropped = setTimeout(() => this.lost(), Math.max(0, this.lastHand + 100 - performance.now()))
      return
    }
    clearTimeout(this.dropped)
    this.dropped = undefined
    this.lastHand = performance.now()
    const { lane, wait, choosing, tap, select, tempoDelta } = this.gesture.move(
      v.palm.y,
      v.open,
      time,
      1 - v.palm.x,
    )
    const tempo = Math.max(60, Math.min(180, this.setups[lane].bpm + tempoDelta))
    this.patch({ lane, choosing, chosenTempo: choosing ? tempo : null })
    if (wait) return
    if (select !== undefined) this.select(select, tempo)
    this.start('hand')
    this.gain(true)
    if (tap === undefined || !this.clock) return
    // Квантуем по моменту получения кадра, компенсируя время распознавания.
    const now = this.now
    const target = this.clock.nearest(now - Math.max(0, performance.now() - time) / 1000)
    const add = !this.state.rows[tap][target.index]
    this.toggle(tap, target.index)
    this.lastEdit = {
      lane: tap,
      text: 'Шаг ' + (target.index + 1) + (add ? ' добавлен' : ' убран'),
      until: performance.now() + 750,
    }
    if (add && !this.state.muted[tap]) {
      // Сразу даём услышать удар. На этом круге секвенсор не должен его удвоить.
      this.output.hit(tap, now, 0.95)
      if (target === this.clock.next) {
        const heard = this.monitored.get(target) ?? new Set<number>()
        this.monitored.set(target, heard.add(tap))
      }
    }
  }
}

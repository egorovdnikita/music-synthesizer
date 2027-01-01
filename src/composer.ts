import { FingerGesture, groupAt, methodIds, RecordHold, type PlayMethod } from './fingers.ts'
import {
  defaultProfile,
  FingerTuning,
  loadFingerTuning,
  saveFingerTuning,
  type FingerProfile,
} from './fingerTuning.ts'
import { Synth } from './audio.ts'
import { defaults, type Voice, type Settings } from './gesture.ts'
import { Clock, type Step } from './rhythm.ts'
import {
  caption,
  combinePitch,
  emptyBar,
  freshSong,
  padEvent,
  Strike,
  tracks,
  validSong,
  type Bar,
  type Song,
  type Hit,
} from './score.ts'
import { clipStore, decodeClip, Sampler } from './sampler.ts'
import type { Clip } from './voices.ts'
import { renderSong } from './render.ts'

export const projectKey = 'efir.song.v1'
function loadSong() {
  try {
    const song = JSON.parse(localStorage.getItem(projectKey) ?? 'null')
    if (validSong(song)) return song as Song
  } catch {}
  return freshSong()
}
function loadMethod(): PlayMethod {
  try {
    const method = localStorage.getItem('efir.gesture') as PlayMethod
    if (methodIds.includes(method)) return method
  } catch {}
  return 'touch'
}
type Snapshot = {
  method: PlayMethod
  tuning: string
  tuningStep: number
  tuned: PlayMethod[]
  groups: string
  feedback: string
  arranging: boolean
  song: Song
  bar: number
  step: number
  playing: boolean
  armed: boolean
  lane: number
  octave: number
  loop: boolean
  click: boolean
  canUndo: boolean
  clip: string
  notice: string
  noticeTone: 'positive' | 'negative' | 'warning'
  busy: boolean
  hover: string
  tools: string
  flashes: number[]
  active: boolean
}
export const occupied = (bar: Bar) => bar.some((row) => row.some(Boolean))
export class Composer {
  private state: Snapshot = {
    method: loadMethod(),
    tuning: '',
    tuningStep: 0,
    tuned: [],
    groups: '',
    feedback: '',
    arranging: false,
    song: loadSong(),
    bar: 0,
    step: -1,
    playing: false,
    armed: false,
    lane: 4,
    octave: 1,
    loop: true,
    click: true,
    canUndo: false,
    clip: '',
    notice: '',
    noticeTone: 'positive',
    busy: false,
    hover: '',
    tools: '',
    flashes: Array(12).fill(0),
    active: false,
  }
  private settings = defaults
  private clip?: Clip
  private listeners = new Set<() => void>()
  private stack: { song: Song; bar: number }[] = []
  private manual?: Synth
  private sampler?: Sampler
  private clock?: Clock
  private timer?: number
  private idle?: number
  private messageTimer?: number
  private monitored = new WeakMap<Step, Set<number>>()
  private bars = new WeakMap<Step, number>()
  private nextBar = 0
  private saveTimer?: number
  private hands = false
  private recordHold = new RecordHold()
  readonly fingers = [new FingerGesture(), new FingerGesture()]
  private tuner?: FingerTuning
  get tuningProgress() {
    return this.tuner?.progress ?? 0
  }
  private captured = new WeakMap<Step, Map<number, Hit>>()
  readonly gestures = [new Strike(), new Strike()]
  constructor() {
    const { profile, tuned } = loadFingerTuning()
    this.applyTuning(profile, tuned, '')
  }
  get analyser() {
    return this.manual?.analyser
  }
  get recordProgress() {
    return this.recordHold.progress
  }
  get recordHand() {
    return this.recordHold.hand
  }
  get snapshot() {
    return this.state
  }
  getState = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private patch(change: Partial<Snapshot>) {
    if (change.armed !== undefined || change.arranging !== undefined) this.recordHold.reset()
    if (Object.keys(change).every((k) => this.state[k as keyof Snapshot] === change[k as keyof Snapshot]))
      return
    this.state = { ...this.state, ...change }
    this.listeners.forEach((fn) => fn())
  }
  private tell(notice: string, noticeTone: Snapshot['noticeTone'] = 'negative') {
    clearTimeout(this.messageTimer)
    this.patch({ notice, noticeTone })
    this.messageTimer = window.setTimeout(() => this.patch({ notice: '' }), 3500)
  }
  async restoreClip() {
    try {
      const clip = await clipStore()
      if (clip && !this.clip) this.useClip(clip)
    } catch {
      this.tell('Не удалось прочитать сэмпл')
    }
  }
  private useClip(clip?: Clip) {
    this.clip = clip
    this.sampler?.replace(clip)
    this.patch({ clip: clip?.name ?? '' })
  }
  async importClip(file?: File) {
    this.patch({ busy: true })
    try {
      const clip = file ? await decodeClip(file) : undefined
      await clipStore(clip ?? null)
      this.useClip(clip)
      this.patch({ lane: 7 })
      this.tell(file ? 'Сэмпл разделён на 8 частей' : 'Возвращён встроенный звук', 'positive')
    } catch (e) {
      this.tell(
        e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Не удалось открыть звук. Попробуй WAV или MP3',
      )
    } finally {
      this.patch({ busy: false })
    }
  }
  async download() {
    this.patch({ busy: true })
    try {
      const blob = await renderSong(this.state.song, this.clip)
      const url = URL.createObjectURL(blob),
        a = document.createElement('a')
      a.href = url
      a.download = 'Эфир — ' + this.state.song.bpm + ' BPM.wav'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch {
      this.tell('Не удалось собрать WAV')
    } finally {
      this.patch({ busy: false })
    }
  }
  persist = () => {
    clearTimeout(this.saveTimer)
    try {
      localStorage.setItem(projectKey, JSON.stringify(this.state.song))
    } catch {
      this.tell('Хранилище недоступно. Скачай WAV', 'warning')
    }
  }
  private edit(song: Song, bar = this.state.bar, remember = true) {
    if (remember) {
      this.stack.push({ song: this.state.song, bar: this.state.bar })
      if (this.stack.length > 100) this.stack.shift()
    }
    this.patch({ song, canUndo: !!this.stack.length, bar })
    clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(this.persist, 150)
  }
  undo() {
    const previous = this.stack.pop()
    if (!previous) return
    if (previous.song.bars.length !== this.state.song.bars.length) this.pause()
    this.edit(previous.song, previous.bar, false)
  }
  config(patch: Partial<Omit<Song, 'bars'>>, remember = false) {
    this.edit({ ...this.state.song, ...patch }, this.state.bar, remember)
  }
  mixer(lane: number, value?: number) {
    const { muted, levels } = this.state.song
    if (value === undefined) this.config({ muted: muted.map((v, i) => (i === lane ? !v : v)) })
    else this.config({ levels: levels.map((v, i) => (i === lane ? value : v)) })
  }
  bar(index: number) {
    if (index < 0 || index >= this.state.song.bars.length) return
    this.pause()
    this.patch({ bar: index })
  }
  insert(copy = false) {
    const { bar, song } = this.state
    if (song.bars.length >= 128) return
    this.pause()
    this.edit({ ...song, bars: song.bars.toSpliced(bar + 1, 0, copy ? song.bars[bar] : emptyBar()) }, bar + 1)
  }
  clear(remove = false) {
    const { bar, song } = this.state
    if (remove && song.bars.length > 1) {
      this.pause()
      this.edit({ ...song, bars: song.bars.toSpliced(bar, 1) }, Math.min(bar, song.bars.length - 2))
    } else this.edit({ ...song, bars: song.bars.with(bar, emptyBar()) })
  }
  newSong() {
    this.pause()
    this.edit(freshSong(), 0)
    this.patch({ armed: false, lane: 4, octave: 1, loop: true })
  }
  set(patch: Partial<Pick<Snapshot, 'armed' | 'loop' | 'click' | 'lane' | 'octave'>>) {
    this.patch(patch)
  }
  private put(bar: number, lane: number, step: number, hit: Hit | null) {
    const { song } = this.state
    const before = song.bars[bar]
    const updated = before.with(lane, before[lane].with(step, hit))
    this.edit({ ...song, bars: song.bars.with(bar, updated) })
  }
  cell(lane: number, step: number, pitch: number | null, multiple = false) {
    const before = this.state.song.bars[this.state.bar][lane][step]
    const hit =
      pitch === null ? null : multiple ? combinePitch(before, pitch, 0.91, true) : { pitch, velocity: 0.91 }
    this.put(this.state.bar, lane, step, hit)
    if (hit) this.sound(lane, hit)
  }
  configure(s: Settings) {
    this.settings = s
    this.gain()
  }
  private gain() {
    this.sampler?.level(this.settings.muted ? 0 : this.settings.volume / 100, this.hands)
  }
  attach(synth: Synth, settings: Settings) {
    this.stop()
    this.sampler = new Sampler(synth.mix, this.clip)
    this.configure(settings)
  }
  private ensure() {
    if (!this.sampler) {
      this.manual = new Synth()
      const session = this.manual
      void session.context.resume().catch(() => {
        if (session === this.manual) {
          this.stop()
          this.tell('Не удалось запустить звук')
        }
      })
      this.sampler = new Sampler(session.mix, this.clip)
      this.gain()
      this.patch({ active: true })
    }
    clearTimeout(this.idle)
    if (this.manual && !this.clock)
      this.idle = window.setTimeout(() => {
        if (!this.clock) this.stop()
      }, 1800)
    return this.sampler
  }
  private sound(lane: number, hit: Hit) {
    const out = this.ensure()
    this.gain()
    out.strike(this.state.song, lane, hit, out.context.currentTime)
  }
  private flash(pad: number) {
    const time = performance.now(),
      flashes = this.state.flashes.with(pad, time)
    this.patch({ flashes })
    window.setTimeout(() => {
      if (this.state.flashes[pad] === time) this.patch({ flashes: this.state.flashes.with(pad, 0) })
    }, 155)
  }
  playPad(pad: number, velocity = 0.94, latency = 0) {
    if (this.tuner) return
    const { lane, pitch } = padEvent(
      pad,
      this.state.lane,
      this.state.octave,
      this.state.song.scale,
      !!this.clip,
    )
    const hit = { velocity, pitch }
    this.flash(pad)
    if (this.state.armed && !this.clock) this.play(lane)
    this.sound(lane, hit)
    if (this.clock && this.state.armed) {
      const next = this.clock.nearest(this.sampler!.context.currentTime - latency / 1000)
      const bar = this.bars.get(next) ?? this.nextBar
      // Одновременные ноты разных пальцев остаются в одной ячейке.
      const recorded = this.captured.get(next) ?? new Map<number, Hit>()
      const first = recorded.get(lane)
      const event = first && lane >= 4 ? combinePitch(first, pitch, velocity)! : hit
      recorded.set(lane, event)
      this.captured.set(next, recorded)
      this.put(bar, lane, next.index, event)
      if (next === this.clock.next) {
        const heard = this.monitored.get(next) ?? new Set<number>()
        this.monitored.set(next, heard.add(lane))
      }
    }
  }
  padName(pad: number, lane = this.state.lane) {
    const event = padEvent(pad, lane, this.state.octave, this.state.song.scale, !!this.clip)
    return caption(this.state.song, event.lane, event.pitch, !!this.clip)
  }
  get recordLabel() {
    return this.state.armed ? (this.state.playing ? 'Пишем' : 'Жду удар') : 'Запись'
  }
  get controls() {
    const s = this.state
    return s.arranging
      ? ['Пэды', '−5 BPM', '+5 BPM', 'Назад', 'Дальше', '+ такт', 'Копия', s.loop ? 'Весь трек' : 'Один такт']
      : [this.recordLabel, s.playing ? 'Пауза' : 'Старт', ...tracks.slice(4), 'Отмена', 'Такты']
  }
  disabled(index: number) {
    const { arranging, canUndo, bar, song } = this.state
    if (!arranging) return index === 6 && !canUndo
    if (index === 3) return !bar
    if (index === 4) return bar >= song.bars.length - 1
    if (index === 1) return song.bpm <= 60
    if (index === 2) return song.bpm >= 180
    return (index === 5 || index === 6) && song.bars.length >= 128
  }
  tool(index: number) {
    if (this.disabled(index)) return
    const { arranging, bar, song, loop } = this.state
    if (arranging) {
      if (index === 0) this.patch({ arranging: false })
      if (index === 1 || index === 2)
        this.config({ bpm: Math.min(180, Math.max(60, song.bpm + (index === 1 ? -5 : 5))) })
      if (index === 3 || index === 4) this.bar(bar + (index === 3 ? -1 : 1))
      if (index === 5 || index === 6) this.insert(index === 6)
      if (index === 7) this.set({ loop: !loop })
      return
    }
    if (index === 7) this.patch({ arranging: true })
    else if (index === 0) this.set({ armed: !this.state.armed })
    else if (index === 1) this.transport()
    else if (index === 6) this.undo()
    else this.set({ lane: index + 2 })
  }
  method(method: PlayMethod) {
    if (method === this.state.method) return
    this.cancelTuning()
    this.resetHands()
    this.patch({ method })
    try {
      localStorage.setItem('efir.gesture', method)
    } catch {}
  }
  startTuning() {
    const { method, playing, armed } = this.state
    if (this.tuner || method === 'strike' || playing || armed) return
    this.resetHands()
    this.sampler?.hush()
    this.tuner = new FingerTuning(method, this.fingers[0].profile)
    this.patch({ tuning: this.tuner.prompt, tuningStep: 0 })
  }
  cancelTuning() {
    if (!this.tuner) return
    this.tuner = undefined
    this.resetHands()
    this.patch({ tuning: '', tuningStep: 0 })
  }
  private applyTuning(profile: FingerProfile, tuned: PlayMethod[], feedback: string) {
    for (const hand of this.fingers) {
      hand.profile = profile
      hand.personalTouch = tuned.includes('touch')
    }
    this.patch({ tuned, feedback })
  }
  clearTuning() {
    this.cancelTuning()
    const { method, tuned } = this.state
    if (method === 'strike' || !tuned.includes(method)) return
    const current = this.fingers[0].profile,
      defaults = defaultProfile()
    const profile =
      method === 'touch'
        ? { ...current, touch: defaults.touch }
        : { ...current, bend: defaults.bend, coupling: defaults.coupling }
    this.resetHands()
    this.applyTuning(
      profile,
      tuned.filter((m) => m !== method),
      saveFingerTuning(method) ? 'Настройка сброшена' : 'Сброс действует до перезагрузки',
    )
  }
  private tune(voices: (Voice | null)[], time: number) {
    const tuner = this.tuner!
    const profile = tuner.update(
      voices.flatMap((v) => (v?.fingers ? [v.fingers] : [])),
      time,
    )
    if (!profile) {
      this.patch({ tuning: tuner.prompt, tuningStep: tuner.step })
      return
    }
    const { method, tuned } = this.state
    this.cancelTuning()
    this.applyTuning(
      profile,
      [...new Set([...tuned, method])],
      saveFingerTuning(method, profile) ? 'Пальцы настроены' : 'Настройка действует до перезагрузки',
    )
  }
  private resetHands() {
    this.recordHold.reset()
    this.gestures.forEach((g) => g.reset())
    this.fingers.forEach((g) => g.reset())
    this.patch({ hover: '', tools: '', groups: '', feedback: '' })
  }
  update(voices: (Voice | null)[], time: number) {
    this.hands = true
    if (this.tuner) {
      this.tune(voices, time)
      return
    }
    this.gain()
    const { method } = this.state
    const latency = Math.max(0, performance.now() - time)
    const pads: number[] = [],
      tools: number[] = [],
      groups: number[] = [],
      played: string[] = []
    const commands = new Map<number, number>()
    const recordHeld: boolean[] = []
    voices.forEach((v, i) => {
      const gesture = this.gestures[i],
        hand = this.fingers[i]
      if (!v) {
        gesture.reset()
        hand.reset()
        return
      }
      if (method === 'strike') {
        const action = gesture.move(1 - v.palm.x, v.palm.y, v.open, time)
        if (action?.tool !== undefined) commands.set(action.tool, i)
        recordHeld[i] = gesture.tool === 0 && !v.open
        if (action?.pad !== undefined) {
          this.playPad(action.pad, action.velocity, latency)
          played.push(this.padName(action.pad))
        }
        if (gesture.pad >= 0) pads.push(gesture.pad)
        if (gesture.tool >= 0) tools.push(gesture.tool)
        return
      }
      if (!v.fingers) return
      const hits = hand.move(1 - v.palm.x, v.palm.y, v.fingers, time, method)
      groups.push(hand.group)
      const toolbar = hand.group >= 3,
        offset = (hand.group % 3) * 4
      // При игре группа закреплена до отпускания пальца. Для записи нужен
      // непрерывный контакт над левой частью панели даже при перемещении руки.
      recordHeld[i] = hand.group === 3 && hand.held[0] === 0 && groupAt(1 - v.palm.x, v.palm.y) === 3
      for (const n of hand.held) (toolbar ? tools : pads).push(offset + n)
      for (const n of hits) {
        if (toolbar) {
          commands.set(offset + n, i)
          continue
        }
        // Подтверждение не сдвигает слабый удар на следующий шаг сетки.
        this.playPad(offset + n, 0.94, latency + Math.max(0, time - hand.onset[n]))
        played.push(this.padName(offset + n))
      }
    })
    let index = commands.size === 1 ? commands.keys().next().value : undefined
    if (!this.state.armed && !this.state.arranging && (!commands.size || index === 0)) {
      index = this.recordHold.move(time, commands.get(0), recordHeld) ? 0 : undefined
    } else this.recordHold.reset()
    if (index !== undefined && !this.disabled(index)) {
      played.push(this.controls[index])
      this.tool(index)
    }
    this.patch({
      hover: pads.join(','),
      tools: tools.join(','),
      groups: groups.join(','),
      feedback: played.length ? played.join(' · ') : this.state.feedback,
    })
  }
  private schedule = (step: Step) => {
    const { song, loop, armed, click } = this.state
    const { time, index } = step
    const bar = this.nextBar
    this.bars.set(step, bar)
    if (index === 15 && !loop) this.nextBar = (bar + 1) % song.bars.length
    if (index % 4 === 0 && armed && click)
      this.sampler!.strike(song, 8, { pitch: 0, velocity: index === 0 ? 0.68 : 0.43 }, time)
    song.bars[bar].forEach((row, i) => {
      const event = row[index]
      if (event && !this.monitored.get(step)?.has(i)) this.sampler!.strike(song, i, event, time)
    })
  }
  private tick = () => {
    if (!this.clock || !this.sampler) return
    const time = this.sampler.context.currentTime
    this.clock.schedule(time, () => this.state.song, this.schedule)
    const current = this.clock.recent.findLast((s) => s.time <= time)
    if (current) this.patch({ step: current.index, bar: this.bars.get(current) ?? this.state.bar })
  }
  private play(liveLane?: number) {
    if (this.clock) return
    const out = this.ensure()
    this.gain()
    this.clock = new Clock(out.context.currentTime + 0.012)
    if (liveLane !== undefined) this.monitored.set(this.clock.next, new Set([liveLane]))
    this.nextBar = this.state.bar
    this.patch({ playing: true })
    this.tick()
    this.timer = window.setInterval(this.tick, 16)
  }
  transport() {
    if (this.tuner) return
    if (this.clock) this.pause()
    else this.play()
  }
  private pause() {
    clearInterval(this.timer)
    this.clock = undefined
    this.sampler?.hush()
    this.patch({ step: -1, playing: false })
    if (this.manual) this.closeManual()
  }
  private closeManual() {
    clearTimeout(this.idle)
    this.manual?.close()
    this.manual = undefined
    this.sampler = undefined
    this.patch({ active: false })
  }
  lost() {
    if (this.tuner) this.tune([], performance.now())
    if (!this.hands) return
    this.hands = false
    this.resetHands()
    this.pause()
    this.patch({ armed: false })
  }
  stop() {
    this.cancelTuning()
    this.lost()
    this.pause()
    this.sampler = undefined
    this.patch({ arranging: false })
  }
}

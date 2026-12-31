import { measureFingers, type FingerInput } from './fingers.ts'
export type Point = { x: number; y: number; z?: number }
export type Hand = Point[]
export type Settings = {
  bright: boolean
  discrete: boolean
  echo: number
  smoothing: number
  volume: number
  muted: boolean
}
export const defaults: Settings = {
  bright: false,
  discrete: false,
  echo: 0,
  smoothing: 35,
  volume: 30,
  muted: false,
}
export const clamp = (x: number, max = 1) => Math.max(0, Math.min(max, x))
export const frequency = (y: number) => 220 * 2 ** (2 * clamp((0.85 - y) / 0.7))
export const brightness = (cameraX: number) => clamp((1 - cameraX - 0.15) / 0.7)
export const gate = (ratio: number, open: boolean) => (open ? ratio >= 0.2 : ratio > 0.28)
export const stale = (elapsed: number) => elapsed >= 100
export function semitone(value: number, previous?: number) {
  return previous !== undefined && Math.abs(value - previous) <= 0.6 ? previous : Math.round(value)
}
const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export function note(hz: number) {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440))
  return names[midi % 12] + (Math.floor(midi / 12) - 1)
}
export function center(hand: Hand) {
  const palm = [0, 5, 9, 13, 17].map((i) => hand[i])
  return { x: palm.reduce((s, p) => s + p.x, 0) / 5, y: palm.reduce((s, p) => s + p.y, 0) / 5 }
}
function distance(a: Point, b: Point, w: number, h: number) {
  return Math.hypot((a.x - b.x) * w, (a.y - b.y) * h)
}
export function measure(hand: Hand, w: number, h: number) {
  const width = distance(hand[5], hand[17], w, h)
  return width < Math.min(w, h) * 0.04 ? null : distance(hand[4], hand[8], w, h) / width
}
export type Voice = {
  fingers?: FingerInput
  hand: Hand
  palm: Point
  hz: number
  level: number
  color: number
  open: boolean
}
export class Tracker {
  last?: Hand
  filtered?: Hand
  time = 0
  open = false
  step?: number
  narrow = false
  reset() {
    this.last = this.filtered = undefined
    this.step = undefined
    this.open = this.narrow = false
  }
  update(hands: Hand[], w: number, h: number, t: number, settings: Settings, rhythmic = false): Voice | null {
    const last = this.last
    let hand = hands[0]
    if (!hand) {
      this.reset()
      return null
    }
    if (last) {
      const score = (p: Hand) => (distance(p[0], last[0], w, h) + distance(center(p), center(last), w, h)) / 2
      hand = hands.reduce((a, b) => (score(a) <= score(b) ? a : b))
      if (score(hand) > Math.min(w, h) * 0.24) this.reset()
    }
    const aperture = measure(hand, w, h)
    if (aperture === null) {
      this.reset()
      this.narrow = true
      return null
    }
    this.narrow = false
    const first = !this.last
    this.last = hand
    const mix = 1 - Math.exp(-(t - this.time) / settings.smoothing)
    this.time = t
    const prev = this.filtered
    const points = (this.filtered = hand.map(({ x, y }, i) => ({
      x: prev ? prev[i].x + (x - prev[i].x) * mix : x,
      y: prev ? prev[i].y + (y - prev[i].y) * mix : y,
    })))
    if (first) return null
    const ratio = measure(points, w, h)
    if (ratio === null) {
      this.reset()
      this.narrow = true
      return null
    }
    // Для ударных сглаживаем положение полосы, сохраняя момент короткого щипка.
    this.open = gate(rhythmic ? aperture : ratio, this.open)
    const palm = center(points)
    let hz = frequency(palm.y)
    this.step = settings.discrete ? semitone(12 * Math.log2(hz / 440), this.step) : undefined
    if (this.step !== undefined) hz = 440 * 2 ** (this.step / 12)
    return {
      hand: points,
      fingers: rhythmic ? measureFingers(hand, w, h) : undefined,
      palm,
      hz,
      color: brightness(palm.x),
      open: this.open,
      level: this.open ? clamp((ratio - 0.2) / 0.9) : 0,
    }
  }
}

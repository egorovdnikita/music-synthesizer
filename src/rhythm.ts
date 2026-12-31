import { clamp } from './gesture.ts'

export const lanes = ['Перкуссия', 'Хэт', 'Малый', 'Бочка']
export const patterns = [
  {
    name: 'Хаус',
    bpm: 122,
    swing: 8,
    hits: [
      [3, 9, 15],
      [2, 6, 10, 14],
      [4, 12],
      [0, 4, 8, 12],
    ],
  },
  {
    name: 'Хип-хоп',
    bpm: 92,
    swing: 42,
    hits: [
      [6, 15],
      [0, 2, 4, 6, 7, 8, 10, 12, 14],
      [4, 12],
      [0, 3, 7, 10, 14],
    ],
  },
  {
    name: 'Брейк',
    bpm: 132,
    swing: 14,
    hits: [
      [1, 7, 11, 14],
      [0, 2, 3, 6, 8, 10, 13, 14],
      [4, 10, 12],
      [0, 6, 8, 15],
    ],
  },
  { name: 'Свой', bpm: 110, swing: 0, hits: [[], [], [], []] },
]
export function sequence(index: number) {
  return patterns[index].hits.map((row) => Array.from({ length: 16 }, (_, i) => row.includes(i)))
}
export function duration(index: number, bpm: number, swing: number) {
  const delay = swing / 200
  return (15 / bpm) * (index % 2 ? 1 - delay : 1 + delay)
}
export type Step = { index: number; time: number }
export class Clock {
  next: Step
  recent: Step[] = []
  constructor(start: number) {
    this.next = { index: 0, time: start }
  }
  schedule(now: number, settings: () => { bpm: number; swing: number }, hit: (step: Step) => void) {
    // После долгой остановки браузера не воспроизводим просроченные удары пачкой.
    if (now - this.next.time > 0.25) {
      this.next = { index: 0, time: now + 0.006 }
      this.recent = []
    }
    while (this.next.time <= now + 0.06) {
      const current = this.next
      this.recent.push(current)
      if (this.recent.length > 6) this.recent.shift()
      if (current.time >= now - 0.025) hit(current)
      const { bpm, swing } = settings()
      this.next = {
        index: (current.index + 1) % 16,
        time: current.time + duration(current.index, bpm, swing),
      }
    }
  }
  at(t: number) {
    return this.recent.findLast((p) => p.time <= t)?.index ?? -1
  }
  nearest(t: number) {
    return this.recent.reduce(
      (best, p) => (Math.abs(t - p.time) < Math.abs(t - best.time) ? p : best),
      this.next,
    )
  }
}

// Четыре широкие полосы в рабочей зоне, с запасом у границ против дрожания.
export function laneAt(y: number, previous = -1) {
  const position = (y - 0.14) / 0.18
  if (previous !== -1 && position >= previous - 0.16 && position < previous + 1.16) return previous
  return clamp(Math.floor(position), 3)
}
export class BeatGesture {
  lane = -1
  private closedAt?: number
  private ready = false
  private held = false
  private hitLane = 0
  private anchor = 0
  reset() {
    this.lane = -1
    this.closedAt = undefined
    this.held = this.ready = false
  }
  move(y: number, open: boolean, t: number, screenX = 0.5) {
    this.lane = laneAt(y, this.lane)
    let tap: number | undefined, select: number | undefined
    const dx = screenX - this.anchor
    const tempoDelta = Math.sign(dx) * Math.round(Math.max(0, Math.abs(dx) - 0.05) * 180)
    if (open) {
      if (this.held) select = this.lane
      else if (this.closedAt !== undefined && t - this.closedAt >= 45) tap = this.hitLane
      this.ready = true
      this.closedAt = undefined
      this.held = false
    } else if (this.ready) {
      if (this.closedAt === undefined) {
        this.closedAt = t
        this.hitLane = this.lane
        this.anchor = screenX
      }
      if (t - this.closedAt >= 550) this.held = true
    }
    return { lane: this.lane, wait: !this.ready, choosing: this.held, tap, select, tempoDelta }
  }
}

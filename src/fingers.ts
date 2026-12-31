import type { Hand } from './gesture.ts'

export const methods = ['Касание', 'Сгиб', 'Взмах']
export const fingers = ['Указательный', 'Средний', 'Безымянный', 'Мизинец']
export const tips = [8, 12, 16, 20]
export type PlayMethod = 'touch' | 'bend' | 'strike'
export const methodIds: PlayMethod[] = ['touch', 'bend', 'strike']
export const commandBoundary = 0.3
export const recordHoldMs = 650
export type FingerInput = { distances: number[]; curls: number[] }

// Отсчёт начинается с нового касания. Удержание нельзя передать соседней
// руке или завершить по таймеру, если распознавание приостановилось.
export class RecordHold {
  hand = -1
  private start = 0
  private last = 0
  get progress() {
    return this.hand < 0 ? 0 : (this.last - this.start) / recordHoldMs
  }
  reset() {
    this.hand = -1
  }
  move(time: number, tap: number | undefined, held: boolean[]) {
    if (!held[this.hand] || time <= this.last || time - this.last > 125) this.reset()
    if (this.hand < 0 && tap !== undefined && held[tap]) {
      this.hand = tap
      this.start = time
    }
    this.last = time
    if (this.progress < 1) return false
    this.reset()
    return true
  }
}

// Расстояния по кадру до масштабирования. Длина фаланги в проекции
// уменьшается при сгибе, поэтому учитываем также направление к запястью.
export function measureFingers(hand: Hand, w: number, h: number): FingerInput {
  const d = (i: number, j: number) => Math.hypot((hand[i].x - hand[j].x) * w, (hand[i].y - hand[j].y) * h)
  const span = Math.max(1, d(5, 17))
  return {
    distances: tips.map((i) => d(4, i) / span),
    curls: tips.map((i) => {
      const extension = d(i, 0) / Math.max(1, d(i - 2, 0))
      const straightness = d(i, i - 3) / Math.max(1, d(i, i - 1) + d(i - 1, i - 2) + d(i - 2, i - 3))
      return Math.min(1, Math.max(0, (1.2 - extension) * 1.8 + (1 - straightness) * 0.65))
    }),
  }
}

// 0…2 — ударные и две четвёрки нот, 3…4 — команды над линией.
export function groupAt(x: number, y: number, prev = -1) {
  const upper =
    y < (prev < 0 ? commandBoundary : prev >= 3 ? commandBoundary + 0.035 : commandBoundary - 0.035)
  const base = upper ? 3 : 0,
    count = upper ? 2 : 3
  if (prev >= base && prev < base + count && Math.abs(x - (prev - base + 0.5) / count) < 0.5 / count + 0.04)
    return prev
  return base + Math.min(count - 1, Math.max(0, Math.floor(x * count)))
}

export class FingerGesture {
  group = -1
  held: number[] = []
  private ready = false
  private lastTime = -Infinity
  private entered = -Infinity
  private lastHit = [-Infinity, -Infinity, -Infinity, -Infinity]
  private extended = [false, false, false, false]
  private lastCommand = -Infinity
  reset() {
    this.group = -1
    this.held = []
    this.ready = false
    this.extended.fill(false)
    this.lastTime = -Infinity
  }
  move(x: number, y: number, input: FingerInput, t: number, method: PlayMethod) {
    if (t - this.lastTime > 125 || t <= this.lastTime) this.reset()
    this.lastTime = t
    const next = groupAt(x, y, this.group)
    const { distances, curls } = input
    if (this.group !== next && !this.held.length) {
      this.group = next
      this.entered = t
      this.ready = false
      this.extended.fill(false)
    }
    const hits: number[] = []
    if (method === 'bend' && this.group < 3) {
      // Сжимание всей кисти не должно записывать сразу четыре шага.
      if (curls.every((v) => v > 0.68)) {
        this.extended.fill(false)
        this.held = []
        return hits
      }
      for (let i = 0; i < 4; i++) {
        if (curls[i] < 0.29) {
          this.extended[i] = true
          this.held = this.held.filter((j) => j !== i)
        }
        if (curls[i] > 0.69 && this.extended[i]) {
          this.extended[i] = false
          if (t - this.lastHit[i] > 115) {
            this.held.push(i)
            hits.push(i)
            this.lastHit[i] = t
          }
        }
      }
      return hits
    }
    const closest = Math.min(...distances)
    if (this.held.length) {
      if (distances[this.held[0]] > 0.4) {
        this.held = []
        this.ready = closest > 0.34
      }
      return hits
    }
    if (closest > 0.36) this.ready = true
    if (!this.ready || closest > 0.245) return hits
    this.ready = false
    const i = distances.indexOf(closest)
    if (this.group >= 3) {
      if (t - this.entered < 110 || t - this.lastCommand < 330) return hits
      this.lastCommand = t
    }
    if (t - this.lastHit[i] < 110) return hits
    this.lastHit[i] = t
    this.held = [i]
    hits.push(i)
    return hits
  }
}

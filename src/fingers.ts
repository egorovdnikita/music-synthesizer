import { defaultProfile } from './fingerTuning.ts'
import type { Hand } from './gesture.ts'

export const methods = ['Касание', 'Сгиб', 'Взмах']
export const fingers = ['Указательный', 'Средний', 'Безымянный', 'Мизинец']
export const tips = [8, 12, 16, 20]
export type PlayMethod = 'touch' | 'bend' | 'strike'
export const methodIds: PlayMethod[] = ['touch', 'bend', 'strike']
export const commandBoundary = 0.3
export const recordHoldMs = 650
export type FingerInput = { distances: number[]; curls: number[]; depth?: number[]; padGaps?: number[] }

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

// Все расстояния измеряются до зеркалирования и масштабирования холста.
// Глубина MediaPipe задана в масштабе ширины кадра. При неоднозначном
// касании она служит дополнительным признаком, а не обязательным порогом.
export function measureFingers(hand: Hand, w: number, h: number): FingerInput {
  const d = (i: number, j: number) => Math.hypot((hand[i].x - hand[j].x) * w, (hand[i].y - hand[j].y) * h)
  const span = Math.max(1, d(5, 17))
  const withDepth = hand.every((p) => Number.isFinite(p.z))
  const dz = (i: number, j: number) => (withDepth ? (hand[i].z! - hand[j].z!) * w : 0)
  const space = (i: number, j: number) => Math.hypot(d(i, j), dz(i, j))
  const distances = tips.map((i) => d(4, i) / span)
  // Подушечка большого пальца иногда касается последней фаланги
  // чуть ниже кончика. Не засчитываем касание серединой пальца.
  const padGaps = tips.map((tip, i) => {
    const offset = (a: number, b: number) =>
      Math.hypot(
        ((1 - a) * hand[4].x + a * hand[3].x - (1 - b) * hand[tip].x - b * hand[tip - 1].x) * w,
        ((1 - a) * hand[4].y + a * hand[3].y - (1 - b) * hand[tip].y - b * hand[tip - 1].y) * h,
      ) / span
    return Math.min(distances[i], offset(0.24, 0), offset(0, 0.28), offset(0.24, 0.28))
  })
  const curls = tips.map((i) => {
    const pip = i - 2,
      base = i - 3
    const extension = d(i, 0) / Math.max(1, d(pip, 0))
    const straightness = d(i, base) / Math.max(1, d(i, i - 1) + d(i - 1, pip) + d(pip, base))
    const projected = (1.2 - extension) * 1.8 + (1 - straightness) * 0.65
    // Относительный вынос кончика и угол в среднем суставе не
    // зависят от абсолютной длины более короткого мизинца.
    const a = space(base, pip),
      b = space(pip, i),
      chord = space(base, i)
    const cosine = (chord * chord - a * a - b * b) / Math.max(1, 2 * a * b)
    const reach = (space(i, 0) - space(pip, 0)) / Math.max(1, space(i, i - 1) + space(i - 1, pip))
    const joint = (1 - Math.max(-1, Math.min(1, cosine))) * 0.48
    const local = Math.max(joint, (0.79 - reach) / 1.24)
    return Math.max(0, Math.min(1, 0.58 * projected + 0.42 * local))
  })
  return {
    distances,
    curls,
    padGaps,
    depth: withDepth ? tips.map((i) => Math.abs(dz(4, i)) / span) : undefined,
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
  private candidate = -1
  private pendingBend = [0, 0, 0, 0]
  private blocked = [false, false, false, false]
  private releasing = [false, false, false, false]
  private pendingSince = -Infinity
  private previous?: FingerInput
  readonly onset = [0, 0, 0, 0]
  profile = defaultProfile()
  personalTouch = false

  private clearIntent() {
    this.candidate = -1
    this.ready = false
    this.previous = undefined
    this.extended.fill(false)
    this.pendingBend.fill(0)
    this.blocked.fill(false)
    this.releasing.fill(false)
  }
  reset() {
    this.group = -1
    this.held = []
    this.clearIntent()
    this.lastTime = -Infinity
  }
  move(x: number, y: number, input: FingerInput, t: number, method: PlayMethod) {
    if (t - this.lastTime > 125 || t <= this.lastTime) this.reset()
    this.lastTime = t
    const next = groupAt(x, y, this.group)
    if (this.group !== next && !this.held.length) {
      this.group = next
      this.entered = t
      this.clearIntent()
    }
    const hits = method === 'bend' && this.group < 3 ? this.bend(input, t) : this.touch(input, t)
    this.previous = input
    return hits
  }

  private bend({ curls }: FingerInput, t: number) {
    const hits: number[] = []
    if (curls.every((v) => v > 0.68)) {
      this.clearIntent()
      this.held = []
      return hits
    }
    for (let i = 0; i < 4; i++) {
      const curl = curls[i]
      if (curl < 0.29) {
        // Уверенное распрямление взводит удар сразу. Пограничное
        // подтверждаем на втором кадре, чтобы не повторять удержание.
        if (curl < 0.21 || this.releasing[i] || !this.held.includes(i)) {
          this.extended[i] = true
          this.blocked[i] = false
          this.held = this.held.filter((j) => j !== i)
        }
        this.releasing[i] = true
      } else this.releasing[i] = false

      if (!this.extended[i] || curl < this.profile.bend[i]) {
        this.pendingBend[i] = 0
        continue
      }
      // Соседние пальцы часто следуют за ведущим. Два глубоких
      // сгиба или отдельное последующее движение остаются аккордом.
      const follows = [i - 1, i + 1].some((j) => {
        if (j < 0 || j > 3 || Math.max(i, j) < 2) return false
        if (this.held.includes(j) && t - this.lastHit[j] > 150 && !this.blocked[i]) return false
        const coupled = this.profile.coupling[j][i]
        return (
          curls[j] > 0.72 &&
          ((curls[j] - curl > 0.16 && curl < 0.82) ||
            (coupled > 0 && curl < Math.min(0.91, coupled + 0.07) && curls[j] > curl + 0.08))
        )
      })
      if (follows) this.blocked[i] = true
      if (this.blocked[i] && (follows || curl < 0.82)) {
        this.pendingBend[i] = 0
        continue
      }
      if (curl < 0.82 && !this.pendingBend[i]) {
        this.pendingBend[i] = t
        continue
      }
      this.extended[i] = false
      if (t - this.lastHit[i] > 115) {
        this.onset[i] = this.pendingBend[i] || t
        this.held.push(i)
        this.lastHit[i] = t
        hits.push(i)
      }
      this.pendingBend[i] = 0
    }
    return hits
  }
  private touch(input: FingerInput, t: number): number[] {
    const { distances, curls, depth, padGaps } = input
    const nearest = Math.min(...distances)
    const command = this.group >= 3
    if (this.held.length) {
      const i = this.held[0]
      if (distances[i] > 0.4) {
        if (command || distances[i] > 0.49 || this.releasing[i]) {
          this.held = []
          this.ready = nearest > 0.34
        }
        this.releasing[i] = true
      } else this.releasing[i] = false
      return []
    }
    if (nearest > 0.36) this.ready = true
    if (!this.ready) return []
    const scores = distances.map((raw, i) => {
      const z = depth?.[i] ?? 0
      const bent = curls[i]
      const gap = padGaps?.[i] ?? raw
      const contact = raw - Math.min(Math.max(0, raw - gap), 0.045) * bent
      const limit = this.profile.touch[i]
      const relaxed = !command && i >= 2 && (bent >= 0.38 || this.personalTouch) && z < 0.48
      const cutoff = relaxed ? limit + Math.max(0, bent - 0.6) * 0.1 : Math.min(0.245, limit)
      // При большом расхождении по Z прямой палец может лишь
      // перекрывать большой в проекции. Сгибу даём запас на шум Z.
      if ((command ? raw : contact) > cutoff || raw > 0.35 || (z > 0.64 && bent < 0.38)) return Infinity
      const closing = Math.min(0.35, Math.max(0, (this.previous?.distances[i] ?? raw) - raw))
      return contact + 0.23 * Math.min(0.55, z) - 0.13 * bent - 0.07 * closing
    })
    const best = Math.min(...scores)
    if (!Number.isFinite(best)) {
      this.candidate = -1
      return []
    }
    const i = scores.indexOf(best)
    const closeRival = distances.some((d, j) => j !== i && d < 0.36 && Math.abs(d - distances[i]) < 0.09)
    const clear = distances[i] <= (i < 2 ? 0.245 : 0.2) && !closeRival && (depth?.[i] ?? 0) < 0.4
    if (command) {
      // Широкий допуск для нот не расширяет область срабатывания команд.
      if (distances[i] !== nearest || closeRival || t - this.entered < 110 || t - this.lastCommand < 330) {
        this.ready = false
        return []
      }
    } else if (!clear && this.candidate !== i) {
      this.candidate = i
      this.pendingSince = t
      return []
    }
    const onset = this.candidate === i ? this.pendingSince : t
    this.candidate = -1
    this.ready = false
    if (t - this.lastHit[i] < 110) return []
    if (command) this.lastCommand = t
    this.onset[i] = onset
    this.lastHit[i] = t
    this.releasing[i] = false
    this.held = [i]
    return [i]
  }
}

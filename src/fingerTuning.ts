import type { FingerInput, PlayMethod } from './fingers.ts'

export type FingerProfile = { touch: number[]; bend: number[]; coupling: number[][] }

export function defaultProfile(): FingerProfile {
  return {
    touch: [0.245, 0.245, 0.285, 0.3],
    bend: [0.69, 0.69, 0.62, 0.6],
    coupling: Array.from({ length: 4 }, () => [0, 0, 0, 0]),
  }
}

export const fingerProfileKey = 'efir.fingers.v1'
type StoredTuning = {
  version: 1
  touch?: number[]
  bend?: { thresholds: number[]; coupling: number[][] }
}

function four(values: unknown, min: number, max: number): values is number[] {
  return (
    Array.isArray(values) &&
    values.length === 4 &&
    values.every((v) => Number.isFinite(v) && v >= min && v <= max)
  )
}

// Проверяем методы по отдельности. Повреждение одного не сбрасывает другой.
function readTuning(): StoredTuning {
  const result: StoredTuning = { version: 1 }
  const raw = localStorage.getItem(fingerProfileKey)
  if (!raw) return result
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    return result
  }
  if (data?.version !== 1) return result
  const { touch, bend } = data
  const defaults = defaultProfile()
  if (four(touch, 0.245, 0.34) && touch[0] === defaults.touch[0] && touch[1] === defaults.touch[1])
    result.touch = touch
  const limits = bend?.thresholds,
    matrix = bend?.coupling
  if (
    four(limits, 0.44, 0.74) &&
    limits[0] === defaults.bend[0] &&
    limits[1] === defaults.bend[1] &&
    Array.isArray(matrix) &&
    matrix.length === 4 &&
    matrix.every((row, i) => four(row, 0, i < 2 ? 0 : 1) && row[i] === 0)
  )
    result.bend = { thresholds: limits, coupling: matrix }
  return result
}

export function loadFingerTuning() {
  const profile = defaultProfile()
  const tuned: PlayMethod[] = []
  try {
    const { touch, bend } = readTuning()
    if (touch) {
      profile.touch = touch
      tuned.push('touch')
    }
    if (bend) {
      profile.bend = bend.thresholds
      profile.coupling = bend.coupling
      tuned.push('bend')
    }
  } catch {}
  return { profile, tuned }
}

export function saveFingerTuning(method: PlayMethod, profile?: FingerProfile) {
  if (method === 'strike') return false
  try {
    // Сохраняем только пороги и коэффициенты. Учитываем второй режим,
    // даже если он был настроен в другой вкладке после открытия этой.
    const stored = readTuning()
    if (!profile) delete stored[method]
    else if (method === 'touch') stored.touch = profile.touch
    else stored.bend = { thresholds: profile.bend, coupling: profile.coupling }
    if (stored.touch || stored.bend) localStorage.setItem(fingerProfileKey, JSON.stringify(stored))
    else localStorage.removeItem(fingerProfileKey)
    return true
  } catch {
    return false
  }
}

const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x))
const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b)
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
}

export class FingerTuning {
  step = 0
  progress = 0
  prompt = 'Покажи одну раскрытую ладонь'
  private bend: boolean
  private profile: FingerProfile
  private last = -Infinity
  // Только измерения текущего удержания, без кадров и координат руки.
  private samples: { time: number; values: number[] }[] = []

  constructor(method: PlayMethod, current: FingerProfile) {
    this.bend = method === 'bend'
    this.profile = structuredClone(current)
  }

  private reset(prompt: string) {
    this.samples = []
    this.progress = 0
    this.prompt = prompt
    return null
  }

  private instruction() {
    if (this.step === 5) return 'Пальцы настроены'
    if (this.step === 0) return 'Покажи одну раскрытую ладонь'
    if (this.step % 2 === 0) return 'Снова раскрой ладонь'
    const finger = this.step === 1 ? 'безымянный (№ 3)' : 'мизинец (№ 4)'
    return this.bend ? 'Согни ' + finger : 'Сомкни большой палец и ' + finger
  }

  update(inputs: FingerInput[], time: number): FingerProfile | null {
    if (this.step === 5) return null
    const gap = time - this.last
    this.last = time
    if (gap <= 0 || gap > 125 || inputs.length !== 1) {
      // После разрыва сначала нужна раскрытая ладонь, чтобы не принять
      // уже сомкнутые пальцы другой руки за новый жест.
      if (this.step % 2) this.step--
      this.reset(this.instruction())
      if (!inputs.length) return this.reset('Покажи раскрытую ладонь')
      if (inputs.length > 1) return this.reset('Оставь в кадре одну ладонь')
    }
    const { distances, curls, padGaps, depth } = inputs[0]
    if (
      distances.length !== 4 ||
      curls.length !== 4 ||
      !distances.every(Number.isFinite) ||
      !curls.every(Number.isFinite)
    )
      return this.reset('Покажи ладонь целиком')
    const values = this.bend ? curls : distances
    const target = this.step === 1 ? 2 : 3
    const measuring = this.step % 2 === 1
    if (!measuring) {
      if (curls.some((v) => v > 0.32) || (!this.bend && distances.some((v) => v < 0.46)))
        return this.reset(this.instruction())
    } else {
      const others = values.filter((_, i) => i !== target)
      const wrong = this.bend
        ? curls.every((v) => v > 0.68) || Math.max(...others) > Math.max(0.46, values[target] - 0.08)
        : Math.min(...others) < Math.min(0.4, values[target] + 0.05)
      if (wrong) {
        return this.reset(
          this.bend
            ? 'Выпрями соседние пальцы. Согни № ' + (target + 1)
            : 'Коснись большим только № ' + (target + 1),
        )
      }
      if (this.bend) {
        if (values[target] < 0.5) return this.reset(this.instruction())
      } else {
        const gap = distances[target]
        // Для касания подушечкой допустим чуть больший зазор между
        // кончиками. При наложении пальцев по глубине допуск не расширяем.
        const pad = (padGaps?.[target] ?? gap) <= 0.3 && curls[target] >= 0.38
        if (gap > (pad ? 0.34 : 0.32) || (gap > 0.245 && (depth?.[target] ?? 0) >= 0.48))
          return this.reset(this.instruction())
      }
    }

    this.samples.push({ time, values: values.slice() })
    const duration = measuring ? 260 : 160
    const minimum = measuring ? 6 : 4
    const elapsed = time - this.samples[0].time
    this.progress = Math.min(1, elapsed / duration, this.samples.length / minimum)
    this.prompt = measuring ? 'Удерживай № ' + (target + 1) : 'Держи ладонь раскрытой'
    if (this.progress < 1) return null

    if (measuring) {
      const levels = values.map((_, i) => median(this.samples.map((s) => s.values[i])))
      const level = levels[target]
      // Не подстраиваемся под переходную фазу. Одиночный выброс
      // не меняет медиану, а продолжение движения сдвигает окно замера.
      const spread = median(this.samples.map((s) => Math.abs(s.values[target] - level)))
      if (spread > (this.bend ? 0.055 : 0.026)) {
        this.samples.shift()
        this.progress = Math.min(0.95, (time - this.samples[0].time) / duration)
        return null
      }
      if (this.bend) {
        this.profile.bend[target] = clamp(level * 0.79, 0.44, 0.74)
        this.profile.coupling[target] = levels.with(target, 0)
      } else this.profile.touch[target] = clamp(level + 0.075, 0.245, 0.34)
    }
    this.step++
    this.reset(this.instruction())
    if (this.step === 5) {
      this.progress = 1
      return this.profile
    }
    return null
  }
}

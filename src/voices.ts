import { drumSamples } from './kit.ts'
import { voicing, type Song } from './score.ts'

export type Clip = { name: string; rate: number; samples: Float32Array }
const tau = 2 * Math.PI
const sin = (phase: number) => Math.sin(tau * phase)
export const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12)

function drumKit(rate: number) {
  const [, hat, snare, kick, click] = drumSamples(rate)
  let seed = 13,
    low = 0,
    high = 0
  const clap = Float32Array.from({ length: Math.ceil(rate * 0.32) }, (_, i) => {
    const t = i / rate
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const n = seed / 2147483648 - 1
    low += 0.12 * (n - low)
    high += 0.81 * (n - high)
    const bursts = t < 0.036 ? Math.exp(-(t % 0.012) * 190) : 0.66 * Math.exp(-(t - 0.036) * 17)
    return (high - low) * bursts * Math.min(1, t * 2300, (0.32 - t) * 200)
  })
  return [kick, snare, hat, clap, click]
}

// Конечные по длительности голоса. Для клавиш имитируем удар по язычку,
// для баса — быстрое затухание верхних обертонов защипнутой струны.
export function tone(rate: number, lane: number, notes: number[]) {
  const duration = lane === 5 ? 0.42 : lane === 7 ? 0.63 : lane === 6 ? 1.28 : 1.06
  const data = new Float32Array(Math.ceil(rate * duration))
  for (const [j, note] of notes.entries()) {
    const f = hz(note),
      delay = j * 0.011
    for (let i = Math.floor(delay * rate); i < data.length; i++) {
      const t = Math.max(0, i / rate - delay),
        a = f * t
      let v = 0
      if (lane === 5) {
        const phase = a + 0.042 * (1 - Math.exp(-t * 117))
        const string =
          sin(phase) +
          Math.exp(-t * 9) * (0.54 * sin(2 * phase) + 0.27 * sin(3 * phase) + 0.18 * sin(4 * phase))
        v = 0.71 * Math.tanh(1.3 * string) * Math.exp(-t * 6.8) + 0.09 * sin(8.02 * a) * Math.exp(-t * 82)
      } else if (lane === 7) {
        v =
          (0.55 * sin(a) +
            0.34 * sin(3.98 * a) * Math.exp(-t * 21) +
            0.23 * sin(9.6 * a) * Math.exp(-t * 37)) *
          Math.exp(-t * 7)
      } else {
        const fm = 0.16 * Math.exp(-t * 13) * sin(2.003 * a)
        const tine =
          0.61 * sin(a + fm) + 0.24 * sin(1.0022 * a + 0.006) + 0.16 * sin(2.001 * a) * Math.exp(-t * 4)
        const hammer =
          0.22 * sin(5.014 * a + 0.02) * Math.exp(-t * 24) + 0.09 * sin(7.034 * a) * Math.exp(-t * 52)
        v = (tine + hammer) * Math.exp(-t * (lane === 6 ? 3.35 : 4.65)) * (lane === 6 ? 0.32 : 0.67)
      }
      data[i] += v * Math.min(1, t * 500, Math.max(0, (duration - i / rate) / 0.035))
    }
  }
  return data
}
export function slice(clip: Clip, index: number, rate: number) {
  const size = clip.samples.length / 8,
    from = Math.floor((index % 8) * size)
  const length = Math.max(2, Math.floor((size * rate) / clip.rate))
  return Float32Array.from({ length }, (_, i) => {
    const p = from + (i * clip.rate) / rate,
      k = Math.floor(p),
      f = p - k
    return (
      ((clip.samples[k] ?? 0) * (1 - f) + (clip.samples[k + 1] ?? 0) * f) *
      Math.min(1, i / (rate * 0.002), (length - 1 - i) / (rate * 0.012))
    )
  })
}
export class Bank {
  private drums: Float32Array[]
  private sounds = new Map<string, Float32Array>()
  private rate: number
  private clip?: Clip
  constructor(rate: number, clip?: Clip) {
    this.rate = rate
    this.clip = clip
    this.drums = drumKit(rate)
  }
  get(song: Song, lane: number, pitch: number) {
    if (lane < 4 || lane === 8) return this.drums[lane === 8 ? 4 : lane]
    const notes = voicing(song, lane, pitch)
    const key = [lane, ...notes].join('/')
    let data = this.sounds.get(key)
    if (!data) {
      data = lane === 7 && this.clip ? slice(this.clip, pitch, this.rate) : tone(this.rate, lane, notes)
      if (this.sounds.size >= 96) this.sounds.delete(this.sounds.keys().next().value!)
      this.sounds.set(key, data)
    }
    return data
  }
}

import { clamp } from './gesture.ts'

export const tracks = ['Бочка', 'Малый', 'Хэт', 'Хлопок', 'Клавиши', 'Бас', 'Аккорды', 'Сэмпл']
export const modes = ['Минор', 'Мажор', 'Пентатоника', 'Хроматика']
export const keys = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const scales = [
  [0, 2, 3, 5, 7, 8, 10],
  [0, 2, 4, 5, 7, 9, 11],
  [0, 3, 5, 7, 10],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
]
export type Hit = { pitch: number; velocity: number; extra?: number[] }
export function combinePitch(hit: Hit | null, pitch: number, velocity: number, toggle = false): Hit | null {
  const notes = hit ? [hit.pitch, ...(hit.extra ?? [])] : []
  const found = notes.indexOf(pitch)
  if (found !== -1 && toggle) notes.splice(found, 1)
  else if (found === -1 && notes.length < 8) notes.push(pitch)
  if (!notes.length) return null
  const level = toggle ? (hit?.velocity ?? velocity) : Math.max(hit?.velocity ?? 0, velocity)
  return { pitch: notes[0], velocity: level, ...(notes.length > 1 ? { extra: notes.slice(1) } : {}) }
}
export type Bar = (Hit | null)[][]
export type Song = {
  bars: Bar[]
  bpm: number
  swing: number
  root: number
  scale: number
  levels: number[]
  muted: boolean[]
}
export function emptyBar(): Bar {
  return tracks.map(() => Array(16).fill(null))
}
export function freshSong(): Song {
  return {
    bars: [emptyBar()],
    bpm: 100,
    swing: 0,
    root: 0,
    scale: 0,
    levels: [95, 80, 65, 78, 85, 80, 73, 80],
    muted: tracks.map(() => false),
  }
}
export function validSong(song: Song) {
  return (
    song &&
    Array.isArray(song.bars) &&
    song.bars.length >= 1 &&
    song.bars.length <= 128 &&
    song.bars.every(
      (bar) =>
        Array.isArray(bar) &&
        bar.length === 8 &&
        bar.every(
          (row) =>
            Array.isArray(row) &&
            row.length === 16 &&
            row.every(
              (hit) =>
                hit === null ||
                (Number.isInteger(hit?.pitch) &&
                  hit.pitch >= 0 &&
                  hit.pitch <= 35 &&
                  Number.isFinite(hit.velocity) &&
                  hit.velocity > 0 &&
                  hit.velocity <= 1 &&
                  (hit.extra === undefined ||
                    (Array.isArray(hit.extra) &&
                      hit.extra.length <= 7 &&
                      new Set([hit.pitch, ...hit.extra]).size === hit.extra.length + 1 &&
                      hit.extra.every((n: number) => Number.isInteger(n) && n >= 0 && n <= 35)))),
            ),
        ),
    ) &&
    [song.bpm, song.swing, song.root, song.scale].every(Number.isInteger) &&
    song.bpm >= 60 &&
    song.bpm <= 180 &&
    song.swing >= 0 &&
    song.swing <= 60 &&
    song.root >= 0 &&
    song.root < 12 &&
    song.scale >= 0 &&
    song.scale < 4 &&
    Array.isArray(song.levels) &&
    song.levels.length === 8 &&
    song.levels.every((x) => Number.isFinite(x) && x >= 0 && x <= 100) &&
    Array.isArray(song.muted) &&
    song.muted.length === 8 &&
    song.muted.every((x) => typeof x === 'boolean')
  )
}
export function midi(song: Song, lane: number, pitch: number) {
  const scale = scales[song.scale]
  return (
    [0, 0, 0, 0, 48, 24, 36, 48][lane] +
    song.root +
    Math.floor(pitch / scale.length) * 12 +
    scale[pitch % scale.length]
  )
}
export function voicing(song: Song, lane: number, pitch: number) {
  const root = midi(song, lane, pitch)
  if (lane !== 6) return [root]
  if (song.scale === 3 || song.scale === 2) return [root, root + 3, root + 7]
  return [root, midi(song, lane, pitch + 2), midi(song, lane, pitch + 4)]
}
export function caption(song: Song, lane: number, pitch: number, sliced = false) {
  if (lane < 4) return tracks[lane]
  if (lane === 7 && sliced) return 'S' + ((pitch % 8) + 1)
  const [n, third, fifth] = voicing(song, lane, pitch)
  const name = keys[n % 12]
  if (lane === 6) return name + (fifth - n === 6 ? '°' : third - n === 3 ? 'm' : '')
  return name + (Math.floor(n / 12) - 1)
}
export function padEvent(pad: number, lane: number, octave: number, scale: number, sliced = false) {
  return pad < 4
    ? { lane: pad, pitch: 0 }
    : { lane, pitch: pad - 4 + (lane === 7 && sliced ? 0 : octave * scales[scale].length) }
}
export const padAt = (x: number) => clamp(Math.floor(((x - 0.06) / 0.88) * 12), 11)
export const toolsAt = (x: number) => clamp(Math.floor(x * 8), 7)
export const controlZone = 0.26

// Для удара нужно новое движение вниз. Возврат ладони взводит следующий удар.
export class Strike {
  private last?: { x: number; y: number; t: number; open: boolean }
  private top = 0
  private bottom = 0
  private ready = true
  private lastHit = -Infinity
  private fromToolbar = false
  pad = -1
  tool = -1
  reset() {
    this.last = undefined
    this.pad = this.tool = -1
    this.ready = true
    this.fromToolbar = false
  }
  move(x: number, y: number, open: boolean, t: number) {
    const prev = this.last
    this.last = { x, y, open, t }
    const toolbar = y < controlZone
    this.tool = toolbar ? toolsAt(x) : -1
    const next = padAt(x)
    if (toolbar) {
      this.pad = -1
      this.fromToolbar = true
    } else if (this.pad < 0 || Math.abs(((x - 0.06) / 0.88) * 12 - this.pad - 0.5) > 0.6) this.pad = next
    if (!prev || t - prev.t > 125 || t <= prev.t) {
      this.top = this.bottom = y
      this.ready = true
      return
    }
    const closed = prev.open && !open
    if (toolbar) {
      this.top = this.bottom = y
      if (closed && prev.y < controlZone) return { tool: this.tool }
      return
    }
    const dy = y - prev.y
    const speed = (dy * 1000) / (t - prev.t)
    this.bottom = Math.max(this.bottom, y)
    if (this.bottom - y > 0.046) {
      this.ready = true
      this.bottom = this.top = y
    }
    if (speed < 0.12) this.top = y
    this.top = Math.min(this.top, y)
    if (y > 0.34 && speed < 0.12) this.fromToolbar = false
    const down =
      this.ready &&
      y > 0.34 &&
      !this.fromToolbar &&
      y - this.top > 0.048 &&
      speed > 0.62 &&
      Math.abs(x - prev.x) < 0.065
    if ((closed || down) && t - this.lastHit > 125) {
      this.lastHit = t
      this.ready = false
      this.bottom = y
      return { pad: this.pad, velocity: closed ? 0.9 : Math.min(1, 0.54 + speed * 0.21) }
    }
  }
}

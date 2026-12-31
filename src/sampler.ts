import { Bank, type Clip } from './voices.ts'
import type { Song, Hit } from './score.ts'

export class Sampler {
  readonly context: BaseAudioContext
  private gain: GainNode
  private cache = new WeakMap<Float32Array, AudioBuffer>()
  private bank: Bank
  private nodes = new Set<AudioBufferSourceNode>()
  constructor(destination: AudioNode, clip?: Clip) {
    const ctx = (this.context = destination.context)
    this.gain = ctx.createGain()
    this.gain.connect(destination)
    this.bank = new Bank(ctx.sampleRate, clip)
  }
  replace(clip?: Clip) {
    this.bank = new Bank(this.context.sampleRate, clip)
  }
  level(volume: number, watch = false) {
    const t = this.context.currentTime,
      p = this.gain.gain
    p.cancelAndHoldAtTime(t)
    p.linearRampToValueAtTime(volume, t + 0.008)
    if (watch) p.setValueAtTime(volume, t + 0.1).linearRampToValueAtTime(0, t + 0.16)
  }
  strike(song: Song, lane: number, hit: Hit, when: number) {
    if (song.muted[lane]) return
    if (hit.extra?.length) {
      const velocity = hit.velocity / Math.sqrt(1 + hit.extra.length)
      for (const pitch of [hit.pitch, ...hit.extra]) this.strike(song, lane, { pitch, velocity }, when)
      return
    }
    const ctx = this.context,
      data = this.bank.get(song, lane, hit.pitch)
    let buffer = this.cache.get(data)
    if (!buffer) {
      buffer = ctx.createBuffer(1, data.length, ctx.sampleRate)
      buffer.getChannelData(0).set(data)
      this.cache.set(data, buffer)
    }
    const node = ctx.createBufferSource(),
      level = ctx.createGain()
    level.gain.value = ((song.levels[lane] ?? 100) / 100) * hit.velocity
    node.buffer = buffer
    node.connect(level).connect(this.gain)
    this.nodes.add(node)
    node.onended = () => {
      this.nodes.delete(node)
      node.disconnect()
      level.disconnect()
    }
    node.start(Math.max(when, ctx.currentTime))
  }
  hush() {
    this.level(0)
    for (const source of this.nodes) source.stop(this.context.currentTime + 0.012)
    this.nodes.clear()
  }
}

const dbName = 'efir.sound'
export function clipStore(value?: Clip | null): Promise<Clip | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('clip')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const transaction = db.transaction('clip', value === undefined ? 'readonly' : 'readwrite')
      const store = transaction.objectStore('clip')
      const operation =
        value === undefined
          ? store.get('current')
          : value
            ? store.put(value, 'current')
            : store.delete('current')
      transaction.oncomplete = () => {
        db.close()
        resolve(value === undefined ? operation.result : (value ?? undefined))
      }
      transaction.onabort = () => {
        db.close()
        reject(transaction.error)
      }
    }
  })
}
export async function decodeClip(file: File): Promise<Clip> {
  if (file.size > 24 * 1024 * 1024) throw Error('Выбери файл до 24 МБ')
  const rate = 44100
  const decoder = new OfflineAudioContext(1, 1, rate)
  const audio = await decoder.decodeAudioData(await file.arrayBuffer())
  if (audio.duration < 0.08) throw Error('Нужен звук длиннее 80 мс')
  const samples = new Float32Array(Math.min(audio.length, rate * 12))
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c)
    for (let i = 0; i < samples.length; i++) samples[i] += data[i] / audio.numberOfChannels
  }
  let peak = 0
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
  if (peak < 0.00001) throw Error('В этом файле тишина')
  for (let i = 0; i < samples.length; i++) samples[i] *= 0.85 / peak
  return { name: file.name, samples, rate }
}

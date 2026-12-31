import type { Song } from './score.ts'
import type { Clip } from './voices.ts'
import { duration } from './rhythm.ts'
import { Sampler } from './sampler.ts'

export function wav(samples: Float32Array, rate: number) {
  const data = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const text = (pos: number, s: string) => [...s].forEach((v, i) => data.setUint8(pos + i, v.charCodeAt(0)))
  const u16 = (pos: number, value: number) => data.setUint16(pos, value, true)
  const u32 = (pos: number, value: number) => data.setUint32(pos, value, true)
  text(0, 'RIFF')
  u32(4, data.byteLength - 8)
  text(8, 'WAVEfmt ')
  u32(16, 16)
  u16(20, 1)
  u16(22, 1)
  u32(24, rate)
  u32(28, rate * 2)
  u16(32, 2)
  u16(34, 16)
  text(36, 'data')
  u32(40, samples.length * 2)
  let max = 0.001
  for (const x of samples) max = Math.max(max, Math.abs(x))
  const k = Math.min(2, 0.95 / max)
  for (let i = 0; i < samples.length; i++) data.setInt16(44 + i * 2, Math.round(samples[i] * k * 32767), true)
  return new Blob([data.buffer], { type: 'audio/wav' })
}
export async function renderSong(song: Song, clip?: Clip) {
  const rate = 44100
  const ctx = new OfflineAudioContext(1, Math.ceil(((240 / song.bpm) * song.bars.length + 1.5) * rate), rate)
  const sampler = new Sampler(ctx.destination, clip)
  let t = 0
  for (const bar of song.bars) {
    for (let j = 0; j < 16; j++) {
      bar.forEach((row, lane) => {
        const hit = row[j]
        if (hit) sampler.strike(song, lane, hit, t)
      })
      t += duration(j, song.bpm, song.swing)
    }
  }
  const data = (await ctx.startRendering()).getChannelData(0)
  let length = Math.floor(t * rate)
  for (let i = data.length - 1; i >= length; i--)
    if (Math.abs(data[i]) > 0.0001) {
      length = Math.min(data.length, i + 180)
      break
    }
  return wav(data.subarray(0, length), rate)
}

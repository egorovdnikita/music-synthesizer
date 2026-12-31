import assert from 'node:assert/strict'
import test from 'node:test'
import { Synth } from '../src/audio.ts'
import { defaults } from '../src/gesture.ts'

class Param {
  value = 0
  events: [number, number][] = []
  cancelAndHoldAtTime(t: number) {
    this.events = this.events.filter(([, at]) => at <= t)
    return this
  }
  cancelScheduledValues(t: number) {
    return this.cancelAndHoldAtTime(t)
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.events.push([v, t])
    return this
  }
  setValueAtTime(v: number, t: number) {
    return this.linearRampToValueAtTime(v, t)
  }
  setTargetAtTime(v: number, t: number) {
    return this.linearRampToValueAtTime(v, t)
  }
}
function node() {
  return {
    gain: new Param(),
    frequency: new Param(),
    Q: new Param(),
    threshold: new Param(),
    ratio: new Param(),
    knee: new Param(),
    attack: new Param(),
    release: new Param(),
    delayTime: new Param(),
    connect: (n: unknown) => n,
    disconnect() {},
    start() {},
    stop() {},
  }
}
class Context {
  currentTime = 0
  state = 'suspended'
  gains: ReturnType<typeof node>[] = []
  createGain() {
    const gain = node()
    this.gains.push(gain)
    return gain
  }
  createOscillator = node
  createBiquadFilter = node
  createAnalyser = node
  createDynamicsCompressor = node
  createDelay = node
  close() {}
}
test('Если Worker завис, мастер сам затихает к 180 мс. Регулятор не продлевает ноту', () => {
  Object.assign(globalThis, { AudioContext: Context })
  const synth = new Synth()
  const ctx = synth.context as unknown as Context
  const voice = { hz: 440, level: 1, color: 0.5, open: true, hand: [], palm: { x: 0.5, y: 0.5 } }
  synth.play(voice, defaults)
  const master = ctx.gains.find((g) => g.gain.events.some(([, time]) => time === 0.1))!.gain
  assert.deepEqual(master.events.slice(-2), [
    [0.3, 0.1],
    [0, 0.168],
  ])
  ctx.currentTime = 0.07
  synth.play(voice, { ...defaults, volume: 65 }, false)
  assert.deepEqual(master.events.slice(-2), [
    [0.65, 0.1],
    [0, 0.168],
  ])
  ctx.currentTime = 0.08
  synth.play(voice, { ...defaults, echo: 40 })
  assert.equal(master.events.at(-1)![1], 0.08 + 0.168)
  synth.play(voice, { ...defaults, muted: true })
  assert.equal(master.events.at(-1)![0], 0)
  assert.ok(master.events.at(-1)![1] <= 0.16)
  synth.close()
})

import { Studio } from '../src/studio.ts'
class DrumContext extends Context {
  sampleRate = 48000
  hits: number[] = []
  createBuffer() {
    return { copyToChannel() {} }
  }
  createBufferSource() {
    return {
      ...node(),
      start: (time: number) => {
        this.hits.push(time)
      },
    }
  }
}

test('Удар звучит сразу и не дублируется на ближайшем будущем шаге. Бит затихает независимо от ноты', () => {
  Object.assign(globalThis, { AudioContext: DrumContext })
  const synth = new Synth(),
    studio = new Studio()
  const ctx = synth.context as unknown as DrumContext
  const beat = { hz: 440, level: 1, color: 0.5, open: true, hand: [], palm: { x: 0.4, y: 0.78 } }
  const start = performance.now()
  try {
    studio.select(3)
    studio.setTempo({ bpm: 60 })
    studio.attach(synth, defaults)
    studio.hand(beat, start)
    assert.equal(ctx.hits.length, 1) // Метроном
    ctx.currentTime = 0.09
    studio.hand({ ...beat, open: false }, start + 90)
    ctx.currentTime = 0.17
    studio.hand(beat, start + 170)
    assert.equal(studio.snapshot.rows[3][1], true)
    assert.deepEqual(ctx.hits, [0.012, 0.17])
    const drums = ctx.gains.find((g) => g.gain.events.some(([v, t]) => v === 0 && t === 0.17 + 0.165))!.gain
    ctx.currentTime = 0.22
    studio.hand(beat, start + 220)
    studio['tick']()
    assert.equal(ctx.hits.length, 2)
    synth.play(beat, defaults)
    ctx.currentTime = 0.29
    synth.play(beat, defaults)
    assert.deepEqual(drums.events.at(-1), [0, 0.22 + 0.165])
    studio.configure({ ...defaults, muted: true })
    assert.equal(drums.events.at(-1)![0], 0)
  } finally {
    studio.detach()
    synth.close()
  }
})

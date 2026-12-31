import test from 'node:test'
import assert from 'node:assert/strict'
import { DuoTracker, type Candidate } from '../src/duo.ts'
import { defaults } from '../src/gesture.ts'
import { BeatGesture, Clock, duration, laneAt, patterns, sequence } from '../src/rhythm.ts'
import { drumSamples } from '../src/kit.ts'
import { Studio } from '../src/studio.ts'

function palm(x: number, y: number, side: string, open = true): Candidate {
  const points = Array.from({ length: 21 }, () => ({ x, y }))
  points[5].x -= 0.04
  points[17].x += 0.04
  if (open) points[8].y -= 0.16
  return { points, side }
}
const right = palm(0.2, 0.5, 'Left'),
  left = palm(0.8, 0.7, 'Right')
function simulate() {
  const duo = new DuoTracker()
  let t = 0
  return (...hands: Candidate[]) => duo.update(hands, 1280, 720, (t += 33), defaults)
}
test('Две роли сохраняются при смене порядка результатов и выходе одной руки', () => {
  const update = simulate()
  update(left)
  assert.ok(update(left).melody)
  update(right, left)
  for (let i = 0; i < 100; i++) {
    const { melody, beat } = i % 2 ? update(right, left) : update(left, right)
    assert.equal(melody?.palm.x, 0.8)
    assert.equal(beat?.palm.x, 0.2)
  }
  for (let i = 0; i < 40; i++) {
    const { melody, beat } = update(right)
    assert.equal(melody, null)
    assert.equal(beat?.palm.x, 0.2)
  }
  update(left, right)
  assert.equal(update(right, left).melody?.palm.x, 0.8)
  const { melody, beat } = update(left)
  assert.equal(beat, null)
  assert.ok(melody)
})
test('Одновременный вход, независимые щипки и новый вход после паузы', () => {
  const update = simulate()
  update(left, right)
  const dual = update(right, left)
  assert.equal(dual.melody?.hz, 440)
  assert.equal(dual.beat?.palm.x, 0.8)
  const closed = palm(0.2, 0.5, 'Left', false)
  for (let i = 0; i < 5; i++) update(closed, left)
  const v = update(closed, left)
  assert.equal(v.melody?.open, false)
  assert.equal(v.beat?.open, true)
  for (let i = 0; i < 24; i++) update()
  update(left)
  assert.equal(update(left).melody?.palm.x, 0.8)
})
test('Жест бита выбирает дорожку, пишет один шаг и отделяет длинное удержание', () => {
  const g = new BeatGesture()
  assert.equal(g.move(0.76, false, 0).wait, true)
  assert.equal(g.move(0.76, true, 70).tap, undefined)
  g.move(0.76, false, 100)
  assert.equal(g.move(0.76, true, 180).tap, 3)
  assert.equal(g.move(0.76, true, 220).tap, undefined)
  g.move(0.4, false, 250)
  assert.equal(g.move(0.4, false, 810).choosing, true)
  const change = g.move(0.4, true, 855, 0.65)
  assert.equal(change.select, 1)
  assert.equal(change.tempoDelta, 18)
  assert.equal(change.tap, undefined)
  g.move(0.22, false, 1000)
  g.reset()
  assert.equal(g.move(0.22, true, 1100).tap, undefined)
  assert.equal(laneAt(0.51, 1), 1)
  assert.equal(laneAt(0.55, 1), 2)
})
test('Свинг сдвигает слабые доли, сохраняя длительность такта', () => {
  for (const bpm of [60, 92, 122, 180]) {
    for (const swing of [0, 20, 60]) {
      const bar = Array.from({ length: 16 }, (_, i) => duration(i, bpm, swing)).reduce((a, b) => a + b)
      assert.ok(Math.abs(bar - 240 / bpm) < 1e-10)
    }
  }
})
test('Музыкальные часы не дублируют шаги и округляют через границу такта', () => {
  const clock = new Clock(0),
    played: number[] = []
  for (let ms = 0; ms < 2010; ms += 18)
    clock.schedule(
      ms / 1000,
      () => ({ bpm: 120, swing: 0 }),
      (s) => played.push(s.index),
    )
  assert.deepEqual(played, [...Array.from({ length: 16 }, (_, i) => i), 0])
  assert.equal(clock.nearest(1.965).index, 0)
  assert.equal(clock.nearest(1.9).index, 15)
  assert.equal(clock.at(1.99), 15)
  const skipped: number[] = []
  clock.schedule(
    10,
    () => ({ bpm: 120, swing: 0 }),
    (s) => skipped.push(s.index),
  )
  assert.deepEqual(skipped, [0])
})
test('Каждый ритм и его история независимы. Очистку и сброс можно отменить', () => {
  const studio = new Studio()
  studio.clear()
  assert.deepEqual(studio.snapshot.rows, sequence(3))
  studio.undo()
  assert.deepEqual(studio.snapshot.rows, sequence(0))
  studio.select(3)
  studio.toggle(3, 0)
  studio.select(0)
  assert.deepEqual(studio.snapshot.rows, sequence(0))
  studio.select(3)
  assert.equal(studio.snapshot.rows[3][0], true)
  studio.restore()
  studio.undo()
  assert.equal(studio.snapshot.rows[3][0], true)
  studio.undo()
  assert.deepEqual(studio.snapshot.rows, sequence(3))
  for (let i = 0; i < patterns.length; i++) {
    assert.deepEqual(
      sequence(i).map((r) => r.length),
      [16, 16, 16, 16],
    )
  }
})
test('Синтезированные удары начинаются и заканчиваются в нуле, без перегрузки', () => {
  for (const rate of [44100, 48000])
    for (const sample of drumSamples(rate)) {
      assert.equal(Math.abs(sample[0]), 0)
      assert.equal(Math.abs(sample.at(-1)!), 0)
      const peak = Math.max(...sample.map(Math.abs))
      assert.ok(peak > 0.1 && peak < 1)
    }
})

test('Сглаживание 80 мс не скрадывает короткий щипок ударной руки', () => {
  const duo = new DuoTracker()
  const slow = { ...defaults, smoothing: 80 }
  const move = (hand: Candidate, t: number) => duo.update([right, hand], 1280, 720, t, slow)
  move(left, 0)
  assert.ok(move(left, 33).beat?.open)
  const pinch = palm(0.8, 0.7, 'Right', false)
  assert.equal(move(pinch, 66).beat?.open, false)
  assert.equal(move(pinch, 99).beat?.open, false)
  assert.equal(move(left, 132).beat?.open, true)
})

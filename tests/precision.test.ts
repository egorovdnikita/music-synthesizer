import test from 'node:test'
import assert from 'node:assert/strict'
import { FingerGesture, measureFingers, type FingerInput, type PlayMethod } from '../src/fingers.ts'
import { Composer } from '../src/composer.ts'
import type { Voice } from '../src/gesture.ts'

// Искусственные последовательности 30 кадров/с. Сравниваем набор атак с учётом повторов.
const f = (d: Record<number, number> = {}, c: Record<number, number> = {}) => ({
  distances: Object.assign([0.94, 1.13, 1.32, 1.53], d),
  curls: Object.assign([0.09, 0.08, 0.09, 0.12], c),
})
const rest = f(),
  repeat = (v: FingerInput, n: number) => Array(n).fill(v)
const cases: { group: string; name: string; mode: PlayMethod; expected: string; frames: FingerInput[] }[] = []
const add = (group: string, name: string, mode: PlayMethod, expected: string, frames: FingerInput[]) =>
  cases.push({ group, name, mode, expected, frames: [...repeat(rest, 7), ...frames, ...repeat(rest, 5)] })
for (const i of [2, 3]) {
  const j = i === 2 ? 3 : 2,
    N = i + 1
  const pinch = (d: number, c = 0.78) => f({ [i]: d }, { [i]: c })
  const flex = (a: number, b = 0.12) => f({}, { [i]: a, [j]: b })
  for (const d of [0.25, 0.27, 0.29, 0.3])
    add('Неполное касание', '№' + N + ' ' + d, 'touch', '' + N, [
      pinch(0.57, 0.32),
      pinch(0.39, 0.49),
      ...repeat(pinch(d), 4),
      pinch(0.44, 0.36),
    ])
  add('Сосед при касании', '№' + N + ' сосед кратко ближе', 'touch', '' + N, [
    f({ [i]: 0.46, [j]: 0.38 }, { [i]: 0.48, [j]: 0.29 }),
    f({ [i]: 0.24, [j]: 0.21 }, { [i]: 0.69, [j]: 0.37 }),
    ...repeat(f({ [i]: 0.13, [j]: 0.29 }, { [i]: 0.86, [j]: 0.39 }), 4),
  ])
  add('Сосед при касании', '№' + N + ' сначала сосед', 'touch', '' + N, [
    f({ [i]: 0.44, [j]: 0.49 }, { [i]: 0.45, [j]: 0.22 }),
    f({ [i]: 0.29, [j]: 0.23 }, { [i]: 0.66, [j]: 0.29 }),
    ...repeat(f({ [i]: 0.16, [j]: 0.34 }, { [i]: 0.84, [j]: 0.43 }), 3),
  ])
  for (const a of [0.63, 0.72, 0.77])
    add('Сопутствующий сгиб', '№' + N + ' / ' + a, 'bend', '' + N, [
      flex(0.49, 0.29),
      flex(0.86, 0.52),
      ...repeat(flex(0.98, a), 5),
      flex(0.66, 0.47),
    ])
  add('Сопутствующий сгиб', '№' + N + ' одновременный', 'bend', '' + N, [
    flex(0.54, 0.42),
    ...repeat(flex(0.96, 0.73), 4),
  ])
  add('Сопутствующий сгиб', '№' + N + ' слабый одиночный', 'bend', '' + N, [
    flex(0.48),
    ...repeat(flex(0.66), 4),
  ])
  add('Покой', '№' + N + ' пальцы рядом', 'touch', '', [...repeat(pinch(0.285, 0.13), 7)])
  add('Покой', '№' + N + ' одиночный выброс', 'touch', '', [pinch(0.235, 0.11)])
  add('Покой', '№' + N + ' шум сгиба', 'bend', '', [flex(0.22), flex(0.71), flex(0.21)])
  add('Удержание', '№' + N + ' щипок с дрожанием', 'touch', '' + N, [
    ...repeat(pinch(0.14), 6),
    pinch(0.42),
    ...repeat(pinch(0.15), 5),
  ])
  add('Удержание', '№' + N + ' сгиб с дрожанием', 'bend', '' + N, [
    ...repeat(flex(0.92), 6),
    flex(0.28),
    ...repeat(flex(0.87), 5),
  ])
  add('Повтор', '№' + N + ' разомкнул и коснулся', 'touch', '' + N + N, [
    ...repeat(pinch(0.12), 4),
    ...repeat(rest, 3),
    ...repeat(pinch(0.12), 3),
  ])
  add('Повтор', '№' + N + ' два сгиба', 'bend', '' + N + N, [
    ...repeat(flex(0.91), 4),
    ...repeat(rest, 3),
    ...repeat(flex(0.92), 3),
  ])
}
for (const [a, b] of [
  [0.91, 0.95],
  [0.87, 0.84],
  [0.93, 0.86],
])
  add('Аккорды', '3+4 ' + a + '/' + b, 'bend', '34', [
    f({}, { 2: 0.53, 3: 0.54 }),
    ...repeat(f({}, { 2: a, 3: b }), 5),
  ])
add('Аккорды', '3+4 с отставанием', 'bend', '34', [
  f({}, { 2: 0.83, 3: 0.63 }),
  ...repeat(f({}, { 2: 0.93, 3: 0.91 }), 5),
])
add('Покой', 'сжатый кулак', 'bend', '', repeat(f({}, [0.92, 0.94, 0.95, 0.93]), 5))
add('Покой', 'раскрытая ладонь', 'touch', '', repeat(rest, 60))

for (const { group, name, mode, expected, frames } of cases) {
  test(group + ' · ' + name, () => {
    const gesture = new FingerGesture(),
      hits: number[] = []
    frames.forEach((v, t) => {
      for (const n of gesture.move(0.5, 0.6, v, 1000 + (t * 1000) / 30, mode)) hits.push(n + 1)
    })
    assert.equal(hits.sort().join(''), expected)
  })
}

test('Если кончики перекрылись, преимущество у ближайшего по глубине пальца', () => {
  const g = new FingerGesture()
  g.move(0.5, 0.5, rest, 0, 'touch')
  const overlap = { ...f({ 2: 0.12, 3: 0.15 }, { 2: 0.59, 3: 0.7 }), depth: [0.3, 0.4, 0.5, 0.04] }
  assert.deepEqual(g.move(0.5, 0.5, overlap, 33, 'touch'), [])
  assert.deepEqual(g.move(0.5, 0.5, overlap, 66, 'touch'), [3])
  assert.equal(g.onset[3], 33)
})
test('Прямые пальцы на разной глубине не должны играть при пересечении на экране', () => {
  const g = new FingerGesture()
  g.move(0.5, 0.5, rest, 0, 'touch')
  const overlap = { ...f({ 2: 0.13 }), depth: [0.1, 0.1, 0.86, 0.1] }
  for (let t = 33; t <= 198; t += 33) assert.deepEqual(g.move(0.5, 0.5, overlap, t, 'touch'), [])
})
test('Близкое касание подушечкой требует второго кадра и не включает верхние команды', () => {
  for (const y of [0.5, 0.2]) {
    const g = new FingerGesture()
    const v = { ...f({ 3: 0.335 }, { 3: 0.8 }), padGaps: [1, 1, 1, 0.26] }
    for (let t = 0; t <= 200; t += 50) g.move(0.25, y, rest, t, 'touch')
    assert.deepEqual(g.move(0.25, y, v, 233, 'touch'), [])
    assert.deepEqual(g.move(0.25, y, v, 266, 'touch'), y === 0.5 ? [3] : [])
  }
})
test('После пропуска кадров и переноса руки нет отложенного удара', () => {
  for (const [x, t] of [
    [0.2, 66],
    [0.5, 185],
  ]) {
    const g = new FingerGesture(),
      soft = f({ 3: 0.27 }, { 3: 0.64 })
    g.move(0.5, 0.6, rest, 0, 'touch')
    assert.deepEqual(g.move(0.5, 0.6, soft, 33, 'touch'), [])
    assert.deepEqual(g.move(x, 0.6, soft, t, 'touch'), [])
    assert.deepEqual(g.move(x, 0.6, soft, t + 33, 'touch'), [])
  }
})
test('Координата глубины пересчитывается по ширине кадра независимо от его пропорций', () => {
  for (const [w, h] of [
    [640, 480],
    [1280, 720],
  ]) {
    const hand = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }))
    hand[17].y += 100 / h
    hand[20].z += 50 / w
    const data = measureFingers(hand, w, h)
    assert.ok(Math.abs(data.depth![3] - 0.5) < 1e-8)
    assert.ok(data.curls.every(Number.isFinite))
  }
})
test('Настройка не меняет трек, не запускает инструменты и сбрасывается отдельно', () => {
  const c = new Composer(),
    song = c.snapshot.song
  c.method('touch')
  c.startTuning()
  assert.ok(c.snapshot.tuning)
  let t = 0
  const hold = (fingers: FingerInput) => {
    const v: Voice = { hand: [], palm: { x: 0.8, y: 0.18 }, hz: 440, level: 1, open: true, color: 0, fingers }
    for (let j = 0; j < 13; j++) c.update([v, null], (t += 33))
  }
  hold(rest)
  hold(f({ 0: 0.1 }))
  assert.ok(!c.snapshot.armed)
  hold(f({ 2: 0.28 }, { 2: 0.64 }))
  hold(rest)
  hold(f({ 3: 0.29 }, { 3: 0.7 }))
  hold(rest)
  assert.equal(c.snapshot.tuning, '')
  assert.deepEqual(c.snapshot.tuned, ['touch'])
  assert.ok(c.fingers[0].profile.touch[2] > 0.3)
  assert.ok(c.fingers[1].profile.touch[3] > 0.3)
  assert.equal(c.snapshot.song, song)
  assert.equal(c.snapshot.playing, false)
  c.method('bend')
  c.startTuning()
  c.stop()
  assert.equal(c.snapshot.tuning, '')
  assert.ok(c.fingers[0].profile.touch[2] > 0.3)
  c.method('touch')
  c.clearTuning()
  assert.equal(c.fingers[0].profile.touch[2], 0.285)
  assert.deepEqual(c.snapshot.tuned, [])
})

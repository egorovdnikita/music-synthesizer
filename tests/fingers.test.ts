import test from 'node:test'
import assert from 'node:assert/strict'
import { FingerGesture, groupAt, measureFingers, tips } from '../src/fingers.ts'
import { combinePitch, freshSong, validSong } from '../src/score.ts'
import { Sampler } from '../src/sampler.ts'

const open = { distances: [1, 1, 1, 1], curls: [0, 0, 0, 0] }
const pinch = (i: number) => ({ ...open, distances: open.distances.with(i, 0.18) })
const bend = (...indices: number[]) => ({
  ...open,
  curls: tips.map((_, i) => (indices.includes(i) ? 0.88 : 0.1)),
})

test('Все четыре касания считаются в пикселях. Поворот, зеркало и пропорции кадра сохраняют сгиб', () => {
  const pose = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }))
  tips.forEach((tip, i) => {
    for (let k = 0; k < 4; k++) pose[tip - 3 + k] = { x: i * 30 - 45, y: -100 - 25 * k }
  })
  pose[4] = { x: -27, y: -159 }
  pose[19] = { x: 46, y: -103 }
  pose[20] = { x: 46, y: -74 }
  for (const [w, h, angle, mirror] of [
    [1280, 720, 0, 1],
    [640, 480, 0.78, -1],
    [960, 540, 2, 1],
  ]) {
    const sin = Math.sin(angle),
      cos = Math.cos(angle)
    const points = pose.map(({ x, y }) => ({
      x: 0.5 + (mirror * (x * cos - y * sin)) / w,
      y: 0.5 + (x * sin + y * cos) / h,
    }))
    const { distances, curls } = measureFingers(points, w, h)
    assert.ok(Math.abs(distances[1] - 20 / 90) < 1e-6)
    assert.equal(distances.indexOf(Math.min(...distances)), 1)
    assert.ok(curls.slice(0, 3).every((v) => v < 0.29))
    assert.ok(curls[3] > 0.69)
  }
})
test('Каждый палец даёт одну атаку. Для повтора требуется разомкнуть пальцы', () => {
  const g = new FingerGesture()
  for (let i = 0; i < 4; i++) {
    const t = i * 150
    g.move(0.5, 0.6, open, t, 'touch')
    assert.deepEqual(g.move(0.5, 0.6, pinch(i), t + 33, 'touch'), [i])
    assert.deepEqual(g.move(0.5, 0.6, pinch(i), t + 66, 'touch'), [])
    assert.deepEqual(g.held, [i])
    assert.deepEqual(g.move(0.5, 0.6, open, t + 99, 'touch'), [])
  }
})
test('При касании нескольких пальцев срабатывает только ближайший. Дрожание не повторяет удар', () => {
  const g = new FingerGesture()
  g.move(0.5, 0.6, open, 0, 'touch')
  const action = (distance: number, t: number) =>
    g.move(0.5, 0.6, { ...open, distances: [1, 0.23, distance, 1] }, t, 'touch')
  assert.deepEqual(action(0.1, 33), [2])
  assert.deepEqual(action(0.32, 66), [])
  assert.deepEqual(action(0.19, 166), [])
  assert.deepEqual(g.held, [2])
})
test('Возврат в кадр с сомкнутыми пальцами и перенос между группами не играют случайную ноту', () => {
  const g = new FingerGesture()
  assert.deepEqual(g.move(0.2, 0.6, pinch(1), 0, 'touch'), [])
  g.move(0.2, 0.6, open, 33, 'touch')
  assert.deepEqual(g.move(0.5, 0.6, pinch(2), 66, 'touch'), [])
  g.move(0.5, 0.6, open, 100, 'touch')
  assert.deepEqual(g.move(0.5, 0.6, pinch(1), 300, 'touch'), [])
  assert.deepEqual(g.move(0.5, 0.6, open, 332, 'touch'), [])
  assert.deepEqual(g.move(0.5, 0.6, pinch(1), 365, 'touch'), [1])
  assert.deepEqual(g.move(0.8, 0.6, pinch(1), 400, 'touch'), [])
  assert.equal(g.group, 1)
})
test('На границах всех групп действует гистерезис', () => {
  assert.equal(groupAt(0.35, 0.6, 0), 0)
  assert.equal(groupAt(0.38, 0.6, 0), 1)
  assert.equal(groupAt(0.65, 0.6, 2), 2)
  assert.equal(groupAt(0.62, 0.6, 2), 1)
  assert.equal(groupAt(0.4, 0.29, 1), 1)
  assert.equal(groupAt(0.4, 0.24, 1), 3)
  assert.equal(groupAt(0.52, 0.31, 3), 3)
  assert.equal(groupAt(0.58, 0.21, 3), 4)
  assert.equal(groupAt(0.8, 0.36, 4), 2)
})
test('Команда требует устойчивого наведения и явного касания даже в режиме сгиба', () => {
  const g = new FingerGesture()
  g.move(0.2, 0.2, open, 0, 'bend')
  assert.deepEqual(g.move(0.2, 0.2, pinch(0), 66, 'bend'), [])
  assert.deepEqual(g.move(0.2, 0.2, bend(2), 122, 'bend'), [])
  assert.deepEqual(g.move(0.2, 0.2, pinch(0), 160, 'bend'), [0])
  g.move(0.2, 0.2, open, 233, 'bend')
  assert.deepEqual(g.move(0.2, 0.2, pinch(1), 300, 'bend'), [])
  g.move(0.2, 0.2, open, 410, 'bend')
  assert.deepEqual(g.move(0.2, 0.2, pinch(1), 520, 'bend'), [1])
})
test('Две кисти играют одновременно. Сгиб нескольких пальцев даёт созвучие, кулак молчит', () => {
  const left = new FingerGesture(),
    right = new FingerGesture()
  left.move(0.2, 0.6, open, 0, 'bend')
  right.move(0.8, 0.6, open, 0, 'bend')
  assert.deepEqual(left.move(0.2, 0.6, bend(1), 33, 'bend'), [1])
  assert.deepEqual(right.move(0.8, 0.6, bend(0, 2, 3), 33, 'bend'), [0, 2, 3])
  assert.deepEqual(right.move(0.8, 0.6, bend(0, 2, 3), 66, 'bend'), [])
  assert.deepEqual(right.move(0.8, 0.6, bend(0, 1, 2, 3), 99, 'bend'), [])
  assert.deepEqual(right.held, [])
  assert.deepEqual(left.held, [1])
})
test('В одной ячейке сохраняется до восьми нот. Редактор убирает одну ноту, дубль не добавляется', () => {
  let hit = combinePitch(null, 0, 0.7)
  for (let i = 0; i < 9; i++) hit = combinePitch(hit, i, 0.8)
  assert.deepEqual(hit, { pitch: 0, velocity: 0.8, extra: [1, 2, 3, 4, 5, 6, 7] })
  hit = combinePitch(hit, 0, 0.91, true)
  assert.deepEqual(hit, { pitch: 1, velocity: 0.8, extra: [2, 3, 4, 5, 6, 7] })
  const song = freshSong()
  song.bars[0][4][0] = hit
  assert.ok(validSong(JSON.parse(JSON.stringify(song))))
  for (const bad of [[1], [4, 4], [-1], [36], [0.5], [1, 2, 3, 4, 5, 6, 7, 8]]) {
    song.bars[0][4][0] = { pitch: 1, velocity: 0.9, extra: bad }
    assert.ok(!validSong(song))
  }
  assert.equal(combinePitch({ pitch: 7, velocity: 1 }, 7, 1, true), null)
})
test('Сэмплер планирует все ноты шага в одно время и соблюдает заглушение дорожки', () => {
  const starts: number[] = []
  const context = {
    sampleRate: 44100,
    currentTime: 0,
    createGain: () => ({
      gain: {},
      connect() {
        return this
      },
    }),
    createBuffer: (_n: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => ({ connect: (to: GainNode) => to, start: (t: number) => starts.push(t) }),
  }
  const sampler = new Sampler({ context } as unknown as AudioNode)
  const song = freshSong(),
    hit = { pitch: 7, velocity: 0.91, extra: [9, 11] }
  sampler.strike(song, 4, hit, 0.5)
  assert.deepEqual(starts, [0.5, 0.5, 0.5])
  song.muted[4] = true
  sampler.strike(song, 4, hit, 1)
  assert.equal(starts.length, 3)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultProfile, FingerTuning, type FingerProfile } from '../src/fingerTuning.ts'
import type { FingerInput, PlayMethod } from '../src/fingers.ts'

const open = { distances: [1, 1, 1, 1], curls: [0.07, 0.04, 0.1, 0.08] }
const touch = (i: number, value: number) => ({ ...open, distances: open.distances.with(i, value) })
const bend = (ring: number, pinky: number) => ({ ...open, curls: [0.07, 0.16, ring, pinky] })

function trial(method: PlayMethod, initial = defaultProfile()) {
  const session = new FingerTuning(method, initial)
  let t = 0
  let result: FingerProfile | null = null
  const send = (poses: FingerInput[], count = 1, dt = 33) => {
    for (let i = 0; i < count; i++) {
      const completed = session.update(poses, (t += dt))
      if (completed) result = completed
    }
    return result
  }
  const hold = (pose: FingerInput) => send([pose], 12)
  return { session, hold, send }
}

test('Касания № 3 и 4 настраиваются отдельно. Профиль меняется только после финального раскрытия', () => {
  const before = defaultProfile()
  before.coupling[3][2] = 0.56
  const original = structuredClone(before)
  const { session, hold } = trial('touch', before)
  hold(open)
  assert.match(session.prompt, /3/)
  assert.equal(hold(touch(2, 0.12)), null)
  assert.equal(session.step, 2)
  hold(open)
  assert.match(session.prompt, /4/)
  assert.equal(hold(touch(3, 0.3)), null)
  assert.equal(session.step, 4)
  assert.deepEqual(before, original)
  const result = hold(open)!
  assert.deepEqual(result.touch, [0.245, 0.245, 0.245, 0.34])
  assert.deepEqual(result.bend, original.bend)
  assert.deepEqual(result.coupling, original.coupling)
  assert.notEqual(result.coupling[3], before.coupling[3])
  assert.equal(session.step, 5)
  assert.equal(session.progress, 1)
  assert.equal(session.update([open], 5000), null)
})

test('Сгиб учитывает сопутствующее движение соседей, сохраняя пороги касаний и исходный профиль', () => {
  const before = defaultProfile()
  before.touch[2] = 0.31
  const { hold, send } = trial('bend', before)
  hold(open)
  send([bend(0.82, 0.43)], 4)
  send([bend(0.96, 0.84)])
  send([bend(0.82, 0.43)], 5)
  hold(open)
  hold(bend(0.31, 0.54))
  const result = hold(open)!
  assert.deepEqual(result.touch, before.touch)
  assert.deepEqual(result.bend, [0.69, 0.69, 0.82 * 0.79, 0.44])
  assert.deepEqual(result.coupling[2], [0.07, 0.16, 0, 0.43])
  assert.deepEqual(result.coupling[3], [0.07, 0.16, 0.31, 0])
  assert.deepEqual(before.coupling, defaultProfile().coupling)
})

test('Соседний палец вместо нужного, два почти одинаковых касания и кулак не проходят настройку', () => {
  const tap = trial('touch')
  tap.hold(open)
  tap.hold(touch(3, 0.1))
  tap.hold({ ...open, distances: [1, 1, 0.15, 0.16] })
  assert.equal(tap.session.step, 1)
  assert.equal(tap.session.progress, 0)
  assert.match(tap.session.prompt, /3/)
  const curl = trial('bend')
  curl.hold(open)
  curl.hold(bend(0.65, 0.89))
  assert.match(curl.session.prompt, /соседние/)
  curl.hold({ ...open, curls: [0.9, 0.85, 1, 0.79] })
  assert.equal(curl.session.step, 1)
  curl.hold(bend(0.84, 0.42))
  assert.equal(curl.session.step, 2)
})

test('При потере руки, появлении второй или задержке кадров удержание начинается заново', () => {
  for (const lost of [[], [open, open], [touch(2, 0.13)]]) {
    const { hold, session, send } = trial('touch')
    hold(open)
    send([touch(2, 0.13)], 7)
    assert.ok(session.progress > 0.6 && session.progress < 1)
    send(lost, 1, lost.length === 1 ? 150 : 33)
    assert.equal(session.progress, 0)
    hold(touch(2, 0.13))
    assert.equal(session.step, 0)
    hold(open)
    hold(touch(2, 0.13))
    assert.equal(session.step, 2)
  }
})

test('Один кадр, быстрое движение и нестабильная дистанция не завершают замер', () => {
  const { hold, send, session } = trial('touch')
  hold(touch(2, 0.1))
  assert.equal(session.step, 0)
  hold(open)
  send([touch(2, 0.13)], 18, 5)
  assert.equal(session.step, 1)
  send([open])
  for (let i = 0; i < 20; i++) send([touch(2, [0.1, 0.2, 0.3][i % 3])])
  assert.equal(session.step, 1)
  hold(touch(2, 0.14))
  assert.equal(session.step, 2)
})

test('Близость подушечек помогает настроить неполное касание, если пальцы близки и по глубине', () => {
  const { hold, session } = trial('touch')
  const pad = { ...touch(2, 0.335), curls: [0, 0, 0.63, 0.2], padGaps: [1, 1, 0.29, 0.8] }
  hold(open)
  hold({ ...pad, depth: [0, 0, 0.7, 0] })
  assert.equal(session.step, 1)
  hold({ ...pad, depth: [0, 0, 0.12, 0] })
  assert.equal(session.step, 2)
})

import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Composer, projectKey } from '../src/composer.ts'
import { defaultProfile, fingerProfileKey, loadFingerTuning, saveFingerTuning } from '../src/fingerTuning.ts'
import type { FingerInput } from '../src/fingers.ts'

function storage(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const data = new Map<string, string>()
  const api = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: api })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  return api
}

const open = { distances: [1, 1, 1, 1], curls: [0, 0, 0, 0] }
function calibrate(c: Composer, method: 'touch' | 'bend') {
  c.method(method)
  c.startTuning()
  let time = 0
  const hold = (fingers: FingerInput) => {
    const hand = { hand: [], palm: { x: 0.5, y: 0.5 }, hz: 440, level: 1, open: true, color: 0, fingers }
    for (let i = 0; i < 12; i++) c.update([hand, null], (time += 33))
  }
  hold(open)
  hold({ distances: [1, 1, 0.27, 0.9], curls: [0.03, 0.14, 0.84, 0.35] })
  hold(open)
  hold({ distances: [1, 1, 0.69, 0.21], curls: [0.03, 0.18, 0.41, 0.71] })
  hold(open)
  assert.equal(c.snapshot.tuning, '')
}

test('После перезагрузки оба метода применяются к обеим рукам, настройки трека не затронуты', (t) => {
  const api = storage(t)
  const c = new Composer()
  calibrate(c, 'touch')
  const next = new Composer()
  assert.deepEqual(next.snapshot.tuned, ['touch'])
  calibrate(next, 'bend')
  const restored = new Composer()
  assert.deepEqual(restored.snapshot.tuned, ['touch', 'bend'])
  for (const hand of restored.fingers) {
    assert.equal(hand.personalTouch, true)
    assert.deepEqual(hand.profile, next.fingers[0].profile)
    assert.equal(hand.profile.touch[2], 0.34)
    assert.equal(hand.profile.coupling[3][2], 0.41)
  }
  const { touch, bend, coupling } = next.fingers[0].profile
  assert.deepEqual(JSON.parse(api.getItem(fingerProfileKey)!), {
    version: 1,
    touch,
    bend: { thresholds: bend, coupling },
  })
  assert.equal(api.getItem(projectKey), null)
})

for (const first of ['touch', 'bend'] as const) {
  test('Сброс удаляет только текущий метод, первым сброшен ' + first, (t) => {
    const api = storage(t)
    const c = new Composer()
    calibrate(c, 'bend')
    calibrate(c, 'touch')
    const second = first === 'touch' ? 'bend' : 'touch'
    const previous = c.fingers[0].profile
    c.method(first)
    c.clearTuning()
    const next = new Composer()
    assert.deepEqual(next.snapshot.tuned, [second])
    assert.deepEqual(next.fingers[1].profile[first], defaultProfile()[first])
    assert.deepEqual(next.fingers[1].profile[second], previous[second])
    assert.deepEqual(
      next.fingers[1].profile.coupling,
      first === 'bend' ? defaultProfile().coupling : previous.coupling,
    )
    assert.equal(next.fingers[0].personalTouch, second === 'touch')
    next.method(second)
    next.clearTuning()
    assert.equal(api.getItem(fingerProfileKey), null)
    assert.deepEqual(new Composer().snapshot.tuned, [])
  })
}

test('Отмена настройки и остановка не затирают сохранённый результат', (t) => {
  const api = storage(t)
  const c = new Composer()
  calibrate(c, 'touch')
  const stored = api.getItem(fingerProfileKey)
  c.startTuning()
  c.cancelTuning()
  c.method('bend')
  c.startTuning()
  c.stop()
  c.method('strike')
  c.clearTuning()
  assert.equal(api.getItem(fingerProfileKey), stored)
  assert.deepEqual(new Composer().snapshot.tuned, ['touch'])
})

test('Повреждённая настройка пропускается, корректный второй метод остаётся доступен', (t) => {
  const api = storage(t)
  const { touch, bend: thresholds, coupling } = defaultProfile()
  const valid = { version: 1, touch, bend: { thresholds, coupling } }
  for (const raw of [
    '{',
    'null',
    '[]',
    JSON.stringify({ ...valid, version: 2 }),
    JSON.stringify({ ...valid, version: '1' }),
  ]) {
    api.setItem(fingerProfileKey, raw)
    assert.deepEqual(loadFingerTuning(), { profile: defaultProfile(), tuned: [] })
  }
  for (const bad of [
    null,
    'touch',
    touch.slice(1),
    touch.with(2, 0.241),
    touch.with(3, 0.36),
    touch.with(3, '0.31'),
    touch.with(1, 0.33),
  ]) {
    api.setItem(fingerProfileKey, JSON.stringify({ ...valid, touch: bad }))
    assert.deepEqual(loadFingerTuning().tuned, ['bend'])
  }
  for (const bad of [
    { thresholds: thresholds.with(3, 0.4), coupling },
    { thresholds: thresholds.with(2, 0.78), coupling },
    { thresholds, coupling: coupling.slice(0, 3) },
    ...[null, [1, 0], [0, 0, 0, -1], [0, 0.5, 0, 1.2], [0, 0, 0.1, 0], [0, '0', 0, 0]].map((row) => ({
      thresholds,
      coupling: coupling.with(2, row),
    })),
  ]) {
    api.setItem(fingerProfileKey, JSON.stringify({ ...valid, bend: bad }))
    assert.deepEqual(loadFingerTuning().tuned, ['touch'])
  }
})

test('Сохранение не затирает настройки другого метода из соседней вкладки', (t) => {
  storage(t)
  const first = new Composer(),
    second = new Composer()
  calibrate(first, 'touch')
  calibrate(second, 'bend')
  assert.deepEqual(new Composer().snapshot.tuned, ['touch', 'bend'])
  first.clearTuning()
  assert.deepEqual(new Composer().snapshot.tuned, ['bend'])
})

test('Недоступное хранилище не мешает игре, при ошибке виден статус', (t) => {
  const api = storage(t)
  const reject = () => {
    throw new Error('Хранилище недоступно')
  }
  api.setItem = reject
  const c = new Composer()
  calibrate(c, 'touch')
  assert.match(c.snapshot.feedback, /до перезагрузки/)
  assert.equal(c.fingers[0].profile.touch[2], 0.34)
  api.removeItem = reject
  c.clearTuning()
  assert.match(c.snapshot.feedback, /до перезагрузки/)
  assert.deepEqual(c.fingers[0].profile, defaultProfile())
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: reject })
  const next = new Composer()
  assert.deepEqual(next.snapshot.tuned, [])
  assert.equal(saveFingerTuning('touch', defaultProfile()), false)
  calibrate(next, 'bend')
  assert.deepEqual(next.snapshot.tuned, ['bend'])
})

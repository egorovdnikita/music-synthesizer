import test from 'node:test'
import assert from 'node:assert/strict'
import {
  brightness,
  defaults,
  frequency,
  gate,
  measure,
  note,
  semitone,
  stale,
  Tracker,
} from '../src/gesture.ts'
import { capture } from '../src/camera.ts'
import { fit } from '../src/draw.ts'

function palm(x = 0.5, y = 0.5, w = 1280, h = 720, gap = 100) {
  const p = Array.from({ length: 21 }, () => ({ x, y }))
  p[5].x -= 50 / w
  p[17].x += 50 / w
  p[8].y -= gap / h
  return p
}
test('Границы и названия нот', () => {
  for (const [y, hz, name] of [
    [1, 220, 'A3'],
    [0.85, 220, 'A3'],
    [0.5, 440, 'A4'],
    [0.15, 880, 'A5'],
    [0, 880, 'A5'],
  ] as const) {
    assert.equal(frequency(y), hz)
    assert.equal(note(hz), name)
  }
})
test('Координата камеры по X отражается один раз', () => {
  assert.equal(brightness(0.9), 0)
  assert.equal(brightness(0.5), 0.5)
  assert.equal(brightness(0.1), 1)
  for (const w of [516, 1156, 1816]) {
    const map = fit(w, 910, 1280, 720)
    assert.deepEqual(map({ x: 0.5, y: 0.5 }), { x: w / 2, y: 455 })
    assert.ok(map({ x: 0.15, y: 0.5 }).x > w / 2)
    assert.ok(map({ x: 1, y: 1 }).x >= 0)
  }
})
test('Нормализация расстояний в пикселях для 4:3 и 16:9', () => {
  for (const [w, h] of [
    [640, 480],
    [1280, 720],
  ]) {
    assert.ok(Math.abs(measure(palm(0.5, 0.5, w, h, 30), w, h)! - 0.3) < 1e-6)
  }
})
test('Гистерезис пальцев и нот', () => {
  let open = false
  for (const [value, result] of [
    [0.28, false],
    [0.29, true],
    [0.25, true],
    [0.2, true],
    [0.19, false],
    [0.26, false],
  ] as const) {
    open = gate(value, open)
    assert.equal(open, result)
  }
  assert.equal(semitone(0.51), 1)
  assert.equal(semitone(0.59, 0), 0)
  assert.equal(semitone(0.61, 0), 1)
  assert.equal(semitone(0.41, 1), 1)
  assert.equal(semitone(0.39, 1), 0)
})
test('Два кадра на захват, перестановка рук и пауза при смене', () => {
  const tracker = new Tracker()
  const left = palm(0.25),
    right = palm(0.75)
  let time = 0
  const update = (hands: ReturnType<typeof palm>[]) =>
    tracker.update(hands, 1280, 720, (time += 33), defaults)
  assert.equal(update([left]), null)
  assert.equal(update([left, right])?.palm.x, 0.25)
  assert.equal(update([right, left])?.palm.x, 0.25)
  assert.equal(update([right]), null)
  assert.equal(update([right])?.palm.x, 0.75)
  assert.equal(update([]), null)
  const narrow = palm()
  narrow[5] = narrow[17]
  assert.equal(update([narrow]), null)
  assert.equal(tracker.narrow, true)
})
test('Громкость, сглаживание и полутон', () => {
  const tracker = new Tracker()
  tracker.update([palm()], 1280, 720, 0, defaults)
  const v = tracker.update([palm(0.5, 0.45)], 1280, 720, 35, { ...defaults, discrete: true })!
  assert.ok(Math.abs(v.palm.y - (0.45 + 0.05 / Math.E)) < 1e-6)
  assert.ok(Math.abs(v.level - 8 / 9) < 1e-6)
  assert.equal(v.hz, 440 * 2 ** (1 / 12))
})
test('Тайм-аут с 100 мс', () => {
  assert.equal(stale(99), false)
  assert.equal(stale(100), true)
})
test('Запоздалый поток закрывается после отмены, микрофон не запрашивается', async () => {
  const ac = new AbortController()
  let resolve!: (stream: MediaStream) => void
  let stops = 0
  const result = capture(ac.signal, {
    getUserMedia: (constraints: MediaStreamConstraints) => {
      assert.equal(constraints.audio, false)
      return new Promise<MediaStream>((r) => (resolve = r))
    },
  } as MediaDevices)
  ac.abort()
  resolve({ getTracks: () => [{ stop: () => stops++ }, { stop: () => stops++ }] } as unknown as MediaStream)
  assert.equal(await result, null)
  assert.equal(stops, 2)
})

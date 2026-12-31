import assert from 'node:assert/strict'
import test from 'node:test'
import { Recognition } from '../src/recognition.ts'

test('Долгая загрузка модели продлевается только при поступлении данных, отмена отключает таймер', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let worker: FakeWorker
  class FakeWorker {
    onmessage?: (event: { data: { progress: number } }) => void
    terminated = false
    constructor() {
      worker = this
    }
    move(progress: number) {
      this.onmessage?.({ data: { progress } })
    }
    terminate() {
      this.terminated = true
    }
  }
  const globals = globalThis as unknown as Record<string, unknown>
  for (const [key, value] of Object.entries({ window: globalThis, Worker: FakeWorker })) {
    const before = Object.getOwnPropertyDescriptor(globals, key)
    Object.defineProperty(globals, key, { value, configurable: true })
    t.after(() => {
      if (before) Object.defineProperty(globals, key, before)
      else Reflect.deleteProperty(globals, key)
    })
  }
  const received: number[] = []
  let errors = 0
  const start = () =>
    new Recognition(
      {} as HTMLVideoElement,
      () => assert.fail('Загрузка ещё не закончилась'),
      () => assert.fail('Прогресс не является кадром'),
      () => {
        errors++
      },
      (value) => received.push(value),
    )
  const slow = start()
  for (const percent of [10, 60, 90]) {
    t.mock.timers.tick(35000)
    worker!.move(percent)
  }
  assert.deepEqual(received, [10, 60, 90])
  assert.equal(errors, 0)
  t.mock.timers.tick(90000)
  assert.equal(errors, 1)
  slow.stop()
  const cancelled = start()
  worker!.move(40)
  cancelled.stop()
  assert.equal(worker!.terminated, true)
  worker!.move(100)
  t.mock.timers.tick(100000)
  assert.equal(errors, 1)
  assert.deepEqual(received, [10, 60, 90, 40])
})

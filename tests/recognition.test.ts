import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { cancelPreparation, prepareVision, Recognition } from '../src/recognition.ts'

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const workers: FakeWorker[] = []
  class FakeWorker {
    onmessage?: (event: { data: { progress: number } }) => void
    terminated = false
    sent: unknown[] = []
    constructor() {
      workers.push(this)
    }
    postMessage(data: unknown) {
      this.sent.push(data)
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
  t.after(cancelPreparation)
  const received: number[] = []
  const errors: number[] = []
  const start = () =>
    new Recognition(
      {} as HTMLVideoElement,
      () => assert.fail('Загрузка ещё не закончилась'),
      () => assert.fail('Прогресс не является кадром'),
      () => errors.push(workers.length),
      (value) => received.push(value),
    )
  return { start, workers, received, errors }
}

test('Долгая загрузка модели продлевается только при поступлении данных, отмена отключает таймер', (t) => {
  const { start, workers, received, errors } = fixture(t)
  const slow = start()
  for (const percent of [10, 60, 90]) {
    t.mock.timers.tick(35000)
    workers[0].move(percent)
  }
  assert.deepEqual(received, [10, 60, 90])
  assert.equal(errors.length, 0)
  t.mock.timers.tick(90000)
  assert.equal(errors.length, 1)
  slow.stop()
  const cancelled = start()
  workers[1].move(40)
  cancelled.stop()
  assert.equal(workers[1].terminated, true)
  workers[1].move(100)
  t.mock.timers.tick(100000)
  assert.equal(errors.length, 1)
  assert.deepEqual(received, [10, 60, 90, 40])
})

test('Фоновая загрузка не включает распознавание, активный сеанс продолжает начатую загрузку', (t) => {
  const { start, workers, received } = fixture(t)
  prepareVision()
  prepareVision()
  assert.equal(workers.length, 1)
  workers[0].move(63)
  assert.deepEqual(workers[0].sent, [])
  const session = start()
  assert.equal(workers.length, 1)
  assert.deepEqual(workers[0].sent, [{ activate: true }])
  assert.deepEqual(received, [63])
  cancelPreparation()
  assert.equal(workers[0].terminated, false)
  session.stop()
  assert.equal(workers[0].terminated, true)
})

test('Закрытие вкладки и простой освобождают фоновый Worker, готовый сеанс не прерывается', (t) => {
  const { start, workers } = fixture(t)
  prepareVision()
  cancelPreparation()
  assert.equal(workers[0].terminated, true)
  prepareVision()
  workers[1].move(100)
  t.mock.timers.tick(15000)
  assert.equal(workers[1].terminated, true)
  prepareVision()
  workers[2].move(100)
  const session = start()
  t.mock.timers.tick(16000)
  assert.equal(workers[2].terminated, false)
  session.stop()
  assert.equal(workers[2].terminated, true)
})

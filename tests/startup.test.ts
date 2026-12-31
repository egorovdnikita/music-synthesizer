import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { readFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { openNet } from '../src/liteNet.ts'
import { palms } from '../src/fastRoi.ts'

const bytes = new Uint8Array(readFileSync(new URL('../public/model/start.bin', import.meta.url)))

test('Обе сети стартового WASM работают без импорта функций и не находят руки на однотонном фоне', async () => {
  const size = new DataView(bytes.buffer).getUint32(0, true)
  assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(bytes.slice(4, 4 + size))), [])
  const { input, net, boxes, scores, points } = await openNet(bytes)
  const buffer = input.buffer
  for (const level of [0, 0.5, 1]) {
    input.fill(level)
    net.detect()
    assert.ok(scores.every(Number.isFinite))
    assert.deepEqual(palms(boxes, scores, 1280, 720), [])
    input.fill(level)
    net.joints()
    assert.ok(points.every(Number.isFinite))
    assert.ok(points[63] < 0)
    assert.equal(net.memory.buffer, buffer)
  }
})

async function setup(t: TestContext, missing = false) {
  const sent: { progress?: number; ready?: boolean; hands?: unknown[]; error?: boolean }[] = []
  const workers: FakeWorker[] = []
  class FakeWorker {
    sent: unknown[] = []
    terminated = false
    onmessage?: (e: { data: unknown }) => void
    readonly url: URL
    constructor(url: URL) {
      this.url = url
      workers.push(this)
    }
    postMessage(data: unknown) {
      this.sent.push(data)
    }
    send(data: unknown) {
      this.onmessage?.({ data })
    }
    terminate() {
      this.terminated = true
    }
  }
  class Canvas {
    getContext() {
      return {
        resetTransform() {},
        clearRect() {},
        translate() {},
        scale() {},
        rotate() {},
        drawImage() {},
        getImageData: () => ({ data: new Uint8Array(192 * 192 * 4) }),
      }
    }
  }
  const scope = {
    postMessage: (d: object) => sent.push(d),
    onmessage: undefined as undefined | ((e: { data: unknown }) => Promise<void>),
  }
  const globals = globalThis as unknown as Record<string, unknown>
  for (const [key, value] of Object.entries({
    self: scope,
    Worker: FakeWorker,
    OffscreenCanvas: Canvas,
    navigator: { hardwareConcurrency: 4 },
    __START_MODEL__: { url: '/start.bin', size: bytes.length },
    fetch: async () => (missing ? new Response(null, { status: 404 }) : new Response(bytes)),
  })) {
    const prev = Object.getOwnPropertyDescriptor(globals, key)
    Object.defineProperty(globals, key, { configurable: true, value })
    t.after(() => {
      if (prev) Object.defineProperty(globals, key, prev)
      else Reflect.deleteProperty(globals, key)
    })
  }
  await import('../src/startup.worker.ts?case=' + encodeURIComponent(t.name))
  await pause(5)
  assert.equal(workers.length, 0)
  assert.ok(!sent.some((m) => m.ready))
  const send = (data: object) => scope.onmessage!({ data })
  await send({ activate: true })
  for (let i = 0; i < 100 && !workers.some((w) => w.url.pathname.endsWith('/vision.worker.ts')); i++)
    await pause(5)
  const full = workers.find((w) => w.url.pathname.endsWith('/vision.worker.ts'))!
  assert.deepEqual(full.sent, [{ activate: true }])
  const frame = { displayWidth: 1280, displayHeight: 720, clone: () => ({ copy: true }), close: () => {} }
  return { full, sent, send, frame, workers }
}

test('Первый проход Full не удваивает кадры Lite и не перезапускает цикл камеры', async (t) => {
  const { send, full, sent, frame, workers } = await setup(t)
  assert.equal(sent.at(-1)?.ready, true)
  full.send({ progress: 33 })
  full.send({ ready: true })
  await send({ frame, time: 10 })
  assert.deepEqual(full.sent[1], { frame: { copy: true }, time: 10 })
  await send({ frame, time: 44 })
  assert.equal(full.sent.length, 2)
  full.send({ hands: [] })
  assert.equal(sent.filter((m) => m.hands).length, 2)
  await send({ frame, time: 78 })
  assert.equal(workers.find((w) => w.url.pathname.endsWith('/second.worker.ts'))?.terminated, true)
  full.send({ hands: [] })
  assert.equal(sent.filter((m) => m.hands).length, 3)
  assert.equal(sent.filter((m) => m.ready).length, 1)
  assert.ok(!sent.some((m) => m.progress === 33))
})

test('Если полная модель недоступна, Lite продолжает выдавать кадры', async (t) => {
  const { send, full, sent, frame } = await setup(t)
  full.send({ error: true })
  await send({ frame, time: 20 })
  assert.ok(full.terminated)
  assert.deepEqual(sent.at(-1)?.hands, [])
  assert.ok(!sent.some((m) => m.error))
})

test('Без стартового файла запускается полная модель с собственным прогрессом', async (t) => {
  const { send, full, sent, frame } = await setup(t, true)
  full.send({ progress: 45 })
  full.send({ ready: true })
  await send({ frame, time: 10 })
  assert.equal(full.sent.length, 2)
  full.send({ hands: [] })
  assert.deepEqual(sent, [{ progress: 45 }, { ready: true }, { hands: [] }])
})

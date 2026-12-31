import { startVision } from './fastVision.ts'

declare const __START_MODEL__: { url: string; size: number }
type Frame = { frame: VideoFrame; time: number }
let activate: () => void
const active = new Promise<void>((resolve) => {
  activate = resolve
})
self.onmessage = ({ data }) => {
  if (data.activate) activate()
}

async function download() {
  const { url, size } = __START_MODEL__
  const res = await fetch(url, { cache: 'force-cache' })
  if (!res.ok || !res.body) throw new Error('Не удалось загрузить стартовую модель')
  const bytes = new Uint8Array(size)
  const reader = res.body.getReader()
  let received = 0,
    last = 0
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    bytes.set(chunk.value, received)
    received += chunk.value.length
    const progress = Math.floor((received * 100) / size)
    if (progress !== last) self.postMessage({ progress })
    last = progress
  }
  if (received !== size) throw new Error('Стартовая модель загружена не полностью')
  return bytes
}

async function init() {
  const bytes = await download().catch(() => null)
  await active
  let fast = bytes && (await startVision(bytes).catch(() => null))
  let full: Worker | undefined
  let stage: 'loading' | 'warmup' | 'checking' | 'full' = 'loading'
  const failed = () => {
    full?.terminate()
    full = undefined
    if (!fast) self.postMessage({ error: true })
  }
  try {
    full = new Worker(new URL('./vision.worker.ts', import.meta.url))
    full.onerror = (event) => {
      event.preventDefault()
      failed()
    }
    full.onmessage = ({ data }) => {
      if (data.error) return failed()
      if (!fast) {
        if (data.ready) stage = 'full'
        self.postMessage(data)
        return
      }
      if (data.ready) stage = 'warmup'
      // Первый проход Full включает компиляцию шейдеров. Пока он идёт,
      // продолжает звучать Lite. Ответ на копию кадра в инструмент не передаём.
      if (data.hands && stage === 'checking') {
        stage = 'full'
      }
    }
    full.postMessage({ activate: true })
  } catch {
    failed()
  }
  self.onmessage = async ({ data }: { data: Frame }) => {
    const { frame, time } = data
    if (stage === 'full' && full) {
      fast?.stop()
      fast = null
      full.postMessage(data, [frame])
      return
    }
    try {
      if (stage === 'warmup' && full) {
        const copy = frame.clone()
        full.postMessage({ frame: copy, time }, [copy])
        stage = 'checking'
      }
      if (!fast) throw new Error('Нет распознавателя')
      self.postMessage({ hands: await fast.process(frame, time), lite: true })
    } catch {
      self.postMessage({ error: true })
    } finally {
      frame.close()
    }
  }
  if (fast) self.postMessage({ ready: true })
}
init().catch(() => self.postMessage({ error: true }))

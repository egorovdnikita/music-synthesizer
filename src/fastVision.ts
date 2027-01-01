import type { Candidate } from './duo.ts'
import { follow, type Crop } from './fastRoi.ts'
import { makeDetector } from './liteNet.ts'

// Если одна кисть уже в кадре, ищем вторую параллельно с первой.
// Если видны обе, обрабатываем по одной на каждом ядре.
function assistant(bytes: Uint8Array) {
  if (navigator.hardwareConcurrency < 4) return
  const worker = new Worker(new URL('./second.worker.ts', import.meta.url), { type: 'module' })
  let ready = false
  let receive: ((result: Crop[] | Candidate | null | undefined) => void) | undefined
  const stop = () => {
    ready = false
    worker.terminate()
    receive?.(undefined)
    receive = undefined
  }
  worker.onerror = (e) => {
    e.preventDefault()
    stop()
  }
  worker.onmessage = ({ data }) => {
    if (data.error) return stop()
    if (data.ready) ready = true
    else {
      receive?.(data.result)
      receive = undefined
    }
  }
  worker.postMessage({ bytes })
  return {
    stop,
    run(frame: VideoFrame, crop?: Crop) {
      if (!ready) return
      const copy = frame.clone()
      return new Promise<Crop[] | Candidate | null | undefined>((resolve) => {
        receive = resolve
        worker.postMessage({ frame: copy, crop }, [copy])
      })
    },
  }
}

export async function startVision(bytes: Uint8Array<ArrayBuffer>) {
  const model = await makeDetector(bytes)
  let second: ReturnType<typeof assistant>
  try {
    second = assistant(bytes)
  } catch {
    // На устройствах без вложенных Worker остаётся последовательный расчёт.
  }
  let tracked: Crop[] = []
  let lastSearch = -Infinity
  let lastWidth = 0,
    lastHeight = 0
  return {
    stop: () => second?.stop(),
    async process(frame: VideoFrame, time: number) {
      const { displayWidth: w, displayHeight: h } = frame
      if (w !== lastWidth || h !== lastHeight) tracked = []
      lastWidth = w
      lastHeight = h
      const search = !tracked.length || (tracked.length === 1 && time - lastSearch >= 100)
      if (search) lastSearch = time
      const remote =
        tracked.length === 2 || (search && tracked.length) ? second?.run(frame, tracked[1]) : undefined
      const first = tracked[0] && model.joints(frame, tracked[0])
      const result = await remote
      if (search) {
        const found = Array.isArray(result) ? result : model.detect(frame)
        for (const crop of found) {
          if (
            tracked.some((p) => Math.hypot(p.x - crop.x, p.y - crop.y) < 0.32 * Math.max(p.size, crop.size))
          )
            continue
          tracked.push(crop)
          if (tracked.length === 2) break
        }
      }
      const hands: Candidate[] = []
      const other = search || Array.isArray(result) ? undefined : result
      for (let i = 0; i < tracked.length; i++) {
        const crop = tracked[i]
        const known = i === 0 ? first : other
        const candidate = known === undefined ? model.joints(frame, crop) : known
        if (!candidate) continue
        const wrist = candidate.points[0]
        if (
          hands.some(
            ({ points: [p] }) => Math.hypot((p.x - wrist.x) * w, (p.y - wrist.y) * h) < crop.size * 0.09,
          )
        )
          continue
        hands.push(candidate)
      }
      tracked = hands.map((candidate) => follow(candidate, w, h))
      return hands
    },
  }
}

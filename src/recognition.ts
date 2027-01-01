import type { Candidate } from './duo.ts'

const createWorker = () => new Worker(new URL('./startup.worker.ts', import.meta.url), { type: 'module' })
let pending: { worker: Worker; progress: number; timer: number } | undefined

export function cancelPreparation() {
  if (!pending) return
  clearTimeout(pending.timer)
  pending.worker.terminate()
  pending = undefined
}

export function prepareVision() {
  if (pending) return
  try {
    const worker = createWorker()
    pending = { worker, progress: 0, timer: window.setTimeout(cancelPreparation, 90000) }
    worker.onerror = cancelPreparation
    worker.onmessage = ({ data }) => {
      if (pending?.worker !== worker) return
      if (data.error) return cancelPreparation()
      pending.progress = data.progress
      clearTimeout(pending.timer)
      // Если камера не понадобилась, оставляем только HTTP-кеш браузера.
      pending.timer = window.setTimeout(cancelPreparation, data.progress === 100 ? 15000 : 90000)
    }
  } catch {
    // При нажатии «Включить камеру» остаётся обычный запуск с обработкой ошибки.
    cancelPreparation()
  }
}

// В Chrome процессор отдаёт последний кадр дорожки. Промежуточные кадры отбрасываются.
declare const MediaStreamTrackProcessor: new (options: {
  track: MediaStreamTrack
  maxBufferSize: number
}) => {
  readable: ReadableStream<VideoFrame>
}
export class Recognition {
  private worker: Worker
  private reader?: ReadableStreamDefaultReader<VideoFrame>
  private stopped = false
  private started = 0
  private width = 0
  private height = 0
  private timer: number
  constructor(
    video: HTMLVideoElement,
    ready: () => void,
    update: (hands: Candidate[], w: number, h: number, time: number) => void,
    fail: () => void,
    progress: (value: number) => void,
  ) {
    const prepared = pending
    pending = undefined
    if (prepared) clearTimeout(prepared.timer)
    this.worker = prepared?.worker ?? createWorker()
    // Первый запуск по сети может занять дольше 20 секунд. Обрываем
    // зависшую загрузку только после паузы без данных.
    const watch = () => window.setTimeout(fail, 90000)
    this.timer = watch()
    this.worker.onerror = fail
    this.worker.onmessage = ({ data }) => {
      if (this.stopped) return
      if (data.error) return fail()
      if (typeof data.progress === 'number') {
        clearTimeout(this.timer)
        this.timer = watch()
        progress(data.progress)
        return
      }
      if (data.ready) {
        clearTimeout(this.timer)
        ready()
      } else update(data.hands, this.width, this.height, this.started)
      void this.next(video).catch(() => {
        if (!this.stopped) fail()
      })
    }
    if (prepared?.progress) progress(prepared.progress)
    this.worker.postMessage({ activate: true })
  }
  private async next(video: HTMLVideoElement) {
    if (!this.reader) {
      const track = (video.srcObject as MediaStream).getVideoTracks()[0]
      this.reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader()
    }
    const { value: frame } = await this.reader.read()
    if (!frame) throw new Error('Видеопоток завершён')
    if (this.stopped) return frame.close()
    this.started = performance.now()
    this.width = frame.displayWidth
    this.height = frame.displayHeight
    this.worker.postMessage({ frame, time: this.started }, [frame])
  }
  stop() {
    this.stopped = true
    clearTimeout(this.timer)
    void this.reader?.cancel().catch(() => {})
    this.worker.terminate()
  }
}

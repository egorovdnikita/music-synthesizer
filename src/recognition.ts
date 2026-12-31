import type { Candidate } from './duo.ts'

// В Chrome процессор отдаёт последний кадр дорожки. Промежуточные кадры отбрасываются.
declare const MediaStreamTrackProcessor: new (options: {
  track: MediaStreamTrack
  maxBufferSize: number
}) => {
  readable: ReadableStream<VideoFrame>
}
export class Recognition {
  private worker = new Worker(new URL('./vision.worker.ts', import.meta.url))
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

export function release(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop())
}
export async function capture(signal: AbortSignal, devices = navigator.mediaDevices) {
  if (!devices?.getUserMedia) throw new DOMException('Нет камеры', 'NotFoundError')
  const stream = await devices.getUserMedia({
    audio: false,
    video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
  })
  if (signal.aborted) {
    release(stream)
    return null
  }
  return stream
}
export const errors = {
  denied: 'Разреши камеру в настройках сайта и попробуй снова',
  missing: 'Камера не найдена. Проверь подключение',
  busy: 'Закрой другие приложения с камерой',
  model: 'Не удалось запустить распознавание',
  audio: 'Не удалось включить звук',
  insecure: 'Открой приложение через HTTPS или localhost',
}
export type Failure = keyof typeof errors
export function cameraError(e: unknown): Failure {
  const name = (e as Error)?.name
  if (['NotAllowedError', 'SecurityError'].includes(name)) return 'denied'
  if (['NotReadableError', 'AbortError'].includes(name)) return 'busy'
  return 'missing'
}

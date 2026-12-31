async function init() {
  // Классический Worker нужен загрузчику WASM с importScripts, в dev используем динамический импорт.
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks('/wasm')
  const load = async (delegate: 'GPU' | 'CPU') => {
    // Скачиваем модель параллельно с инициализацией WASM. Версия совпадает
    // с проверяемым в scripts/assets.mjs файлом и меняется вместе с ним.
    const response = await fetch('/model/hand_landmarker.task?v=fbc2a300', { cache: 'force-cache' })
    if (!response.ok || !response.body) throw new Error('Не удалось загрузить модель')
    const length = response.headers.has('content-encoding')
      ? 0
      : Number(response.headers.get('content-length'))
    let bytes = 0,
      last = -1
    const modelAssetBuffer = response.body
      .pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>(
          {
            transform(chunk, controller) {
              bytes += chunk.byteLength
              const progress = length > 0 ? Math.min(99, Math.floor((bytes * 100) / length)) : 0
              const mark = length > 0 ? progress : Math.floor(bytes / 65536)
              if (mark !== last) self.postMessage({ progress })
              last = mark
              controller.enqueue(chunk)
            },
            flush() {
              self.postMessage({ progress: 100 })
            },
          },
          undefined,
          new ByteLengthQueuingStrategy({ highWaterMark: 8 * 1024 * 1024 }),
        ),
      )
      .getReader()
    return HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
    })
  }
  const model = await load('GPU').catch(() => load('CPU'))
  self.onmessage = ({ data }: { data: { frame: VideoFrame; time: number } }) => {
    try {
      const { landmarks, handedness } = model.detectForVideo(data.frame, data.time)
      const hands = landmarks.map((points, i) => {
        const tag = handedness[i]?.[0]
        return { points, side: tag && tag.score >= 0.8 ? tag.categoryName : undefined }
      })
      self.postMessage({ hands })
    } catch (error) {
      console.error(error)
      self.postMessage({ error: true })
    } finally {
      data.frame.close()
    }
  }
  self.postMessage({ ready: true })
}
init().catch((error) => {
  console.error(error)
  self.postMessage({ error: true })
})

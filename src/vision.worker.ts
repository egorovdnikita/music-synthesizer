declare const __VISION_SIZES__: { model: number; simd: number; portable: number }

// До включения камеры Worker получает только статические файлы. Распознавание
// и выделение видеопамяти начинаются после команды из действующего сеанса.
const activated = new Promise<void>((resolve) => {
  self.onmessage = ({ data }) => {
    if (data.activate) resolve()
  }
})

async function init() {
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks('/wasm')
  const sizes = __VISION_SIZES__
  const wasmSize = files.wasmBinaryPath.includes('nosimd') ? sizes.portable : sizes.simd
  let received = 0,
    last = -1

  // Размер в Content-Length относится к сжатому файлу. Chrome отдаёт
  // распакованные байты, поэтому сверяем их с размерами из сборки.
  const download = async (url: string, size: number) => {
    const response = await fetch(url, { cache: 'force-cache' })
    if (!response.ok || !response.body) throw new Error('Не удалось загрузить ' + url)
    const bytes = new Uint8Array(size)
    const reader = response.body.getReader()
    let offset = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes.set(value, offset)
      offset += value.length
      received += value.length
      const progress = Math.floor((received * 100) / (sizes.model + wasmSize))
      if (progress !== last) self.postMessage({ progress })
      last = progress
    }
    if (offset !== size) throw new Error('Файл загружен не полностью: ' + url)
    return bytes
  }

  // importScripts выполняется синхронно. Маленький загрузчик кладём
  // в HTTP-кеш заранее, пока более крупные файлы ещё в пути.
  files.wasmLoaderPath += '?v=0.10.32'
  const loader = fetch(files.wasmLoaderPath, { cache: 'force-cache' }).then((response) => {
    if (!response.ok) throw new Error('Не удалось загрузить MediaPipe')
    return response.arrayBuffer()
  })
  const [wasm, modelAssetBuffer] = await Promise.all([
    download(files.wasmBinaryPath + '?v=0.10.32', wasmSize),
    download('/model/hand_landmarker.task?v=fbc2a300', sizes.model),
    loader,
    activated,
  ])
  // Загрузчик MediaPipe получает уже скачанный WASM без повторного запроса.
  const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }))
  const load = (delegate: 'GPU' | 'CPU') =>
    HandLandmarker.createFromOptions(
      { ...files, wasmBinaryPath: wasmUrl },
      {
        baseOptions: { modelAssetBuffer, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
      },
    )
  const model = await load('GPU')
    .catch(() => load('CPU'))
    .finally(() => URL.revokeObjectURL(wasmUrl))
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

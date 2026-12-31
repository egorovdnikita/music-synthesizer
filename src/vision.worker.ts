async function init() {
  // Классический Worker нужен загрузчику WASM с importScripts, в dev используем динамический импорт.
  const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
  const files = await FilesetResolver.forVisionTasks('/wasm')
  const load = (delegate: 'GPU' | 'CPU') =>
    HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/model/hand_landmarker.task', delegate },
      runningMode: 'VIDEO',
      numHands: 2,
    })
  const model = await load('GPU').catch(() => load('CPU'))
  self.onmessage = ({ data }: { data: { frame: VideoFrame; time: number } }) => {
    try {
      const { landmarks } = model.detectForVideo(data.frame, data.time)
      self.postMessage({ hands: landmarks })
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

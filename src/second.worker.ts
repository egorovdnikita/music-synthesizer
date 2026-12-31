import { makeDetector } from './liteNet.ts'
import type { Crop } from './fastRoi.ts'

// Этот Worker получает те же веса из памяти, без второго сетевого запроса.
self.onmessage = async ({ data }) => {
  try {
    const model = await makeDetector(data.bytes)
    self.onmessage = ({ data }: { data: { frame: VideoFrame; crop?: Crop } }) => {
      const { frame, crop } = data
      try {
        self.postMessage({ result: crop ? model.joints(frame, crop) : model.detect(frame) })
      } finally {
        frame.close()
      }
    }
    self.postMessage({ ready: true })
  } catch {
    self.postMessage({ error: true })
  }
}

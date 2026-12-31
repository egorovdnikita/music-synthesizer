import { palms, hand, type Crop } from './fastRoi.ts'

const sigmoid = (logit: number) => 1 / (1 + Math.exp(-logit))

type Net = {
  memory: WebAssembly.Memory
  input: WebAssembly.Global
  output: WebAssembly.Global
  init(): void
  detect(): void
  joints(): void
}

// Адреса входа и выхода фиксируются при упаковке. Ни JS, ни WASM не
// выделяют память под новые тензоры при обработке очередного кадра.
export async function openNet(bytes: Uint8Array<ArrayBuffer>) {
  const end = 4 + new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true)
  const { instance } = await WebAssembly.instantiate(bytes.subarray(4, end))
  const net = instance.exports as unknown as Net
  const buffer = net.memory.buffer
  new Uint8Array(buffer, net.input.value).set(bytes.subarray(end))
  net.init()
  return {
    net,
    input: new Float32Array(buffer, net.input.value, 224 * 224 * 3),
    boxes: new Float32Array(buffer, net.output.value, 2016 * 18),
    scores: new Float32Array(buffer, net.output.value + 2016 * 18 * 4, 2016),
    points: new Float32Array(buffer, net.output.value, 65),
  }
}

export async function makeDetector(bytes: Uint8Array<ArrayBuffer>) {
  const { net, input, boxes, scores, points } = await openNet(bytes)
  const ctx = new OffscreenCanvas(224, 224).getContext('2d', { alpha: false, willReadFrequently: true })
  if (!ctx) throw new Error('Canvas недоступен')
  const sample = (frame: VideoFrame, size: number, crop: Crop) => {
    ctx.resetTransform()
    ctx.clearRect(0, 0, size, size)
    ctx.translate(size / 2, size / 2)
    ctx.scale(size / crop.size, size / crop.size)
    ctx.rotate(-crop.angle)
    ctx.translate(-crop.x, -crop.y)
    ctx.drawImage(frame, 0, 0)
    const { data } = ctx.getImageData(0, 0, size, size)
    for (let i = 0, j = 0; i < data.length; i += 4) {
      input[j++] = data[i] / 255
      input[j++] = data[i + 1] / 255
      input[j++] = data[i + 2] / 255
    }
  }

  return {
    detect(frame: VideoFrame) {
      const w = frame.displayWidth,
        h = frame.displayHeight
      sample(frame, 192, { x: w / 2, y: h / 2, size: Math.max(w, h), angle: 0 })
      net.detect()
      return palms(boxes, scores, w, h)
    },
    joints(frame: VideoFrame, crop: Crop) {
      sample(frame, 224, crop)
      net.joints()
      if (!(sigmoid(points[63]) >= 0.55)) return null
      return hand(points, sigmoid(points[64]), crop, frame.displayWidth, frame.displayHeight)
    },
  }
}

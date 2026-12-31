import type { Candidate } from './duo.ts'

// Центр и сторона заданы в пикселях исходного кадра. Положительный угол
// поворачивает локальные оси квадрата по часовой стрелке, Y направлен вниз.
export type Crop = { x: number; y: number; size: number; angle: number }

const detectorSize = 192
const landmarkSize = 224
const fineCount = 24 * 24 * 2
const anchorCount = fineCount + 12 * 12 * 6

type Palm = {
  x: number
  y: number
  w: number
  h: number
  dx: number
  dy: number
  weight: number
}

function rotation(dx: number, dy: number) {
  if (!dx && !dy) return 0
  const angle = Math.atan2(dx, -dy)
  return angle === Math.PI ? -Math.PI : angle
}

function overlaps(a: Palm, b: Palm) {
  const w = Math.min(a.w, b.w, (a.w + b.w) / 2 - Math.abs(a.x - b.x))
  const h = Math.min(a.h, b.h, (a.h + b.h) / 2 - Math.abs(a.y - b.y))
  if (w <= 0 || h <= 0) return false
  const intersection = w * h
  return intersection > 0.3 * (a.w * a.h + b.w * b.h - intersection)
}

export function palms(boxes: Float32Array, scores: Float32Array, width: number, height: number): Crop[] {
  const candidates: Palm[] = []
  const count = Math.min(anchorCount, scores.length, Math.floor(boxes.length / 18))
  for (let i = 0; i < count; i++) {
    // Для порога 0,5 можно отсечь отрицательные логиты до вычисления сигмоиды.
    const score = scores[i]
    if (!(score >= 0)) continue
    const offset = i * 18
    const w = boxes[offset + 2],
      h = boxes[offset + 3]
    if (!(w > 0 && h > 0)) continue
    // У Lite две сетки с фиксированными якорями, по 2 и 6 на ячейку.
    const fine = i < fineCount
    const stride = fine ? 8 : 16,
      cols = detectorSize / stride
    const cell = fine ? i >> 1 : Math.floor((i - fineCount) / 6)
    const x = ((cell % cols) + 0.5) * stride + boxes[offset]
    const y = (Math.floor(cell / cols) + 0.5) * stride + boxes[offset + 1]
    // Для ориентации нужен только вектор от запястья до основания среднего пальца.
    const dx = boxes[offset + 8] - boxes[offset + 4]
    const dy = boxes[offset + 9] - boxes[offset + 5]
    if (!Number.isFinite(x + y + w + h + dx + dy)) continue
    candidates.push({ x, y, w, h, dx, dy, weight: 1 / (1 + Math.exp(-score)) })
  }
  candidates.sort((a, b) => b.weight - a.weight)
  const side = Math.max(width, height)
  const crops: Crop[] = []
  while (candidates.length && crops.length < 2) {
    const best = candidates[0]
    let x = 0,
      y = 0,
      w = 0,
      h = 0,
      dx = 0,
      dy = 0,
      total = 0,
      remaining = 0
    // Weighted NMS сравнивает все рамки с исходным лидером. Сначала усредняем
    // положения точек, затем вычисляем угол, в том числе на переходе через ±π.
    for (const p of candidates) {
      if (!overlaps(best, p)) {
        candidates[remaining++] = p
        continue
      }
      total += p.weight
      x += p.x * p.weight
      y += p.y * p.weight
      w += p.w * p.weight
      h += p.h * p.weight
      dx += p.dx * p.weight
      dy += p.dy * p.weight
    }
    candidates.length = remaining
    const angle = rotation(dx, dy)
    const scale = side / (detectorSize * total)
    // До расширения квадрата смещаем центр вдоль локальной оси и убираем
    // поля, добавленные при вписывании кадра в квадрат 192 × 192.
    crops.push({
      x: (x + 0.5 * h * Math.sin(angle)) * scale + (width - side) / 2,
      y: (y - 0.5 * h * Math.cos(angle)) * scale + (height - side) / 2,
      size: 2.6 * Math.max(w, h) * scale,
      angle,
    })
  }
  return crops
}

export function hand(
  points: Float32Array,
  side: number,
  crop: Crop,
  width: number,
  height: number,
): Candidate {
  const scale = crop.size / landmarkSize
  const cos = Math.cos(crop.angle) * scale,
    sin = Math.sin(crop.angle) * scale
  const landmarks = []
  for (let i = 0; i < 63; i += 3) {
    const x = points[i] - landmarkSize / 2,
      y = points[i + 1] - landmarkSize / 2
    landmarks.push({
      x: (crop.x + cos * x - sin * y) / width,
      y: (crop.y + sin * x + cos * y) / height,
      z: (points[i + 2] * scale) / (width * 0.4),
    })
  }
  // Сохраняем соглашение Tasks Hand Landmarker и порог уверенности DuoTracker.
  return { points: landmarks, side: side >= 0.8 ? 'Right' : side <= Math.fround(0.2) ? 'Left' : undefined }
}

// Набор опорных точек HandLandmarksToRectCalculator исключает кончики
// пальцев, чтобы движение при касании не меняло резко масштаб следующего кадра.
const support = [0, 1, 2, 3, 5, 6, 9, 10, 13, 14, 17, 18]

export function follow(candidate: Candidate, width: number, height: number): Crop {
  const p = candidate.points,
    wrist = p[0]
  const angle = rotation(
    ((p[5].x + 2 * p[9].x + p[13].x) / 4 - wrist.x) * width,
    ((p[5].y + 2 * p[9].y + p[13].y) / 4 - wrist.y) * height,
  )
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  // Запястье уже входит в рамку. Используем его как начало локальных осей.
  let left = 0,
    right = 0,
    top = 0,
    bottom = 0
  for (const i of support) {
    const x = (p[i].x - wrist.x) * width,
      y = (p[i].y - wrist.y) * height
    const u = x * cos + y * sin,
      v = y * cos - x * sin
    left = Math.min(left, u)
    right = Math.max(right, u)
    top = Math.min(top, v)
    bottom = Math.max(bottom, v)
  }
  const cx = (left + right) / 2,
    cy = (top + bottom) / 2 - 0.1 * (bottom - top)
  return {
    x: wrist.x * width + cx * cos - cy * sin,
    y: wrist.y * height + cx * sin + cy * cos,
    size: 2 * Math.max(right - left, bottom - top),
    angle,
  }
}

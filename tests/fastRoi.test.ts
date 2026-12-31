import test from 'node:test'
import assert from 'node:assert/strict'
import { follow, hand, palms, type Crop } from '../src/fastRoi.ts'

function near(actual: number, expected: number) {
  assert.ok(Math.abs(actual - expected) < 1e-5, `${actual} ≠ ${expected}`)
}
function check(crop: Crop, x: number, y: number, size: number, angle: number) {
  near(crop.x, x)
  near(crop.y, y)
  near(crop.size, size)
  near(crop.angle, angle)
}
function tensors() {
  const boxes = new Float32Array(2016 * 18)
  const scores = new Float32Array(2016).fill(-100)
  const add = (
    index: number,
    score: number,
    x: number,
    y: number,
    w: number,
    h: number,
    dx = 0,
    dy = -10,
  ) => {
    scores[index] = score
    boxes.set([x, y, w, h, 3, 6, 0, 0, 3 + dx, 6 + dy], index * 18)
  }
  return { add, detect: (width = 192, height = 192) => palms(boxes, scores, width, height) }
}

test('Обе сетки Palm Lite декодируются по порядку. Отбираются две наиболее уверенные ладони', () => {
  const { add, detect } = tensors()
  add(0, -0.01, 0, 0, 4, 4)
  add(1151, 3, 0, 0, 8, 6)
  add(1152, 4, 0, 0, 6, 8)
  add(1800, 2, 0, 0, 20, 20)
  const result = detect()
  assert.equal(result.length, 2)
  check(result[0], 8, 4, 20.8, 0)
  check(result[1], 188, 185, 20.8, 0)
})

test('Убираются симметричные поля для горизонтального и вертикального кадра. Сдвиг предшествует расширению', () => {
  const { add, detect } = tensors()
  add(2015, 1, -88, -88, 45, 15)
  check(detect(1280, 720)[0], 640, 310, 780, 0)
  check(detect(720, 1280)[0], 360, 590, 780, 0)
  add(2015, 1, -88, -88, 45, 15, 10, 0)
  check(detect(1280, 720)[0], 690, 360, 780, Math.PI / 2)
})

test('При объединении пересекающихся рамок веса берутся после сигмоиды, направление усредняется по точкам', () => {
  const { add, detect } = tensors()
  add(0, Math.log(3), 64, 64, 40, 20, 3, 8)
  add(1, 0, 69, 64, 45, 25, -4.5, 8)
  const result = detect()
  assert.equal(result.length, 1)
  near(result[0].x, 70)
  near(result[0].y, 79)
  near(result[0].size, 109.2)
  near(Math.abs(result[0].angle), Math.PI)
})

test('Ровно 0,3 IoU допускает вторую ладонь, большее пересечение объединяет рамки', () => {
  const { add, detect } = tensors()
  add(0, 2, 64, 64, 13, 10)
  add(1, 2, 71, 64, 13, 10)
  assert.equal(detect().length, 2)
  add(1, 2, 70, 64, 13, 10)
  assert.equal(detect().length, 1)
})

test('Отрицательные логиты, вырожденные рамки и некорректные числа не создают кисть', () => {
  const { add, detect } = tensors()
  add(0, -0.001, 20, 20, 8, 10)
  add(1, 2, 20, 20, 0, 10)
  add(2, 2, 20, NaN, 5, 10)
  add(3, NaN, 20, 20, 5, 10)
  assert.deepEqual(detect(), [])
})

test('Все 21 точка переносятся из 224 × 224 по часовой без зеркала. Глубина нормируется по ширине', () => {
  const raw = new Float32Array(63)
  for (let i = 0; i < 21; i++) raw.set([112 + i, 112 - 2 * i, -i], i * 3)
  const crop = { x: 640, y: 360, size: 448, angle: Math.PI / 2 }
  const candidate = hand(raw, 0.87, crop, 1280, 720)
  assert.equal(candidate.points.length, 21)
  assert.equal(candidate.side, 'Right')
  for (const [i, p] of candidate.points.entries()) {
    near(p.x, (640 + 4 * i) / 1280)
    near(p.y, (360 + 2 * i) / 720)
    near(p.z!, (-5 * i) / 1280)
  }
  assert.equal(hand(raw, Math.fround(0.2), crop, 1280, 720).side, 'Left')
  assert.equal(hand(raw, 0.65, crop, 1280, 720).side, undefined)
})

test('Следующий квадрат сопровождает повёрнутую кисть при любом соотношении сторон и не скачет от движения кончиков', () => {
  for (const [width, height, angle] of [
    [640, 480, 0],
    [1280, 720, Math.PI / 2],
    [720, 1280, -1.2],
    [1920, 1080, 2.8],
  ]) {
    const cos = Math.cos(angle),
      sin = Math.sin(angle)
    const point = (x: number, y: number) => ({
      x: 0.5 + (x * cos - y * sin) / width,
      y: 0.5 + (x * sin + y * cos) / height,
    })
    const points = Array.from({ length: 21 }, () => point(0, 0))
    points[5] = point(-20, -40)
    points[9] = point(5, -40)
    points[13] = point(10, -40)
    points[2] = point(-40, -30)
    points[10] = point(0, -100)
    points[18] = point(60, -30)
    const crop = follow({ points }, width, height)
    check(crop, width / 2 + 10 * cos + 60 * sin, height / 2 + 10 * sin - 60 * cos, 200, angle)
    for (const i of [4, 8, 12, 16, 20]) points[i] = point(90, -175)
    assert.deepEqual(follow({ points }, width, height), crop)
  }
})

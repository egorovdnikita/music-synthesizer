import type { Point } from './gesture.ts'
import { tips } from './fingers.ts'

type Paint = { accent: string; ink: string; page: string; font: string }
type Joint = Point & { r: number }
const tau = 2 * Math.PI
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const bones = [
  [0, 1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
]
const radii = [
  0.36, 0.25, 0.175, 0.133, 0.117, 0.17, 0.123, 0.105, 0.096, 0.17, 0.122, 0.11, 0.098, 0.16, 0.112, 0.101,
  0.093, 0.14, 0.099, 0.089, 0.08,
]

// Все части контура обходятся по часовой стрелке. При перекрытии
// фаланг правило nonzero сохраняет цельный силуэт.
function polygon(path: Path2D, points: Point[]) {
  const area = points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length]
    return sum + p.x * q.y - p.y * q.x
  }, 0)
  if (area < 0) points.reverse()
  path.moveTo(points[0].x, points[0].y)
  for (const p of points.slice(1)) path.lineTo(p.x, p.y)
  path.closePath()
}
function bridge(path: Path2D, a: Joint, b: Joint) {
  const d = length(a, b)
  if (d < 0.5 || d <= Math.abs(a.r - b.r)) return
  // Внешние касательные к окружностям дают плавный переход между суставами разной ширины.
  const x = (b.x - a.x) / d,
    y = (b.y - a.y) / d
  const along = (a.r - b.r) / d
  const across = Math.sqrt(1 - along * along)
  const edge = (p: Joint, s: number) => ({
    x: p.x + (x * along + y * across * s) * p.r,
    y: p.y + (y * along - x * across * s) * p.r,
  })
  polygon(path, [edge(a, 1), edge(b, 1), edge(b, -1), edge(a, -1)])
}
function silhouette(points: Point[], width: number) {
  const path = new Path2D()
  const joints = points.map((p, i) => ({ ...p, r: Math.max(2.2, width * radii[i]) }))
  for (const { x, y, r } of joints) {
    path.moveTo(x + r, y)
    path.arc(x, y, r, 0, tau)
    path.closePath()
  }
  // Две мягкие опоры по краям ладони сохраняют объём при сгибе.
  const base = (i: number, u: number, r: number) => ({
    x: points[0].x * (1 - u) + points[i].x * u,
    y: points[0].y * (1 - u) + points[i].y * u,
    r: r * width,
  })
  joints.push(base(17, 0.48, 0.36), base(5, 0.42, 0.37))
  for (const { x, y, r } of joints.slice(21)) {
    path.moveTo(x + r, y)
    path.arc(x, y, r, 0, tau)
    path.closePath()
  }
  const palm = [0, 22, 1, 5, 9, 13, 17, 21, 0]
  polygon(
    path,
    palm.map((i) => joints[i]),
  )
  for (const chain of [...bones, palm]) {
    for (let j = 1; j < chain.length; j++) bridge(path, joints[chain[j - 1]], joints[chain[j]])
  }
  return path
}

export function handPainter(c: CanvasRenderingContext2D) {
  const layer = document.createElement('canvas')
  const pen = layer.getContext('2d')!
  return function paint(
    points: Point[],
    colors: Paint,
    w: number,
    h: number,
    numbered: boolean,
    held: number[],
    thumb: boolean,
  ) {
    const width = Math.max(16, Math.min(length(points[5], points[17]), length(points[0], points[9]) * 1.25))
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y),
      pad = width * 0.36 + 6
    const x = Math.floor(Math.min(...xs) - pad),
      y = Math.floor(Math.min(...ys) - pad)
    const sw = Math.ceil(Math.max(...xs) - x + pad),
      sh = Math.ceil(Math.max(...ys) - y + pad)
    const dpr = c.getTransform().a
    if (layer.width < sw * dpr || layer.height < sh * dpr) {
      layer.width = Math.ceil((sw * dpr) / 128) * 128
      layer.height = Math.ceil((sh * dpr) / 128) * 128
    }
    pen.setTransform(dpr, 0, 0, dpr, -x * dpr, -y * dpr)
    pen.clearRect(x, y, sw, sh)
    const shape = silhouette(points, width)
    pen.save()
    pen.strokeStyle = colors.accent
    pen.lineJoin = 'round'
    pen.lineWidth = 2.8
    pen.stroke(shape)
    pen.globalCompositeOperation = 'destination-out'
    pen.fill(shape)
    pen.globalCompositeOperation = 'source-over'
    pen.fillStyle = colors.accent
    pen.globalAlpha = held.length ? 0.27 : 0.14
    pen.fill(shape)
    pen.restore()
    c.save()
    c.drawImage(layer, 0, 0, sw * dpr, sh * dpr, x, y, sw, sh)
    c.lineCap = 'round'
    c.lineJoin = 'round'
    for (let i = 0; i < bones.length; i++) {
      const active = i === 0 ? thumb && held.length > 0 : held.includes(i - 1)
      const chain = bones[i].slice(i === 0 ? 1 : 0)
      const [a, b, d, e] = chain.map((j) => points[j])
      c.strokeStyle = colors.accent
      c.globalAlpha = active ? 0.75 : 0.32
      c.lineWidth = active ? Math.max(3, width * 0.09) : 1.25
      c.beginPath()
      c.moveTo(a.x, a.y)
      c.quadraticCurveTo(b.x, b.y, (b.x + d.x) / 2, (b.y + d.y) / 2)
      c.quadraticCurveTo(d.x, d.y, e.x, e.y)
      c.stroke()
      c.globalAlpha = 1
      for (const p of [b, d]) {
        c.beginPath()
        c.arc(p.x, p.y, 1.8, 0, tau)
        c.fillStyle = colors.accent
        c.fill()
      }
      c.beginPath()
      c.arc(e.x, e.y, active ? 6 : i === 0 ? 4.5 : 3, 0, tau)
      c.fillStyle = active ? colors.ink : colors.accent
      c.fill()
      if (active || i === 0) {
        c.beginPath()
        c.arc(e.x, e.y, active ? 10 : 8, 0, tau)
        c.lineWidth = active ? 2 : 1
        c.stroke()
      }
    }
    if (numbered) {
      const size = width < 56 ? 8 : 10
      const placed: Point[] = [points[4]]
      const targets = tips.map((tip, i) => {
        const p = points[tip],
          base = points[tip - 3]
        const angle = Math.atan2(p.y - base.y, p.x - base.x)
        let best = p,
          score = Infinity
        for (let step = 0; step < 4; step++)
          for (const turn of [0, -0.6, 0.6, -1.2, 1.2, -2, 2, Math.PI]) {
            const distance = size + 11 + step * (size + 5)
            const px = Math.max(size + 3, Math.min(w - size - 3, p.x + Math.cos(angle + turn) * distance))
            const py = Math.max(60, Math.min(h - 92, p.y + Math.sin(angle + turn) * distance))
            const candidate = { x: px, y: py }
            const conflict = placed.some((q) => length(q, candidate) < size * 2 + 3)
            const overlap = points.some((q) => length(q, candidate) < size + 5)
            const cost = (conflict ? 500 : 0) + (overlap ? 80 : 0) + Math.abs(turn) * 6 + distance
            if (cost < score) {
              score = cost
              best = candidate
            }
          }
        placed.push(best)
        return { point: p, label: best, active: held.includes(i) }
      })
      c.font = colors.font
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      targets.forEach(({ point: p, label: q, active }, i) => {
        c.strokeStyle = colors.accent
        c.lineWidth = 1
        c.beginPath()
        c.moveTo(p.x, p.y)
        c.lineTo(q.x, q.y)
        c.stroke()
        c.beginPath()
        c.arc(q.x, q.y, size, 0, tau)
        c.fillStyle = active ? colors.accent : colors.page
        c.fill()
        c.stroke()
        c.fillStyle = active ? colors.page : colors.ink
        c.fillText(String(i + 1), q.x, q.y + 0.5)
      })
    }
    c.restore()
  }
}

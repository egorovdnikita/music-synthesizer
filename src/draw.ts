import { clamp, note, type Point, type Voice } from './gesture.ts'
import type { Session } from './session.ts'

const paths = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16],
  [13, 17, 18, 19, 20],
  [17, 0],
]
export function fit(w: number, h: number, vw: number, vh: number) {
  const scale = Math.min(w / vw, h / vh)
  return ({ x, y }: Point) => ({
    x: (w - vw * scale) / 2 + clamp(1 - x) * vw * scale,
    y: (h - vh * scale) / 2 + clamp(y) * vh * scale,
  })
}
function palette(canvas: HTMLCanvasElement) {
  const style = getComputedStyle(canvas)
  const token = (key: string) => style.getPropertyValue('--' + key).trim()
  return {
    pink: token('color-pink-400'),
    ink: token('surface-base-content-strong'),
    page: token('surface-base-fill-page'),
    font:
      token('type-font-weight-medium') +
      ' ' +
      token('type-caption-l-font-size') +
      ' ' +
      token('font-family-body'),
    spacing: token('type-caption-l-letter-spacing'),
  }
}
export function mountCanvas(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  session: () => Session | null,
  options: () => { wave: boolean; silent: boolean },
) {
  const c = canvas.getContext('2d')!
  let colors = palette(canvas),
    w = 0,
    h = 0,
    id = 0
  const samples = new Float32Array(1024)
  function draw() {
    const s = session(),
      v = s?.voice
    const { wave, silent } = options()
    c.clearRect(0, 0, w, h)
    const map = fit(w, h, video.videoWidth || 1, video.videoHeight || 1)
    const p = v ? map(v.palm) : { x: w / 2, y: h / 2 }
    const y = Math.floor(p.y) + 0.5
    c.strokeStyle = colors.pink
    c.lineWidth = 1
    c.globalAlpha = v ? 1 : 0.55
    c.beginPath()
    c.moveTo(0, y)
    c.lineTo(w, y)
    c.stroke()
    c.globalAlpha = 1
    if (!s || !v) return
    const audible = !silent && v.level > 0
    if (wave && audible) {
      s.analyser.getFloatTimeDomainData(samples)
      let peak = 0.18
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
      c.beginPath()
      for (let i = 0; i < samples.length; i++)
        c.lineTo((i * w) / (samples.length - 1), y + (18 * samples[i]) / peak)
      c.stroke()
    }
    const points = v.hand.map(map)
    c.lineWidth = 1.5
    c.strokeStyle = colors.ink
    c.globalAlpha = 0.65
    c.beginPath()
    for (const path of paths) {
      const a = points[path[0]]
      c.moveTo(a.x, a.y)
      for (const i of path.slice(1)) c.lineTo(points[i].x, points[i].y)
    }
    c.stroke()
    c.globalAlpha = 1
    points.forEach(({ x, y }, i) => {
      const tip = i === 4 || i === 8
      c.fillStyle = tip ? colors.pink : colors.ink
      c.beginPath()
      c.arc(x, y, tip ? 3 : 2, 0, 2 * Math.PI)
      c.fill()
    })
    const radius = 6 + (audible ? 8 * v.level : 0)
    c.beginPath()
    c.arc(p.x, y, radius, 0, 2 * Math.PI)
    c.strokeStyle = c.fillStyle = colors.pink
    if (audible) c.fill()
    else c.stroke()
    if (audible) label(v, p.x, y, radius)
  }
  function label(v: Voice, x: number, y: number, r: number) {
    c.font = colors.font
    c.letterSpacing = colors.spacing
    const text = note(v.hz) + ' · ' + Math.round(v.hz) + ' Гц'
    const width = c.measureText(text).width
    const left = Math.max(
      6,
      Math.min(w - width - 6, x + width + r + 18 > w ? x - r - width - 10 : x + r + 10),
    )
    const top = y < 44 ? y + 36 : y - 28
    c.fillStyle = colors.page
    c.lineWidth = 4
    c.strokeStyle = colors.page
    c.lineJoin = 'round'
    c.strokeText(text, left, top)
    c.fillStyle = colors.ink
    c.fillText(text, left, top)
  }
  function resize() {
    const dpr = window.devicePixelRatio
    const bounds = canvas.getBoundingClientRect()
    w = bounds.width
    h = bounds.height
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  const theme = new MutationObserver(() => {
    colors = palette(canvas)
    draw()
  })
  theme.observe(document.documentElement, { attributes: true })
  const tick = () => {
    draw()
    id = requestAnimationFrame(tick)
  }
  resize()
  if (session()) tick()
  window.addEventListener('resize', resize)
  return () => {
    cancelAnimationFrame(id)
    observer.disconnect()
    theme.disconnect()
    window.removeEventListener('resize', resize)
  }
}

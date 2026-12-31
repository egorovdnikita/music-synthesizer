import { clamp, note, type Point, type Voice } from './gesture.ts'
import type { Composer } from './composer.ts'
import { controlZone } from './score.ts'
import type { Studio } from './studio.ts'
import { patterns, lanes } from './rhythm.ts'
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
  studio: Studio,
  composer?: Composer,
) {
  const c = canvas.getContext('2d')!
  let colors = palette(canvas),
    w = 0,
    h = 0,
    id = 0
  const samples = new Float32Array(1024)
  let padCenters: number[] = []
  function draw() {
    const s = session(),
      v = s?.voice,
      beat = s?.beat,
      rhythm = studio.snapshot
    const { wave, silent } = options()
    c.clearRect(0, 0, w, h)
    const map = fit(w, h, video.videoWidth || 1, video.videoHeight || 1)
    const p = v ? map(v.palm) : { x: w / 2, y: h / 2 }
    const y = Math.floor(composer ? h / 2 : p.y) + 0.5
    c.strokeStyle = colors.pink
    c.lineWidth = 1
    c.globalAlpha = v || rhythm.mode !== 'idle' ? 1 : 0.55
    c.beginPath()
    c.moveTo(0, y)
    c.lineTo(w, y)
    c.stroke()
    c.globalAlpha = 1
    const audible = !silent && !!v?.level
    const analyser = s?.analyser ?? composer?.analyser ?? studio.analyser
    if (wave && analyser && !silent && (composer || audible || rhythm.mode !== 'idle')) {
      analyser.getFloatTimeDomainData(samples)
      let peak = 0.18
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
      c.beginPath()
      for (let i = 0; i < samples.length; i++)
        c.lineTo((i * w) / (samples.length - 1), y + (18 * samples[i]) / peak)
      c.stroke()
    }
    if (composer) {
      if (!s) return
      const boundary = map({ x: 0, y: controlZone }).y
      const controls = composer.controls
      c.strokeStyle = colors.ink
      c.globalAlpha = 0.15
      c.setLineDash([3, 6])
      c.beginPath()
      c.moveTo(0, boundary)
      c.lineTo(w, boundary)
      c.stroke()
      c.setLineDash([])
      c.globalAlpha = 1
      ;[v, beat].forEach((voice, i) => {
        if (!voice) return
        const pos = map(voice.palm)
        const { pad, tool } = composer.gestures[i]
        const struck = !!composer.snapshot.flashes[pad]
        const label = tool >= 0 ? controls[tool] : pad >= 0 ? composer.padName(pad) : ''
        if (pad >= 0) {
          const target = padCenters[pad] ?? pos.x
          c.lineWidth = 1
          c.strokeStyle = colors.pink
          c.globalAlpha = struck ? 0.95 : 0.42
          c.beginPath()
          c.moveTo(pos.x, pos.y)
          c.lineTo(target, h - 38)
          c.stroke()
          c.globalAlpha = 1
        }
        drawHand(voice, pos.x, pos.y, struck && !silent, label, map)
      })
      return
    }
    if (v)
      drawHand(
        v,
        p.x,
        y,
        audible,
        audible
          ? (beat ? 'Мелодия · ' : '') + note(v.hz) + ' · ' + Math.round(v.hz) + ' Гц'
          : beat
            ? 'Мелодия'
            : '',
        map,
      )
    if (beat) {
      const pos = map(beat.palm)
      const edit = studio.lastEdit
      const message = !rhythm.enabled
        ? 'Бит выключен'
        : rhythm.choosing
          ? patterns[rhythm.lane].name + ' · ' + rhythm.chosenTempo + ' BPM'
          : rhythm.queued !== null
            ? 'Дальше · ' + patterns[rhythm.queued].name
            : rhythm.mode === 'idle'
              ? 'Разведи пальцы'
              : edit?.lane === rhythm.lane && performance.now() < edit.until
                ? lanes[rhythm.lane] + ' · ' + edit.text
                : 'Бит · ' + lanes[rhythm.lane]
      drawHand(beat, pos.x, pos.y, !silent && rhythm.mode === 'hand' && !!rhythm.level, message, map)
      if (rhythm.choosing) {
        const labels = patterns.map((p) => p.name)
        const x = pos.x > w / 2 ? 12 : w - 94
        for (let i = 0; i < labels.length; i++) {
          const cy = map({ x: 0, y: 0.23 + 0.18 * i }).y
          c.globalAlpha = i === rhythm.lane ? 1 : 0.65
          textAt(labels[i], x, cy, i === rhythm.lane ? colors.pink : colors.ink)
        }
        c.globalAlpha = 1
      }
    }
  }
  function drawHand(
    v: Voice,
    x: number,
    y: number,
    audible: boolean,
    caption: string,
    map: (p: Point) => Point,
  ) {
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
    c.arc(x, y, radius, 0, 2 * Math.PI)
    c.strokeStyle = c.fillStyle = colors.pink
    if (audible) c.fill()
    else c.stroke()
    if (caption) label(caption, x, y, radius)
  }
  function label(text: string, x: number, y: number, r: number) {
    c.font = colors.font
    c.letterSpacing = colors.spacing

    const width = c.measureText(text).width
    const left = Math.max(
      6,
      Math.min(w - width - 6, x + width + r + 18 > w ? x - r - width - 10 : x + r + 10),
    )
    const top = y < 44 ? y + 36 : y - 28
    textAt(text, left, top, colors.ink)
  }
  function textAt(text: string, left: number, top: number, color: string) {
    c.font = colors.font
    c.letterSpacing = colors.spacing
    c.fillStyle = colors.page
    c.lineWidth = 4
    c.strokeStyle = colors.page
    c.lineJoin = 'round'
    c.strokeText(text, left, top)
    c.fillStyle = color
    c.fillText(text, left, top)
  }
  function resize() {
    const dpr = window.devicePixelRatio
    const bounds = canvas.getBoundingClientRect()
    if (composer)
      padCenters = Array.from(canvas.parentElement!.querySelectorAll('.pad'), (el) => {
        const b = el.getBoundingClientRect()
        return b.left - bounds.left + b.width / 2
      })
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
  if (session() || studio.previewing || composer?.analyser) tick()
  window.addEventListener('resize', resize)
  return () => {
    cancelAnimationFrame(id)
    observer.disconnect()
    theme.disconnect()
    window.removeEventListener('resize', resize)
  }
}

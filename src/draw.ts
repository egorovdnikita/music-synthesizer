import { clamp, note, type Point, type Voice } from './gesture.ts'
import type { Composer } from './composer.ts'
import { controlZone } from './score.ts'
import type { Studio } from './studio.ts'
import { patterns, lanes } from './rhythm.ts'
import type { Session } from './session.ts'

import { commandSound, padSound, rhythmSounds, sounds } from './soundColor.ts'
import { handPainter } from './hand.ts'
import { commandBoundary } from './fingers.ts'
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
    accent: token('playing'),
    tones: Object.fromEntries(
      [...sounds, 'record', 'waiting', 'play'].map((key) => [key, token('sound-' + key)]),
    ),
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
  const paintHand = handPainter(c)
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
    if (composer?.snapshot.tuning) {
      const step = composer.snapshot.tuningStep
      const target = step === 1 ? [2] : step === 3 ? [3] : []
      for (const hand of [v, beat]) {
        if (!hand) continue
        const alone = !(v && beat)
        paintHand(
          hand.hand.map(map),
          colors,
          w,
          h,
          true,
          alone ? target : [],
          composer.snapshot.method === 'touch',
        )
        if (!alone) continue
        const pos = map(hand.palm)
        c.save()
        c.lineWidth = 3
        c.lineCap = 'round'
        c.beginPath()
        c.arc(pos.x, pos.y, 16, 0, 2 * Math.PI)
        c.strokeStyle = colors.page
        c.stroke()
        c.beginPath()
        c.arc(pos.x, pos.y, 16, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * composer.tuningProgress)
        c.strokeStyle = colors.accent
        c.stroke()
        c.restore()
      }
      return
    }
    const p = v ? map(v.palm) : { x: w / 2, y: h / 2 }
    const y = Math.floor(composer ? h / 2 : p.y) + 0.5
    const state = composer?.snapshot
    c.strokeStyle = state?.armed ? colors.tones[state.playing ? 'record' : 'waiting'] : colors.accent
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
      const numbered = composer.snapshot.method !== 'strike'
      const boundary = map({ x: 0, y: numbered ? commandBoundary : controlZone }).y
      const controls = composer.controls
      const { lane, arranging, armed, playing } = composer.snapshot
      const commandColor = (tool: number) => {
        const role = commandSound(tool, arranging, armed, playing)
        return role ? colors.tones[role] : colors.accent
      }
      const padColor = (pad: number) => colors.tones[padSound(pad, lane)]
      c.strokeStyle = colors.ink
      c.globalAlpha = 0.28
      c.setLineDash([4, 6])
      c.beginPath()
      c.moveTo(0, boundary)
      c.lineTo(w, boundary)
      c.stroke()
      c.setLineDash([])
      c.globalAlpha = 1
      ;[v, beat].forEach((voice, i) => {
        if (!voice) return
        const pos = map(voice.palm)
        if (numbered) {
          const hand = composer.fingers[i],
            upper = hand.group >= 3,
            offset = (hand.group % 3) * 4
          const points = voice.hand.map(map)
          const active = hand.held
          let accent = colors.accent
          if (upper && active.length) accent = commandColor(offset + active[0])
          if (hand.group === 0 && !active.length) accent = colors.tones.snare
          else if (!upper && hand.group >= 0) accent = padColor(offset + (active[0] ?? 0))
          if (!upper) {
            for (const f of active) {
              const tip = points[8 + 4 * f],
                target = padCenters[offset + f] ?? tip.x
              c.save()
              c.beginPath()
              c.moveTo(tip.x, tip.y)
              c.bezierCurveTo(tip.x, tip.y + 60, target, h - 110, target, h - 36)
              c.lineWidth = 1.5
              c.strokeStyle = padColor(offset + f)
              c.globalAlpha = 0.7
              c.stroke()
              c.restore()
            }
          }
          paintHand(
            points,
            { ...colors, accent },
            w,
            h,
            true,
            active,
            upper || composer.snapshot.method === 'touch',
          )
          // Именно центр ладони выбирает область, даже если пальцы уже пересекли пунктир.
          c.save()
          c.beginPath()
          c.arc(pos.x, pos.y, 6, 0, Math.PI * 2)
          c.lineWidth = 1.5
          c.strokeStyle = accent
          c.fillStyle = colors.page
          c.fill()
          c.stroke()
          c.beginPath()
          c.arc(pos.x, pos.y, 2.5, 0, Math.PI * 2)
          c.fillStyle = upper || active.length ? colors.ink : accent
          c.fill()
          c.restore()
          if (active.length && !upper && h > 360) {
            const name = active.map((f) => composer.padName(offset + f)).join(' + ')
            c.save()
            c.font = colors.font
            c.letterSpacing = colors.spacing
            const width = c.measureText(name).width + 18
            const left = Math.max(3, Math.min(w - width - 3, pos.x - width / 2))
            const top = Math.max(
              54,
              Math.min(
                h - 110,
                points[0].y + Math.hypot(points[5].x - points[17].x, points[5].y - points[17].y) * 0.36 + 6,
              ),
            )
            c.beginPath()
            c.roundRect(left, top, width, 23, 12)
            c.fillStyle = accent
            c.fill()
            c.fillStyle = colors.page
            c.textAlign = 'center'
            c.textBaseline = 'middle'
            c.fillText(name, left + width / 2, top + 12)
            c.restore()
          }
          return
        }
        const { pad, tool } = composer.gestures[i]
        const accent = pad >= 0 ? padColor(pad) : commandColor(tool)
        const struck = !!composer.snapshot.flashes[pad]
        const label = tool >= 0 ? controls[tool] : pad >= 0 ? composer.padName(pad) : ''
        if (pad >= 0) {
          const target = padCenters[pad] ?? pos.x
          c.lineWidth = 1
          c.strokeStyle = accent
          c.globalAlpha = struck ? 0.95 : 0.42
          c.beginPath()
          c.moveTo(pos.x, pos.y)
          c.lineTo(target, h - 38)
          c.stroke()
          c.globalAlpha = 1
        }
        drawHand(voice, pos.x, pos.y, struck && !silent, composer.recordHand === i ? '' : label, map, accent)
      })
      const holding = [v, beat][composer.recordHand]
      if (holding) {
        const pos = map(holding.palm)
        const x = Math.max(20, Math.min(w - 20, pos.x))
        const y = Math.max(70, pos.y)
        c.save()
        c.lineWidth = 3
        c.lineCap = 'round'
        c.beginPath()
        c.arc(x, y, 15, 0, 2 * Math.PI)
        c.strokeStyle = colors.page
        c.stroke()
        c.beginPath()
        c.arc(x, y, 15, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * composer.recordProgress)
        c.strokeStyle = colors.tones.record
        c.stroke()
        textAt('Удерживай для записи', x + 26, y + 4, colors.ink)
        c.restore()
      }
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
      drawHand(
        beat,
        pos.x,
        pos.y,
        !silent && rhythm.mode === 'hand' && !!rhythm.level,
        message,
        map,
        colors.tones[rhythmSounds[rhythm.lane]],
      )
      if (rhythm.choosing) {
        const labels = patterns.map((p) => p.name)
        const x = pos.x > w / 2 ? 12 : w - 94
        for (let i = 0; i < labels.length; i++) {
          const cy = map({ x: 0, y: 0.23 + 0.18 * i }).y
          c.globalAlpha = i === rhythm.lane ? 1 : 0.65
          textAt(labels[i], x, cy, i === rhythm.lane ? colors.accent : colors.ink)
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
    accent = colors.accent,
  ) {
    const points = v.hand.map(map)
    paintHand(points, { ...colors, accent }, w, h, false, audible ? [0] : [], true)
    c.lineWidth = 1.5
    const radius = 6 + (audible ? 8 * v.level : 0)
    c.beginPath()
    c.arc(x, y, radius, 0, 2 * Math.PI)
    c.strokeStyle = c.fillStyle = accent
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

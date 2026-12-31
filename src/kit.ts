// Одноразовый синтез набора при открытии аудиографа. На шагах читаются готовые буферы.
export function drumSamples(rate: number) {
  let seed = 317
  const noise = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2147483648 - 1
  }
  const wave = (cycles: number) => Math.sin(2 * Math.PI * cycles)
  return [0.155, 0.125, 0.34, 0.55, 0.045].map((seconds, lane) => {
    const data = new Float32Array(Math.ceil(rate * seconds))
    let low = 0,
      bright = 0
    for (let i = 0; i < data.length; i++) {
      const t = i / rate,
        n = noise()
      low += 0.15 * (n - low)
      bright += 0.65 * (n - bright)
      let v = 0
      switch (lane) {
        case 3: {
          const phase = 50 * t + 2.2 * (1 - Math.exp(-t * 65)) + 0.38 * (1 - Math.exp(-t * 350))
          v = 0.82 * Math.tanh(1.5 * wave(phase)) * Math.exp(-t * 8.8) + 0.14 * n * Math.exp(-t * 220)
          break
        }
        case 2: {
          const body = 0.42 * wave(178 * t + 0.6 * (1 - Math.exp(-t * 74))) + 0.21 * wave(316 * t)
          v =
            body * Math.exp(-t * 24) +
            0.64 * (bright - low) * Math.exp(-t * 16) * (1 + 0.35 * wave(71 * t) * Math.exp(-t * 36))
          break
        }
        case 1: {
          const metal = wave(6293 * t) * wave(8371 * t) + wave(4431 * t) * wave(11311 * t)
          v = (0.68 * (n - bright) + 0.065 * metal) * Math.exp(-t * 45)
          break
        }
        case 0:
          v =
            (0.32 * wave(582 * t) + 0.19 * wave(901 * t) + 0.125 * wave(1475 * t)) * Math.exp(-t * 39) +
            0.17 * n * Math.exp(-t * 190)
          break
        default:
          v = 0.24 * wave(1290 * t) * Math.exp(-t * 102)
      }
      data[i] = v * Math.min(1, t * 1450, (data.length - 1 - i) / (rate * 0.008))
    }
    return data
  })
}

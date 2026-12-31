// NHWC, float32. Адреса тензоров в байтах. Вход и выход не пересекаются.
// Формы фиксированы графами Lite. Каналы кратны 8, при шаге 2 стороны чётные.
@inline
function accumulate(sum: v128, x: v128, w: v128): v128 {
  return f32x4.add(sum, f32x4.mul(x, w))
}

@inline
function clip6(x: v128): v128 {
  return f32x4.min(f32x4.max(x, f32x4.splat(0)), f32x4.splat(6))
}

// Свёртка 1×1. Один блок весов [cin][8] обслуживает четыре пикселя.
export function point(
  input: i32, weight: i32, bias: i32, output: i32,
  pixels: i32, cin: i32, cout: i32, relu6: i32,
): void {
  const srcStep = cin << 2
  const dstStep = cout << 2
  for (let p = 0; p < pixels; p += 4) {
    // Для остатка (например, 7×7) повторяем последний допустимый пиксель.
    const last = min(3, pixels - p - 1)
    const p1 = min(1, last)
    const p2 = min(2, last)
    const s1 = p1 * srcStep, s2 = p2 * srcStep, s3 = last * srcStep
    const out1 = p1 * dstStep, out2 = p2 * dstStep, out3 = last * dstStep
    const end = input + srcStep
    let w = weight
    for (let c = 0; c < dstStep; c += 32) {
      let a0 = v128.load(bias + c), a1 = v128.load(bias + c, 16)
      let b0 = a0, b1 = a1, c0 = a0, c1 = a1, d0 = a0, d1 = a1
      for (let src = input; src < end; src += 4) {
        const lo = v128.load(w), hi = v128.load(w, 16)
        const x0 = v128.load32_splat(src)
        const x1 = v128.load32_splat(src + s1)
        const x2 = v128.load32_splat(src + s2)
        const x3 = v128.load32_splat(src + s3)
        a0 = accumulate(a0, x0, lo)
        a1 = accumulate(a1, x0, hi)
        b0 = accumulate(b0, x1, lo)
        b1 = accumulate(b1, x1, hi)
        c0 = accumulate(c0, x2, lo)
        c1 = accumulate(c1, x2, hi)
        d0 = accumulate(d0, x3, lo)
        d1 = accumulate(d1, x3, hi)
        w += 32
      }
      if (relu6) {
        a0 = clip6(a0); a1 = clip6(a1)
        b0 = clip6(b0); b1 = clip6(b1)
        c0 = clip6(c0); c1 = clip6(c1)
        d0 = clip6(d0); d1 = clip6(d1)
      }
      const dst = output + c
      v128.store(dst, a0); v128.store(dst, a1, 16)
      v128.store(dst + out1, b0); v128.store(dst + out1, b1, 16)
      v128.store(dst + out2, c0); v128.store(dst + out2, c1, 16)
      v128.store(dst + out3, d0); v128.store(dst + out3, d1, 16)
    }
    input += srcStep << 2
    output += dstStep << 2
  }
}

// Поканальная свёртка. Размер блока постоянен внутри каждого варианта,
// поэтому компилятор убирает проверки числа каналов из внутреннего цикла.
@inline
function depthBlocks(
  input: i32, weight: i32, bias: i32, output: i32,
  size: i32, channels: i32, kernel: i32, stride: i32, relu6: i32, block: i32,
): void {
  const step = channels << 2
  const dim = size / stride
  const pad = (kernel - stride) >> 1
  for (let y = 0; y < dim; y++) {
    const top = y * stride - pad
    const ky = max(0, -top)
    const rows = min(kernel, size - top) - ky
    for (let x = 0; x < dim; x++) {
      const left = x * stride - pad
      const kx = max(0, -left)
      const width = (min(kernel, size - left) - kx) * step
      const origin = input + ((top + ky) * size + left + kx) * step
      const filter = weight + (ky * kernel + kx) * step
      for (let c = 0; c < step; c += block << 2) {
        let sum0 = v128.load(bias + c), sum1 = v128.load(bias + c, 16)
        let sum2 = sum0, sum3 = sum0, sum4 = sum0, sum5 = sum0, sum6 = sum0, sum7 = sum0
        if (block >= 16) {
          sum2 = v128.load(bias + c, 32); sum3 = v128.load(bias + c, 48)
        }
        if (block == 32) {
          sum4 = v128.load(bias + c, 64); sum5 = v128.load(bias + c, 80)
          sum6 = v128.load(bias + c, 96); sum7 = v128.load(bias + c, 112)
        }
        let src = origin + c, w = filter + c
        for (let row = 0; row < rows; row++) {
          const end = src + width
          while (src < end) {
            sum0 = accumulate(sum0, v128.load(src), v128.load(w))
            sum1 = accumulate(sum1, v128.load(src, 16), v128.load(w, 16))
            if (block >= 16) {
              sum2 = accumulate(sum2, v128.load(src, 32), v128.load(w, 32))
              sum3 = accumulate(sum3, v128.load(src, 48), v128.load(w, 48))
            }
            if (block == 32) {
              sum4 = accumulate(sum4, v128.load(src, 64), v128.load(w, 64))
              sum5 = accumulate(sum5, v128.load(src, 80), v128.load(w, 80))
              sum6 = accumulate(sum6, v128.load(src, 96), v128.load(w, 96))
              sum7 = accumulate(sum7, v128.load(src, 112), v128.load(w, 112))
            }
            src += step
            w += step
          }
          src += size * step - width
          w += kernel * step - width
        }
        if (relu6) {
          sum0 = clip6(sum0); sum1 = clip6(sum1)
          if (block >= 16) {
            sum2 = clip6(sum2); sum3 = clip6(sum3)
          }
          if (block == 32) {
            sum4 = clip6(sum4); sum5 = clip6(sum5)
            sum6 = clip6(sum6); sum7 = clip6(sum7)
          }
        }
        const dst = output + c
        v128.store(dst, sum0); v128.store(dst, sum1, 16)
        if (block >= 16) {
          v128.store(dst, sum2, 32); v128.store(dst, sum3, 48)
        }
        if (block == 32) {
          v128.store(dst, sum4, 64); v128.store(dst, sum5, 80)
          v128.store(dst, sum6, 96); v128.store(dst, sum7, 112)
        }
      }
      output += step
    }
  }
}

export function depth(
  input: i32, weight: i32, bias: i32, output: i32,
  size: i32, channels: i32, kernel: i32, stride: i32, relu6: i32,
): void {
  if ((channels & 31) == 0) {
    depthBlocks(input, weight, bias, output, size, channels, kernel, stride, relu6, 32)
  } else if ((channels & 15) == 0) {
    depthBlocks(input, weight, bias, output, size, channels, kernel, stride, relu6, 16)
  } else {
    depthBlocks(input, weight, bias, output, size, channels, kernel, stride, relu6, 8)
  }
}

// Первая свёртка, шаг 2. Для SAME нечётное дополнение идёт вниз и вправо.
// Все выходы пикселя накапливаются за один проход по входным каналам RGB.
@inline
function firstBlock(
  input: i32, weight: i32, bias: i32, output: i32,
  size: i32, cout: i32, kernel: i32, relu6: i32,
): void {
  const step = cout << 2
  const pad = (kernel - 2) >> 1
  for (let y = 0; y < size; y += 2) {
    const top = y - pad
    const ky = max(0, -top)
    const rows = min(kernel, size - top) - ky
    for (let x = 0; x < size; x += 2) {
      const left = x - pad
      const kx = max(0, -left)
      const width = (min(kernel, size - left) - kx) * 3
      let src = input + ((top + ky) * size + left + kx) * 12
      let w = weight + (ky * kernel + kx) * 3 * step
      let sum0 = v128.load(bias), sum1 = v128.load(bias, 16)
      let sum2 = v128.load(bias, 32), sum3 = v128.load(bias, 48)
      let sum4 = v128.load(bias, 64), sum5 = v128.load(bias, 80)
      let sum6 = sum0, sum7 = sum0
      if (cout == 32) {
        sum6 = v128.load(bias, 96); sum7 = v128.load(bias, 112)
      }
      for (let row = 0; row < rows; row++) {
        const end = src + (width << 2)
        while (src < end) {
          const value = v128.load32_splat(src)
          sum0 = accumulate(sum0, value, v128.load(w))
          sum1 = accumulate(sum1, value, v128.load(w, 16))
          sum2 = accumulate(sum2, value, v128.load(w, 32))
          sum3 = accumulate(sum3, value, v128.load(w, 48))
          sum4 = accumulate(sum4, value, v128.load(w, 64))
          sum5 = accumulate(sum5, value, v128.load(w, 80))
          if (cout == 32) {
            sum6 = accumulate(sum6, value, v128.load(w, 96))
            sum7 = accumulate(sum7, value, v128.load(w, 112))
          }
          src += 4
          w += step
        }
        src += size * 12 - (width << 2)
        w += (kernel * 3 - width) * step
      }
      if (relu6) {
        sum0 = clip6(sum0); sum1 = clip6(sum1)
        sum2 = clip6(sum2); sum3 = clip6(sum3)
        sum4 = clip6(sum4); sum5 = clip6(sum5)
        if (cout == 32) {
          sum6 = clip6(sum6); sum7 = clip6(sum7)
        }
      }
      v128.store(output, sum0); v128.store(output, sum1, 16)
      v128.store(output, sum2, 32); v128.store(output, sum3, 48)
      v128.store(output, sum4, 64); v128.store(output, sum5, 80)
      if (cout == 32) {
        v128.store(output, sum6, 96); v128.store(output, sum7, 112)
      }
      output += step
    }
  }
}

export function first(
  input: i32, weight: i32, bias: i32, output: i32,
  size: i32, cout: i32, kernel: i32, relu6: i32,
): void {
  if (cout == 32) {
    firstBlock(input, weight, bias, output, size, 32, kernel, relu6)
  } else {
    firstBlock(input, weight, bias, output, size, 24, kernel, relu6)
  }
}

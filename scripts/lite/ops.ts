// Дополнительные операции только для фиксированного графа двух моделей Lite.
// Линейная память, тензоры NHWC, адреса в байтах. Все вычисления в float32.
export function expand(src: i32, dest: i32, rows: i32, cols: i32): void {
  // Масштаб свой для каждого выходного канала. Для point собираем блоки по 8.
  let values = src + rows * 4
  for (let r = 0; r < rows; r++) {
    let scale = load<f32>(src + r * 4)
    let out = dest + ((r & ~7) * cols + (r & 7)) * 4
    for (let c = 0; c < cols; c++) {
      store<f32>(out, scale * f32(load<i8>(values++)))
      out += 32
    }
  }
}

export function add(a: i32, b: i32, out: i32, n: i32): void {
  for (let i = 0; i < n * 4; i += 16) {
    v128.store(out + i, f32x4.add(v128.load(a + i), v128.load(b + i)))
  }
}

export function prelu(a: i32, slope: i32, out: i32, n: i32, ch: i32): void {
  for (let p = 0; p < n * 4; p += ch * 4) {
    for (let i = 0; i < ch * 4; i += 16) {
      let v = v128.load(a + p + i)
      let neg = f32x4.mul(v, v128.load(slope + i))
      v128.store(out + p + i, v128.bitselect(neg, v, f32x4.lt(v, f32x4.splat(0))))
    }
  }
}

export function pool(a: i32, out: i32, size: i32, ch: i32): void {
  let row = size * ch * 4
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      let p = a + y * row + x * ch * 4
      for (let i = 0; i < ch * 4; i += 16) {
        let left = f32x4.max(v128.load(p + i), v128.load(p + row + i))
        let q = p + i + ch * 4
        v128.store(out, f32x4.max(left, f32x4.max(v128.load(q), v128.load(q + row))))
        out += 16
      }
    }
  }
}

export function pad(a: i32, out: i32, n: i32, ch: i32): void {
  let bytes = ch * 4
  for (let i = 0; i < n; i++) {
    memory.copy(out, a, bytes)
    memory.fill(out + bytes, 0, bytes)
    a += bytes
    out += bytes * 2
  }
}

@inline
function lerp(a: v128, b: v128, t: v128): v128 {
  return f32x4.add(a, f32x4.mul(f32x4.sub(b, a), t))
}

// Увеличение вдвое с центром в середине пикселя, как half_pixel_centers в TFLite.
export function resize(a: i32, out: i32, size: i32, ch: i32): void {
  for (let y = 0; y < size * 2; y++) {
    let top = max(0, (y - 1) >> 1) * size
    let bottom = min(size - 1, (y + 1) >> 1) * size
    let ty = f32x4.splat(y & 1 ? 0.25 : 0.75)
    for (let x = 0; x < size * 2; x++) {
      let left = max(0, (x - 1) >> 1)
      let right = min(size - 1, (x + 1) >> 1)
      let tx = f32x4.splat(x & 1 ? 0.25 : 0.75)
      let p = a + (top + left) * ch * 4
      let dx = (right - left) * ch * 4
      let dy = (bottom - top) * ch * 4
      for (let i = 0; i < ch * 4; i += 16) {
        let u = lerp(v128.load(p + i), v128.load(p + i + dx), tx)
        let v = lerp(v128.load(p + i + dy), v128.load(p + i + dy + dx), tx)
        v128.store(out, lerp(u, v, ty))
        out += 16
      }
    }
  }
}

export function mean(a: i32, out: i32, n: i32, ch: i32): void {
  for (let i = 0; i < ch * 4; i += 16) {
    let sum = f32x4.splat(0)
    for (let j = 0; j < n; j++) sum = f32x4.add(sum, v128.load(a + i + j * ch * 4))
    v128.store(out + i, f32x4.div(sum, f32x4.splat(f32(n))))
  }
}

export function head(a: i32, w: i32, b: i32, out: i32, n: i32, cin: i32, cout: i32): void {
  for (let p = 0; p < n; p++) {
    let k = w
    for (let j = 0; j < cout; j++) {
      let sum = f32x4.splat(0)
      for (let i = 0; i < cin * 4; i += 16) {
        sum = f32x4.add(sum, f32x4.mul(v128.load(a + i), v128.load(k)))
        k += 16
      }
      let x = f32x4.extract_lane(sum, 0) + f32x4.extract_lane(sum, 1)
      let y = f32x4.extract_lane(sum, 2) + f32x4.extract_lane(sum, 3)
      store<f32>(out, (x + y) + load<f32>(b + j * 4))
      out += 4
    }
    a += cin * 4
  }
}

// Поканальные фильтры хранятся по одному на строку. В сети шаг по
// соседним коэффициентам одного фильтра равен числу каналов.
export function filters(src: i32, dest: i32, rows: i32, cols: i32): void {
  let values = src + rows * 4
  for (let r = 0; r < rows; r++) {
    let scale = load<f32>(src + r * 4)
    for (let c = 0; c < cols; c++) {
      store<f32>(dest + (c * rows + r) * 4, scale * f32(load<i8>(values++)))
    }
  }
}

// Исходные смещения и последние слои сохраняют все биты float16.
export function half(src: i32, dest: i32, count: i32): void {
  for (let i = 0; i < count; i++) {
    let bits = <i32>load<u16>(src + i * 2)
    let abs = bits & 32767
    let val = abs < 1024 ? f32(abs) * (1.0 / 16777216.0) : reinterpret<f32>((abs << 13) + 0x38000000)
    store<f32>(dest + i * 4, bits & 32768 ? -val : val)
  }
}

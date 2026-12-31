// На Pages Chrome распаковывает Brotli сам по Content-Encoding.
// Обычный dist остаётся пригодным для preview на любом статическом сервере.
import { brotliCompress, brotliDecompressSync, constants } from 'node:zlib'
import { createHash } from 'node:crypto'
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'

const output = '.wrangler/efir-site'
const cache = 'node_modules/.cache/efir-br'
rmSync(output, { recursive: true, force: true })
cpSync('dist', output, { recursive: true })
mkdirSync(cache, { recursive: true })

const assets = [
  'model/start.bin',
  'model/hand_landmarker.task',
  'wasm/vision_wasm_internal.wasm',
  'wasm/vision_wasm_nosimd_internal.wasm',
]
await Promise.all(
  assets.map(async (path) => {
    const raw = readFileSync('dist/' + path)
    const key = createHash('sha256').update(raw).digest('hex')
    const cached = cache + '/' + key
    const packed = existsSync(cached)
      ? readFileSync(cached)
      : await promisify(brotliCompress)(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
    if (!brotliDecompressSync(packed).equals(raw)) throw new Error('Неверная распаковка ' + path)
    writeFileSync(cached, packed)
    writeFileSync(output + '/' + path, packed)
    console.log(path, raw.length, '→', packed.length)
  }),
)
for (const path of assets) {
  appendFileSync(
    output + '/_headers',
    [
      '/' + path,
      '  Content-Encoding: br',
      '  Cache-Control: public, max-age=31536000, immutable, no-transform',
      '  Vary: Accept-Encoding',
      '',
    ].join('\n'),
  )
}

import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

// В релиз попадают только ресурсы инструмента и превью с тестовыми координатами.
for (const file of [
  'favicon.png',
  'model/start.bin',
  'model/hand_landmarker.task',
  'wasm/vision_wasm_internal.js',
  'wasm/vision_wasm_internal.wasm',
  'wasm/vision_wasm_nosimd_internal.js',
  'wasm/vision_wasm_nosimd_internal.wasm',
]) {
  mkdirSync(dirname('dist/' + file), { recursive: true })
  copyFileSync('public/' + file, 'dist/' + file)
}
copyFileSync('docs/studio-play.png', 'dist/preview.png')
await import('./notices.mjs')

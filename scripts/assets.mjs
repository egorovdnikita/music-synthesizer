import { cpSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const model = readFileSync('public/model/hand_landmarker.task')
if (
  createHash('sha256').update(model).digest('hex') !==
  'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
)
  throw new Error('Проверьте файл модели Hand Landmarker')
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/wasm', { recursive: true })

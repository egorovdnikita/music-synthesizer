import { cpSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const model = readFileSync('public/model/hand_landmarker.task')
if (
  createHash('sha256').update(model).digest('hex') !==
  'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
)
  throw new Error('Проверьте файл модели Hand Landmarker')
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/wasm', { recursive: true })
const starter = readFileSync('public/model/start.bin')
if (
  createHash('sha256').update(starter).digest('hex') !==
  'b85b53c6d3a42137443e1637f3558e2c51148290f1e2ef0530de5978d5db17e9'
)
  throw new Error('Проверьте стартовую модель и её сборку в scripts/lite')

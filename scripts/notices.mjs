import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8').replaceAll('\r\n', '\n').trimEnd()
const pkg = (name) => JSON.parse(read(`node_modules/${name}/package.json`))
const version = (name) => `${name} ${pkg(name).version}`
const license = (name) => read(`node_modules/${name}/LICENSE`)

// Собираем уведомления из тех же пакетов, что вошли в сборку. Одинаковые
// тексты лицензий React, React DOM и Scheduler достаточно привести один раз.
const react = ['react', 'react-dom', 'scheduler']
const reactLicenses = [...new Set(react.map(license))]
const vite = read('node_modules/vite/LICENSE.md').split('\n# Licenses of bundled dependencies')[0].trim()
if (!vite.includes('MIT License') || !vite.endsWith('SOFTWARE.')) {
  throw new Error('Проверьте раздел лицензии Vite для загрузчика модулей')
}

// SHA-256 файла hand_landmarker.task из указанной ниже ревизии карточки LiteRT.
// При смене весов нужно заново сверить карточку модели и условия распространения.
const model = readFileSync(new URL('dist/model/hand_landmarker.task', root))
const hash = createHash('sha256').update(model).digest('hex')
if (hash !== 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1') {
  throw new Error('Лицензия Hand Landmarker проверена для другой версии модели')
}

const notices = [
  'Эфир · Сторонние компоненты и лицензии',
  `Box UI — MIT
${['@box-ui/react', '@box-ui/tokens', '@box-ui/icons'].map(version).join(', ')}

${read('vendor/box-ui-LICENSE')}

Solar Icon Set — © 480 Design, автор Damir Tuarshe.
https://github.com/480-Design/Solar-Icon-Set
Адаптация для Box UI — геометрия иконок преобразована в компоненты с выбором стиля и размера.
Лицензия Creative Commons Attribution 4.0 International
https://creativecommons.org/licenses/by/4.0/`,
  `${react.map(version).join(', ')}

${reactLicenses.join('\n\n')}`,
  `Загрузка модулей и вспомогательный код сборки — ${version('vite')}, ${version('rolldown')}

${vite}

${license('rolldown')}`,
  `Inter Tight — ${version('@fontsource-variable/inter-tight')}

${license('@fontsource-variable/inter-tight')}`,
  `MediaPipe Tasks Vision — ${version('@mediapipe/tasks-vision')}, JavaScript и WebAssembly.
https://github.com/google-ai-edge/mediapipe

MediaPipe Hands Lite — Google LLC и авторы MediaPipe, Apache-2.0.
Стартовая версия для Эфира. Изменены упаковка и точность части весов,
исключён выход мировых координат, вычисления перенесены в локальный модуль SIMD.
https://storage.googleapis.com/mediapipe-assets/palm_detection_lite.tflite
https://storage.googleapis.com/mediapipe-assets/hand_landmark_lite.tflite
https://github.com/google-ai-edge/mediapipe/tree/master/mediapipe/modules/hand_landmark
https://github.com/google-ai-edge/mediapipe/tree/master/mediapipe/modules/palm_detection
Компилятор стартового модуля — AssemblyScript 0.28.9 (Apache-2.0).
https://github.com/AssemblyScript/assemblyscript

MediaPipe Hand Landmarker Full — модель float16, версия 1, без изменений.
https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
SHA-256  ${hash}

Документация Google и карточка модели с лицензией Apache-2.0
https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker#models
https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full/blob/74806d5014cdd5bd6ce94a80a0e4e93ae4cf2f9b/README.md

${read('vendor/licenses/Apache-2.0-LICENSE')}`,
]
writeFileSync(new URL('dist/notices.txt', root), notices.join('\n\n' + '='.repeat(72) + '\n\n') + '\n')

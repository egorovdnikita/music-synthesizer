import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

// Включая оба состояния переключателей и наборы actions и gestures в panels.tsx.
// Соответствие парам «имя + стиль» в JSX проверяет tests/boxIcons.test.ts.
const used = {
  bold: [
    'music-library',
    'music-notes',
    'pause',
    'play',
    'pulse',
    'question-circle',
    'record-circle',
    'slider-vertical',
    'soundwave',
    'stop',
    'tuning-2',
    'videocamera',
    'volume-cross',
    'volume-loud',
  ],
  linear: [
    'add',
    'arrow-down',
    'arrow-left',
    'arrow-right',
    'arrow-up',
    'copy',
    'download',
    'eraser',
    'full-screen',
    'maximize-square',
    'minimize-square',
    'minus',
    'quit-full-screen',
    'repeat',
    'restart',
    'trash-bin',
    'undo-left',
    'upload',
    'volume-cross',
    'volume-loud',
  ],
}

// Подменяем только таблицу загрузчиков Box UI 0.3.0. Сам Icon, провайдер,
// кеш, разметка SVG, currentColor и доступные имена остаются библиотечными.
export function boxIcons() {
  let loaded = false
  return {
    name: 'efir-box-icons',
    apply: 'build',
    enforce: 'pre',
    load(id) {
      if (!id.endsWith('/@box-ui/icons/src/data/styles.ts')) return
      const loaders = Object.entries(used).map(([style, names]) => {
        const dir = join(dirname(id), style)
        const bodies = {}
        for (const part of readdirSync(dir).filter((file) => /^\d+\.json$/.test(file))) {
          const file = join(dir, part)
          this.addWatchFile(file)
          const data = JSON.parse(readFileSync(file, 'utf8'))
          for (const name of names) if (data[name]) bodies[name] = data[name]
        }
        for (const name of names) {
          if (!bodies[name]) this.error(`В Box UI нет иконки ${style}/${name}`)
        }
        return `${style}: [async () => (${JSON.stringify(bodies)})]`
      })
      loaded = true
      return `export const styleParts = { ${loaders.join(', ')} }`
    },
    generateBundle() {
      if (!loaded) this.error('Не найден реестр иконок Box UI. Проверьте версию пакета.')
    },
  }
}

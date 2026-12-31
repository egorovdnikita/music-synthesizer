import { cancelPreparation, prepareVision } from './recognition.ts'

const connection = (navigator as Navigator & { connection?: { saveData: boolean; effectiveType: string } })
  .connection
// Начинаем передачу параллельно с загрузкой интерфейса. Камера и звук
// включаются отдельно, только по запросу пользователя.
if (!document.hidden && !connection?.saveData && !connection?.effectiveType?.endsWith('2g')) {
  prepareVision()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelPreparation()
  })
  window.addEventListener('pagehide', cancelPreparation)
}

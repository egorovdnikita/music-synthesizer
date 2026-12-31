import test from 'node:test'
import assert from 'node:assert/strict'
import { caption, emptyBar, freshSong, midi, padEvent, Strike, validSong, voicing } from '../src/score.ts'
import { Bank, hz, slice } from '../src/voices.ts'
import { Composer, occupied } from '../src/composer.ts'
import { wav } from '../src/render.ts'
import type { Voice } from '../src/gesture.ts'

test('Неподвижная рука молчит. Один удар вниз даёт одну атаку до подъёма', () => {
  const s = new Strike()
  for (let i = 0; i < 60; i++) assert.equal(s.move(0.1, 0.44 + Math.sin(i) * 0.006, true, i * 33), undefined)
  assert.equal(s.move(0.1, 0.53, true, 2000)?.pad, 0)
  assert.equal(s.move(0.1, 0.64, true, 2033), undefined)
  assert.equal(s.move(0.1, 0.77, true, 2200), undefined)
  s.move(0.1, 0.58, true, 2233)
  assert.equal(s.move(0.1, 0.68, true, 2266)?.pad, 0)
})
test('Звук в момент контакта пальцев. Удержание и отпускание не дублируют ноту', () => {
  const g = new Strike()
  g.move(0.93, 0.6, true, 0)
  assert.equal(g.move(0.93, 0.6, false, 33)?.pad, 11)
  assert.equal(g.move(0.93, 0.6, false, 90), undefined)
  assert.equal(g.move(0.93, 0.6, true, 150), undefined)
  g.reset()
  assert.equal(g.move(0.4, 0.5, false, 201), undefined)
})
test('Верхняя полоса переключает инструменты и не даёт ложный удар при выходе', () => {
  const s = new Strike()
  s.move(0.03, 0.19, true, 0)
  assert.deepEqual(s.move(0.03, 0.17, false, 33), { tool: 0 })
  s.move(0.03, 0.19, true, 70)
  assert.equal(s.move(0.03, 0.38, true, 110), undefined)
  assert.equal(s.move(0.03, 0.5, true, 155), undefined)
  assert.equal(s.move(0.03, 0.6, true, 240), undefined)
  assert.equal(s.move(0.03, 0.75, true, 340), undefined)
  s.move(0.03, 0.69, true, 390)
  assert.equal(s.move(0.03, 0.78, true, 445)?.pad, 0)
})
test('Высоты и аккорды следуют тональности, бас ниже клавиш на две октавы', () => {
  const song = freshSong()
  assert.deepEqual(voicing(song, 6, 7), [48, 51, 55])
  assert.equal(caption(song, 6, 7), 'Cm')
  assert.equal(caption(song, 4, 7), 'C4')
  assert.equal(midi(song, 4, 7) - midi(song, 5, 7), 24)
  assert.equal(hz(69), 440)
  song.scale = 1
  assert.deepEqual(voicing(song, 6, 7), [48, 52, 55])
  song.root = 2
  assert.equal(caption(song, 6, 7), 'D')
})
test('Фрагменты сэмпла не зависят от октавы и лада. Срезы не выходят за границы', () => {
  const clip = {
    name: 'test',
    rate: 8000,
    samples: Float32Array.from({ length: 8000 }, (_, i) => Math.floor(i / 1000) + 1),
  }
  for (let j = 0; j < 8; j++) {
    for (const octave of [0, 1, 2])
      for (const scale of [0, 1, 2, 3]) assert.equal(padEvent(j + 4, 7, octave, scale, true).pitch, j)
    const data = slice(clip, j, 16000)
    assert.equal(data.length, 2000)
    assert.equal(data[500], j + 1)
    assert.equal(data.at(-1), 0)
  }
})
test('С нуля можно создать такты, изменить копию независимо, отменить удаление и начать заново', () => {
  Object.assign(globalThis, { window: globalThis, localStorage: { getItem: () => null, setItem: () => {} } })
  const c = new Composer()
  assert.ok(!occupied(c.snapshot.song.bars[0]))
  c.snapshot.song.bars[0][4][1] = { pitch: 9, velocity: 0.84 }
  c.insert(true)
  c.cell(4, 1, null)
  assert.equal(c.snapshot.song.bars[0][4][1]?.pitch, 9)
  assert.equal(c.snapshot.song.bars[1][4][1], null)
  c.clear(true)
  assert.equal(c.snapshot.song.bars.length, 1)
  c.undo()
  assert.equal(c.snapshot.song.bars.length, 2)
  c.newSong()
  assert.deepEqual(c.snapshot.song.bars, [emptyBar()])
  c.undo()
  assert.equal(c.snapshot.song.bars.length, 2)
  c.persist()
})
test('Повреждённая партитура отклоняется. Крайние ступени хроматики сохраняются', () => {
  const song = freshSong()
  assert.ok(validSong(song))
  song.bars[0][4][3] = { pitch: 31, velocity: 0.85 }
  assert.ok(validSong(JSON.parse(JSON.stringify(song))))
  song.bars[0][4][3]!.velocity = 2
  assert.ok(!validSong(song))
  assert.ok(!validSong({ ...freshSong(), bpm: 0 }))
})
test('Все восемь инструментов конечны, различимы и затухают до нуля', () => {
  const bank = new Bank(44100),
    s = freshSong()
  const lengths = new Set<number>()
  for (let i = 0; i < 8; i++) {
    const data = bank.get(s, i, 7)
    lengths.add(data.length)
    const peak = Math.max(...data.map(Math.abs))
    assert.ok(peak > 0.07 && peak < 1.2)
    assert.ok(Math.abs(data.at(-1)!) < 0.001)
    assert.equal(bank.get(s, i, 7), data)
  }
  assert.equal(lengths.size, 8)
})
test('Экспорт WAV нормализует пик и записывает длину и частоту дискретизации', async () => {
  const file = wav(Float32Array.of(0, 1.5, -1.5, 0), 44100)
  const bytes = new DataView(await file.arrayBuffer())
  assert.equal(file.size, 52)
  assert.equal(bytes.getUint32(24, true), 44100)
  assert.equal(bytes.getUint32(40, true), 8)
  assert.equal(bytes.getInt16(46, true), 31129)
})
test('Из верхней полосы можно выбрать бас, темп, скопировать такт и запустить всю последовательность', () => {
  const c = new Composer()
  c.tool(3)
  assert.equal(c.snapshot.lane, 5)
  c.tool(7)
  assert.equal(c.snapshot.arranging, true)
  c.tool(2)
  assert.equal(c.snapshot.song.bpm, 105)
  c.tool(6)
  assert.equal(c.snapshot.song.bars.length, 2)
  c.tool(3)
  assert.equal(c.snapshot.bar, 0)
  c.tool(7)
  assert.equal(c.snapshot.loop, false)
  c.tool(0)
  assert.equal(c.snapshot.arranging, false)
  c.persist()
})

function commandHand(closed: boolean, x = 0.08, y = 0.18, finger = 0): Voice {
  return {
    palm: { x: 1 - x, y },
    hand: [],
    fingers: { distances: [1, 1, 1, 1].with(finger, closed ? 0.12 : 1), curls: [0, 0, 0, 0] },
    hz: 440,
    color: 0.5,
    level: 0,
    open: !closed || finger !== 0,
  }
}
const spread = commandHand(false)
const contact = commandHand(true)
function beginHold(c: Composer, start = 0) {
  for (const t of [0, 60, 120]) c.update([spread, null], start + t)
  c.update([contact, null], start + 150)
}

for (const method of ['touch', 'bend', 'strike'] as const) {
  test(`Запись в режиме ${method} требует 650 мс. Повторный жест выключает её сразу`, () => {
    const c = new Composer()
    c.method(method)
    beginHold(c)
    assert.equal(c.snapshot.armed, false)
    assert.equal(c.recordHand, 0)
    for (let t = 215; t <= 475; t += 65) c.update([contact, null], t)
    assert.equal(c.recordProgress, 0.5)
    for (const t of [550, 650, 750, 799]) c.update([contact, null], t)
    assert.equal(c.snapshot.armed, false)
    assert.ok(c.recordProgress > 0.99)
    c.update([contact, null], 800)
    assert.equal(c.snapshot.armed, true)
    assert.equal(c.recordProgress, 0)
    assert.equal(c.recordHand, -1)
    c.update([contact, null], 850)
    assert.equal(c.snapshot.armed, true)
    c.update([spread, null], 900)
    c.update([contact, null], 950)
    assert.equal(c.snapshot.armed, false)
    assert.equal(c.snapshot.playing, false)
  })

  test(`Короткий жест, уход из зоны и потеря руки отменяют включение записи в режиме ${method}`, () => {
    for (const interruption of [spread, commandHand(true, 0.72), commandHand(true, 0.08, 0.5), null]) {
      const c = new Composer()
      c.method(method)
      beginHold(c)
      for (let t = 200; t <= 650; t += 50) c.update([contact, null], t)
      assert.ok(c.recordProgress > 0.7)
      c.update([interruption, null], 700)
      assert.equal(c.recordProgress, 0)
      for (let t = 750; t <= 1100; t += 50) c.update([contact, null], t)
      assert.equal(c.snapshot.armed, false)
      assert.equal(c.snapshot.playing, false)
      assert.ok(!occupied(c.snapshot.song.bars[0]))
    }
  })
}

test('Удержание для записи не переносится между руками и сбрасывается при остановке распознавания', () => {
  const c = new Composer()
  for (const t of [0, 60, 120]) c.update([spread, spread], t)
  for (let t = 150; t <= 650; t += 50) c.update([contact, spread], t)
  c.update([null, contact], 700)
  assert.equal(c.recordHand, 1)
  assert.equal(c.recordProgress, 0)
  c.update([null, contact], 790)
  c.update([null, contact], 880)
  assert.equal(c.snapshot.armed, false)
  assert.ok(c.recordProgress > 0)
  c.update([null, contact], 1400)
  assert.equal(c.recordHand, -1)
  assert.equal(c.snapshot.armed, false)
  beginHold(c, 1500)
  c.update([contact, null], 1710)
  assert.ok(c.recordProgress > 0)
  c.lost()
  assert.equal(c.recordProgress, 0)
})

test('Удержание не задерживает кнопки записи, смену инструмента и выход из «Тактов»', () => {
  const c = new Composer()
  beginHold(c)
  c.update([contact, null], 220)
  c.set({ armed: true })
  assert.ok(c.snapshot.armed)
  assert.equal(c.recordProgress, 0)
  c.tool(0)
  assert.ok(!c.snapshot.armed)
  for (let t = 270; t <= 920; t += 50) c.update([contact, null], t)
  assert.ok(!c.snapshot.armed)
  c.update([spread, null], 950)
  c.update([commandHand(true, 0.2, 0.18, 3), null], 1000)
  assert.equal(c.snapshot.lane, 5)
  c.tool(7)
  assert.ok(c.snapshot.arranging)
  for (let t = 1050; t <= 1350; t += 50) c.update([spread, null], t)
  c.update([contact, null], 1400)
  assert.ok(!c.snapshot.arranging)
  assert.equal(c.recordHand, -1)
  assert.ok(!c.snapshot.armed)
})

test('При потере обеих рук готовность к записи снимается. Возврат в кадр не меняет трек', () => {
  const c = new Composer()
  beginHold(c)
  for (let t = 200; t <= 850; t += 50) c.update([contact, null], t)
  assert.equal(c.controls[0], 'Жду удар')
  c.lost()
  c.update([spread, null], 1300)
  assert.equal(c.snapshot.armed, false)
  assert.equal(c.controls[0], 'Запись')
  assert.equal(c.snapshot.playing, false)
  assert.ok(!occupied(c.snapshot.song.bars[0]))
})

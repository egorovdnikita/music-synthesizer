import test from 'node:test'
import assert from 'node:assert/strict'
import { caption, emptyBar, freshSong, midi, padEvent, Strike, validSong, voicing } from '../src/score.ts'
import { Bank, hz, slice } from '../src/voices.ts'
import { Composer, occupied } from '../src/composer.ts'
import { wav } from '../src/render.ts'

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

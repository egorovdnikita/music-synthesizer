import assert from 'node:assert/strict'
import test from 'node:test'
import { padEvent, tracks } from '../src/score.ts'
import { commandSound, padSound, rhythmSounds, sounds } from '../src/soundColor.ts'

test('Цвет каждого пэда соответствует звучащей дорожке при смене инструмента', () => {
  assert.equal(new Set(sounds).size, tracks.length)
  for (let lane = 4; lane < tracks.length; lane++) {
    for (let pad = 0; pad < 12; pad++) {
      assert.equal(padSound(pad, lane), sounds[padEvent(pad, lane, 0, 0).lane])
    }
    assert.equal(commandSound(lane - 2, false, false, false), sounds[lane])
  }
  assert.deepEqual(rhythmSounds, sounds.slice(0, 4).reverse())
})

test('Ожидание первого удара отличается от записи и обычного воспроизведения', () => {
  assert.equal(commandSound(0, false, true, false), 'waiting')
  assert.equal(commandSound(0, false, true, true), 'record')
  assert.equal(commandSound(1, false, true, true), 'play')
  assert.equal(commandSound(1, false, false, false), 'play')
})

test('Управление тактами не наследует цвета записи и инструментов', () => {
  for (let i = 0; i < 8; i++) assert.equal(commandSound(i, true, true, false), undefined)
  assert.equal(commandSound(6, false, true, true), undefined)
  assert.equal(commandSound(7, false, true, true), undefined)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeHex, hsvHex, hexHsv, wheelPoint } from '../src/color-wheel.js'

test('color input accepts short and long RGB with an optional # and rejects other CSS', () => {
  assert.equal(normalizeHex(' #fCa '), '#ffccaa')
  assert.equal(normalizeHex('00C2fE'), '#00c2fe')
  for (const value of [
    null,
    '',
    [],
    '#',
    '#01',
    '0xabcdef',
    '####',
    'red',
    'abcd',
    '#abcdef99',
    'fff; color: red',
  ]) {
    assert.equal(normalizeHex(value), null)
    assert.equal(hexHsv(value), null)
  }
})

test('wheel coordinates match the clockwise gradient, clamping outside its rim', () => {
  const colors = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff']
  for (let i = 0; i < colors.length; ++i) {
    const radians = (i * Math.PI) / 3
    assert.deepEqual(hexHsv(colors[i]), [60 * i, 1, 1])
    assert.equal(hsvHex(...wheelPoint(2 * Math.cos(radians), 2 * Math.sin(radians)), 1), colors[i])
    assert.equal(hsvHex(i * 60 - 720, 1, 1), colors[i])
  }
  assert.deepEqual(wheelPoint(0, 0, 132), [132, 0])
  assert.deepEqual(wheelPoint(0.005, 0.005, 132, 0.01), [132, 0])
  assert.deepEqual(wheelPoint(0, 0.995, 132, 0.01), [90, 1])
  assert.deepEqual(wheelPoint(0, -0.5), [270, 0.5])
  assert.equal(hsvHex(0, 0.5, 1), '#ff8080')
  assert.equal(hsvHex(0, 0.5, 0.5), '#804040')
})

test('grey keeps hue and black keeps both picker coordinates', () => {
  const selected = [225, 0.6, 0.8]
  assert.deepEqual(hexHsv('#777', selected), [225, 0, 119 / 255])
  assert.deepEqual(hexHsv('#000', selected), [225, 0.6, 0])
  assert.equal(hsvHex(225, 0.6, 0), '#000000')
  assert.equal(hsvHex(225, 0, 1), '#ffffff')
})

test('RGB input round trips without losing low brightness or channel precision', () => {
  const samples = [0, 1, 2, 3, 23, 51, 96, 127, 128, 194, 220, 253, 254, 255]
  for (const r of samples)
    for (const g of samples)
      for (const b of samples) {
        const hex = '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')
        assert.equal(hsvHex(...hexHsv(hex)), hex)
      }
})

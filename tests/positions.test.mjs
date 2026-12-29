import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Positions } from '../src/positions.ts'

const geometry = { scale: 1.5, stride: 1200, gap: 12, count: 10 }
const file = 'data/章节.tex'
test('one wrapped source line can span two consecutive PDF pages', () => {
  const map = new Positions({
    [file]: [
      [30, 4, 20, 700, 300, 14],
      [30, 4, 20, 720, 300, 14],
      [30, 5, 20, 60, 300, 14],
      [30, 5, 20, 80, 300, 14],
    ],
  })
  assert.equal(map.caret(file, 30.2).page, 4)
  assert.equal(map.caret(file, 30.9).page, 5)
  for (const source of [30.125, 30.375, 30.625, 30.875]) {
    const y = map.fromSource(file, source, geometry)
    assert.deepEqual(map.fromPdf(y, geometry), { file, source })
  }
  assert.equal(map.fromPdf(1300, geometry), undefined)
  assert.equal(map.caret('missing.tex', 4), undefined)
})

test('a floating table never reverses scrolling but still follows the cursor', () => {
  const map = new Positions({
    [file]: [
      [435, 4, 20, 680, 300, 14],
      [439, 4, 20, 720, 300, 14],
      [442, 5, 20, 40, 300, 14],
      [439, 5, 20, 60, 300, 14],
      [439, 5, 20, 80, 300, 14],
      [445, 5, 20, 100, 300, 14],
    ],
  })
  assert.equal(map.caret(file, 442.55).y, 40)
  const values = Array.from({ length: 110 }, (_, i) => map.fromSource(file, 435 + i / 10, geometry))
  assert.deepEqual(
    values,
    [...values].sort((a, b) => a - b),
  )
  assert.ok(values.at(-1) > values[0])
  const sources = Array.from(
    { length: 110 },
    (_, i) => map.fromPdf(4 * geometry.stride + i * 2, geometry).source,
  )
  assert.deepEqual(
    sources,
    [...sources].sort((a, b) => a - b),
  )
})

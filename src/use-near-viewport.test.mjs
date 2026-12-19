import assert from 'node:assert/strict'
import test from 'node:test'
import { nearViewportMargin } from './use-near-viewport.ts'

test('卡片提前渲染的距离：手机宽度（单列）3000px，更宽的屏幕 1000px', () => {
  assert.equal(nearViewportMargin(375), 3000)
  assert.equal(nearViewportMargin(760), 3000)
  assert.equal(nearViewportMargin(761), 1000)
  assert.equal(nearViewportMargin(1440), 1000)
})

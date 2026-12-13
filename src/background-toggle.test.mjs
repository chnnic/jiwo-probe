import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backgroundState } from './background-toggle.ts'

test('没有背景图的主题不显示开关，也不挂任何类', () => {
  assert.deepEqual(backgroundState({ custom: false, builtin: false }, false), { available: false, customClass: false, offClass: false })
  assert.deepEqual(backgroundState({ custom: false, builtin: false }, true), { available: false, customClass: false, offClass: false })
})

test('自定义背景：打开时挂背景类，关掉后改挂关闭类', () => {
  assert.deepEqual(backgroundState({ custom: true, builtin: false }, false), { available: true, customClass: true, offClass: false })
  assert.deepEqual(backgroundState({ custom: true, builtin: false }, true), { available: true, customClass: false, offClass: true })
})

test('主题自带背景图（Glassmorphism）没配自定义背景时也能关', () => {
  assert.deepEqual(backgroundState({ custom: false, builtin: true }, false), { available: true, customClass: false, offClass: false })
  assert.deepEqual(backgroundState({ custom: false, builtin: true }, true), { available: true, customClass: false, offClass: true })
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement, Suspense } from 'react'
import { renderToString } from 'react-dom/server'
import { lazyTheme } from './lazy-theme.ts'

test('并发预载共用请求，主题就绪后首次渲染直接显示内容', async () => {
  let calls = 0
  const Theme = lazyTheme(async () => {
    calls++
    return { default: ({ name }) => createElement('div', null, name) }
  })
  await Promise.all([Theme.preload(), Theme.preload()])
  const html = renderToString(createElement(Suspense, { fallback: '加载中' }, createElement(Theme, { name: '测试主题' })))
  assert.match(html, /测试主题/)
  assert.doesNotMatch(html, /加载中/)
  assert.equal(calls, 1)
})

test('预载失败不保留失败的请求，后续加载可以重试', async () => {
  let calls = 0
  const Theme = lazyTheme(async () => {
    if (++calls === 1) throw new Error('网络异常')
    return { default: () => '就绪' }
  })
  await assert.rejects(Theme.preload(), /网络异常/)
  await Theme.preload()
  assert.equal(renderToString(createElement(Theme)), '就绪')
})

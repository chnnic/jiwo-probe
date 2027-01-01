import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// 打包实际的外观入口，覆盖浏览器偏好、主控数据刷新和跨主题切换。
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../use-probe.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm', define: { 'process.env.NODE_ENV': '"production"' },
})
const { applyAppearance, getActiveTheme, setStarTidePalette, setTheme } =
  await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)

function browser(t) {
  const storage = new Map()
  class Classes extends Set {
    contains(value) { return this.has(value) }
    remove(value) { this.delete(value) }
    toggle(value, force) { if (force) this.add(value); else this.delete(value) }
  }
  const root = { classList: new Classes(), dataset: {}, style: { removeProperty() {} } }
  const system = { matches: false }
  const globals = {
    document: { documentElement: root, body: { removeAttribute() {} } },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    window: { matchMedia: () => system },
  }
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else delete globalThis[key]
    })
  }
  return { classes: root.classList, storage, system }
}

const romance = ['theme-startide']
const spring = ['dark', 'st-spring', 'theme-startide']

test('星澜固定子午线浅色与新春绛夜，忽略系统、全局和旧版明暗选择', t => {
  const { classes, storage, system } = browser(t)
  storage.set('jiwo-startide-palette', 'unknown')
  for (const mode of ['auto', 'dark', 'light']) {
    storage.set('jiwo-startide-mode', mode)
    for (const dark of [true, false]) {
      system.matches = dark
      storage.set('mmwx-probe-dark-override', dark ? 'dark' : 'light')
      for (const suffix of ['', '-light', '-dark']) {
        applyAppearance({ theme: 'startide' + suffix, color_mode: 'dark' })
        assert.deepEqual([...classes].sort(), romance)
        applyAppearance({ theme: 'startide-2027' + suffix, color_mode: 'light' })
        assert.deepEqual([...classes].sort(), spring)
      }
    }
  }
})

test('星澜选中即切换，访客配色优先于主控，刷新和轮询后保留', t => {
  const { classes, storage, system } = browser(t)
  for (const [theme, choice, expected] of [['startide', 'spring2027', spring], ['startide-2027', 'meridian', romance]]) {
    applyAppearance({ theme })
    assert.equal(getActiveTheme(), 'startide')
    setStarTidePalette(choice)
    assert.equal(storage.get('jiwo-startide-palette'), choice)
    assert.equal(storage.has('jiwo-startide-mode'), false)
    assert.deepEqual([...classes].sort(), expected)
    classes.clear()
    applyAppearance()
    assert.deepEqual([...classes].sort(), expected)
    system.matches = !system.matches
    applyAppearance({ theme })
    assert.deepEqual([...classes].sort(), expected)
  }
})

test('切换独立子午线与星澜时各自保留外观，清除新春样式', t => {
  const { classes, storage } = browser(t)
  storage.set('jiwo-meridian-mode', 'dark')
  applyAppearance({ theme: 'startide' })
  assert.deepEqual([...classes].sort(), romance)
  setStarTidePalette('spring2027')
  setTheme('meridian')
  assert.deepEqual([...classes].sort(), ['dark', 'theme-meridian'])
  storage.set('jiwo-meridian-mode', 'light')
  applyAppearance()
  assert.deepEqual([...classes], ['theme-meridian'])
  setTheme(null)
  assert.deepEqual([...classes].sort(), spring)
  setStarTidePalette('meridian')
  assert.deepEqual([...classes].sort(), romance)
  assert.equal(storage.get('jiwo-meridian-mode'), 'light')
})

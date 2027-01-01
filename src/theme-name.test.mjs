import test from 'node:test'
import assert from 'node:assert/strict'
import { canonicalThemeOverride, cosmosMode, isBuiltinTheme, parseThemeName } from './theme-name.ts'

const themeNames = [
  'pixel', 'flat', 'anime', 'glass', 'sweet', 'meow', 'mono', 'lumina', 'luminaplus', 'premium',
  'ran', 'glassmorphism', 'emerald', 'lite', 'nezha', 'pane', 'pixel-room', 'cosmos', 'meridian', 'startide',
  'ran-night', 'ran-mist', 'ran-ember', 'ran-sakura', 'ran-lavender',
  'ran-tomcat', 'ran-teal', 'ran-midnight', 'ran-mint', 'ran-butter', 'ran-ji',
]
const mixedCase = name => [...name].map((letter, index) => index % 2 ? letter.toUpperCase() : letter).join('')

test('all built-in themes and Ran variants ignore case in controller names and saved selections', () => {
  for (const name of themeNames) {
    for (const input of [name, name.toUpperCase(), mixedCase(name), ` ${name.toUpperCase()} `]) {
      assert.equal(parseThemeName(input).theme, name, input)
      assert.equal(isBuiltinTheme(input), true, input)
      assert.equal(canonicalThemeOverride(input), name, input)
    }
  }
  assert.equal(canonicalThemeOverride(' MINI '), 'lite')
})

test('all existing color suffixes and legacy aliases ignore case without losing their modes', () => {
  for (const name of ['lumina-gold', 'lumina-platinum', 'premium-platinum', 'premium-light',
    'luminaplus-light', 'luminaplus-dark', 'glassmorphism-light', 'glassmorphism-dark',
    'lite-light', 'lite-dark', 'mini-light', 'mini-dark', 'nezha-light', 'nezha-dark', 'pane-light', 'pane-dark', 'sweet-light', 'sweet-dark', 'meow-light', 'meow-dark', 'mono-light', 'mono-dark', 'glass-light', 'glass-dark']) {
    const expected = parseThemeName(name)
    for (const input of [name.toUpperCase(), mixedCase(name), ` ${name.toUpperCase().replaceAll('-', '_')} `]) {
      assert.deepEqual(parseThemeName(input), expected, input)
    }
  }
  for (const name of ['My-Custom', 'ran-CUSTOM']) {
    assert.equal(parseThemeName(name).theme, name)
    assert.equal(canonicalThemeOverride(name), name)
    assert.equal(isBuiltinTheme(name), false)
  }
  assert.equal(isBuiltinTheme(undefined), false)
})

test('LuminaPlus is independent from Lumina and supports explicit light/dark', () => {
  for (const name of ['luminaplus', 'LuminaPlus', 'Lumina Plus']) assert.deepEqual(parseThemeName(name), { theme: 'luminaplus', gold: false, platinum: false })
  assert.deepEqual(parseThemeName('luminaplus-light'), { theme: 'luminaplus', gold: false, platinum: false, light: true })
  assert.deepEqual(parseThemeName('LuminaPlus_Dark'), { theme: 'luminaplus', gold: false, platinum: false, light: false })
  assert.equal(isBuiltinTheme('luminaplus'), true)
  assert.equal(parseThemeName('lumina').theme, 'lumina')
  assert.equal(parseThemeName('lumina-gold').gold, true)
})

test('luminaplus-paper is a palette of LuminaPlus, with case-insensitive controller and saved names', () => {
  const expected = { theme: 'luminaplus', gold: false, platinum: false, light: true, paper: true }
  for (const input of ['luminaplus-paper', 'LUMINAPLUS-PAPER', 'LuminaPlus_Paper', ' Lumina Plus Paper ']) {
    assert.deepEqual(parseThemeName(input), expected)
    assert.equal(isBuiltinTheme(input), true)
    assert.equal(canonicalThemeOverride(input), 'luminaplus-paper')
  }
  assert.equal(parseThemeName('lumina-paper').paper, undefined)
  assert.deepEqual(parseThemeName('luminaplus-paper-dark'), { theme: 'luminaplus', gold: false, platinum: false, light: false, paper: true })
  assert.equal(canonicalThemeOverride('LuminaPlus Paper Light'), 'luminaplus-paper-light')
  assert.equal(parseThemeName('luminaplus').paper, undefined)
})

test('luminaplus-mint 及 -light / -dark 是 LuminaPlus 的配色，名称不分大小写', () => {
  const cases = [
    ['luminaplus-mint', 'luminaplus-mint', { mint: true }],
    ['LuminaPlus_Mint', 'luminaplus-mint', { mint: true }],
    ['luminaplus-mint-light', 'luminaplus-mint-light', { light: true, mint: true }],
    [' Lumina Plus Mint Dark ', 'luminaplus-mint-dark', { light: false, mint: true }],
  ]
  for (const [input, canonical, flags] of cases) {
    assert.deepEqual(parseThemeName(input), { theme: 'luminaplus', gold: false, platinum: false, ...flags })
    assert.equal(isBuiltinTheme(input), true)
    assert.equal(canonicalThemeOverride(input), canonical)
  }
  assert.equal(parseThemeName('lumina-mint').mint, undefined)
  assert.equal(parseThemeName('ran-mint').theme, 'ran-mint', 'Ran 的 mint 变体不受影响')
})

test('Lite supports automatic, light and dark master names', () => {
  for (const name of ['lite', 'Lite', ' LITE ']) assert.deepEqual(parseThemeName(name), { theme: 'lite', gold: false, platinum: false })
  for (const name of ['lite-light', 'Lite Light', 'LITE_LIGHT']) assert.equal(parseThemeName(name).light, true)
  for (const name of ['lite-dark', 'Lite Dark', 'LITE_DARK']) assert.equal(parseThemeName(name).light, false)
  assert.equal(isBuiltinTheme('lite'), true)
})
test('old Mini master names and saved selections resolve to Lite', () => {
  for (const suffix of ['', '-light', '-dark']) assert.deepEqual(parseThemeName(`mini${suffix}`), parseThemeName(`lite${suffix}`))
  assert.equal(canonicalThemeOverride('mini'), 'lite')
  assert.equal(canonicalThemeOverride('lite'), 'lite')
  assert.equal(canonicalThemeOverride(null), null)
})
test('other themes and custom theme names remain unchanged', () => {
  assert.deepEqual(parseThemeName('Lumina-Gold'), { theme: 'lumina', gold: true, platinum: false })
  assert.deepEqual(parseThemeName('Premium Light'), { theme: 'premium', gold: false, platinum: true })
  assert.equal(parseThemeName('glassmorphism-dark').light, false)
  assert.equal(parseThemeName('My-Custom').theme, 'My-Custom')
  assert.equal(canonicalThemeOverride('lumina'), 'lumina')
})

test('nezha 及 -light / -dark：不带后缀跟随系统，后缀固定明暗', () => {
  assert.deepEqual(parseThemeName('nezha'), { theme: 'nezha', gold: false, platinum: false })
  assert.deepEqual(parseThemeName('Nezha-Light'), { theme: 'nezha', gold: false, platinum: false, light: true })
  assert.deepEqual(parseThemeName('NEZHA_DARK'), { theme: 'nezha', gold: false, platinum: false, light: false })
  assert.equal(isBuiltinTheme('Nezha'), true)
})

test('pane 及 -light / -dark：不带后缀跟随系统，后缀固定明暗', () => {
  assert.deepEqual(parseThemeName('pane'), { theme: 'pane', gold: false, platinum: false })
  assert.deepEqual(parseThemeName('Pane-Light'), { theme: 'pane', gold: false, platinum: false, light: true })
  assert.deepEqual(parseThemeName('PANE_DARK'), { theme: 'pane', gold: false, platinum: false, light: false })
})

test('sweet 及 -light / -dark：不带后缀按时间自动明暗，后缀固定明暗', () => {
  assert.deepEqual(parseThemeName('sweet'), { theme: 'sweet', gold: false, platinum: false })
  assert.deepEqual(parseThemeName('Sweet-Light'), { theme: 'sweet', gold: false, platinum: false, light: true })
  assert.deepEqual(parseThemeName('SWEET_DARK'), { theme: 'sweet', gold: false, platinum: false, light: false })
})

test('meow 及 -light / -dark：不带后缀按时间自动明暗，后缀固定明暗', () => {
  assert.deepEqual(parseThemeName('meow'), { theme: 'meow', gold: false, platinum: false })
  assert.deepEqual(parseThemeName('Meow-Light'), { theme: 'meow', gold: false, platinum: false, light: true })
  assert.deepEqual(parseThemeName('MEOW_DARK'), { theme: 'meow', gold: false, platinum: false, light: false })
})

test('mono 及 -light / -dark：素墨不带后缀按时间自动明暗，后缀固定明暗', () => {
  assert.deepEqual(parseThemeName('mono'), { theme: 'mono', gold: false, platinum: false })
  assert.deepEqual(parseThemeName('Mono-Light'), { theme: 'mono', gold: false, platinum: false, light: true })
  assert.deepEqual(parseThemeName('MONO_DARK'), { theme: 'mono', gold: false, platinum: false, light: false })
})

test('glass 及 -light / -dark：液态玻璃不带后缀按时间自动明暗，后缀固定明暗', () => {
  assert.deepEqual(parseThemeName('glass'), { theme: 'glass', gold: false, platinum: false })
  assert.deepEqual(parseThemeName('Glass-Light'), { theme: 'glass', gold: false, platinum: false, light: true })
  assert.deepEqual(parseThemeName('GLASS_DARK'), { theme: 'glass', gold: false, platinum: false, light: false })
})

test('pixel-room：喵星工坊只有一套深色配色，连字符、下划线、连写都认', () => {
  for (const input of ['pixel-room', 'Pixel_Room', 'PIXELROOM', ' pixel room ']) {
    assert.deepEqual(parseThemeName(input), { theme: 'pixel-room', gold: false, platinum: false }, input)
    assert.equal(isBuiltinTheme(input), true, input)
    assert.equal(canonicalThemeOverride(input), 'pixel-room', input)
  }
  // 旧的像素风主题不受影响
  assert.equal(parseThemeName('pixel').theme, 'pixel')
})

test('cosmos：访客选的明暗优先，主控带 -light / -dark 固定，只写 cosmos 是自动', () => {
  assert.equal(cosmosMode(null, undefined), 'auto')
  assert.equal(cosmosMode(null, parseThemeName('cosmos').light), 'auto')
  assert.equal(cosmosMode(null, parseThemeName('cosmos-dark').light), 'dark')
  assert.equal(cosmosMode(null, parseThemeName('cosmos-light').light), 'light')
  assert.equal(cosmosMode('dark', true), 'dark')
  assert.equal(cosmosMode('light', false), 'light')
  assert.equal(cosmosMode('auto', false), 'auto')
  assert.equal(cosmosMode('bogus', false), 'dark')
})

test('cosmos：深空星海不带后缀不指定明暗，-light / -dark 固定明暗，原主题全名 obsidian-cosmos 也认', () => {
  for (const input of ['cosmos-light', 'Cosmos_Light', 'obsidian-cosmos-light']) assert.deepEqual(parseThemeName(input), { theme: 'cosmos', gold: false, platinum: false, light: true }, input)
  for (const input of ['cosmos-dark', 'obsidian-cosmos-dark']) assert.deepEqual(parseThemeName(input), { theme: 'cosmos', gold: false, platinum: false, light: false }, input)
  for (const input of ['cosmos', 'Cosmos', 'obsidian-cosmos', 'Obsidian_Cosmos', 'OBSIDIANCOSMOS']) {
    assert.deepEqual(parseThemeName(input), { theme: 'cosmos', gold: false, platinum: false }, input)
    assert.equal(isBuiltinTheme(input), true, input)
    assert.equal(canonicalThemeOverride(input), 'cosmos', input)
  }
})

test('meridian：子午线不带后缀不指定明暗，-light / -romance 固定浅色，-dark / -umbrella 固定深色', () => {
  for (const input of ['meridian-light', 'Meridian_Light', 'meridian-romance']) assert.deepEqual(parseThemeName(input), { theme: 'meridian', gold: false, platinum: false, light: true }, input)
  for (const input of ['meridian-dark', 'meridian-umbrella', 'MERIDIANUMBRELLA']) assert.deepEqual(parseThemeName(input), { theme: 'meridian', gold: false, platinum: false, light: false }, input)
  for (const input of ['meridian', 'Meridian']) {
    assert.deepEqual(parseThemeName(input), { theme: 'meridian', gold: false, platinum: false }, input)
    assert.equal(canonicalThemeOverride(input), 'meridian', input)
  }
  assert.equal(isBuiltinTheme('meridian'), true)
  assert.equal(cosmosMode(null, parseThemeName('meridian').light), 'auto')
  assert.equal(cosmosMode(null, parseThemeName('meridian-umbrella').light), 'dark')
})

test('星澜兼容旧版明暗后缀，只有子午线和 2027 新春两种配色', () => {
  const base = { theme: 'startide', gold: false, platinum: false }
  for (const name of ['StarTide', 'StarTide-light', 'StarTide_Light', 'StarTide-dark', 'StarTide Dark']) {
    assert.deepEqual(parseThemeName(name), base, name)
  }
  for (const name of ['startide-2027', 'StarTide_2027_Light', 'STARTIDE 2027 DARK']) {
    assert.deepEqual(parseThemeName(name), { ...base, startidePalette: 'spring2027' }, name)
  }
  assert.equal(parseThemeName('startide-2027-custom').theme, 'startide-2027-custom')
})

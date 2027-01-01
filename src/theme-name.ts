/** 内置主题与 Ran 变体统一忽略大小写；未知自定义 CSS 类名保持原样。 */
const BUILTIN_THEMES = new Set([
  'pixel', 'flat', 'anime', 'glass', 'sweet', 'meow', 'mono', 'lumina', 'luminaplus', 'premium',
  'ran', 'glassmorphism', 'emerald', 'lite', 'mini', 'nezha', 'pane', 'pixel-room', 'cosmos', 'meridian', 'startide',
  'luminagold', 'luminaplatinum', 'premiumplatinum', 'premiumlight',
  'ran-night', 'ran-mist', 'ran-ember', 'ran-sakura', 'ran-lavender',
  'ran-tomcat', 'ran-teal', 'ran-midnight', 'ran-mint', 'ran-butter', 'ran-ji',
])

// LuminaPlus 的配色组合名（主控直接写这个名字即可指定配色）。luminaplus-paper 沿用旧行为固定浅色；
// Mint 不带明暗后缀时按北京时间自动切换浅 / 深；-light / -dark 后缀固定明暗。
const LUMINAPLUS_PALETTES: Record<string, { canonical: string; light?: boolean; paper?: boolean; mint?: boolean }> = {
  luminapluspaper: { canonical: 'luminaplus-paper', light: true, paper: true },
  luminapluspaperlight: { canonical: 'luminaplus-paper-light', light: true, paper: true },
  luminapluspaperdark: { canonical: 'luminaplus-paper-dark', light: false, paper: true },
  luminaplusmint: { canonical: 'luminaplus-mint', mint: true },
  luminaplusmintlight: { canonical: 'luminaplus-mint-light', light: true, mint: true },
  luminaplusmintdark: { canonical: 'luminaplus-mint-dark', light: false, mint: true },
}

export type StarTidePalette = 'meridian' | 'spring2027'

export function parseThemeName(raw: string): { theme: string; gold: boolean; platinum: boolean; light?: boolean; paper?: boolean; mint?: boolean; startidePalette?: StarTidePalette } {
  const lower = raw.toLowerCase().replace(/[\s_-]/g, '')
  if (lower === 'luminaplus') return { theme: 'luminaplus', gold: false, platinum: false }
  if (lower === 'luminapluslight') return { theme: 'luminaplus', gold: false, platinum: false, light: true }
  if (lower === 'luminaplusdark') return { theme: 'luminaplus', gold: false, platinum: false, light: false }
  const palette = LUMINAPLUS_PALETTES[lower]
  if (palette) {
    const { canonical: _canonical, ...flags } = palette
    return { theme: 'luminaplus', gold: false, platinum: false, ...flags }
  }
  if (lower === 'luminagold') return { theme: 'lumina', gold: true, platinum: false }
  if (lower === 'luminaplatinum') return { theme: 'lumina', gold: false, platinum: true }
  if (lower === 'premiumplatinum' || lower === 'premiumlight') return { theme: 'premium', gold: false, platinum: true }
  if (lower === 'glassmorphismlight') return { theme: 'glassmorphism', gold: false, platinum: false, light: true }
  if (lower === 'glassmorphismdark') return { theme: 'glassmorphism', gold: false, platinum: false, light: false }
  if (lower === 'glasslight') return { theme: 'glass', gold: false, platinum: false, light: true }
  if (lower === 'glassdark') return { theme: 'glass', gold: false, platinum: false, light: false }
  if (lower === 'meowlight') return { theme: 'meow', gold: false, platinum: false, light: true }
  if (lower === 'meowdark') return { theme: 'meow', gold: false, platinum: false, light: false }
  if (lower === 'monolight') return { theme: 'mono', gold: false, platinum: false, light: true }
  if (lower === 'monodark') return { theme: 'mono', gold: false, platinum: false, light: false }
  if (lower === 'sweetlight') return { theme: 'sweet', gold: false, platinum: false, light: true }
  if (lower === 'sweetdark') return { theme: 'sweet', gold: false, platinum: false, light: false }
  if (lower === 'nezhalight') return { theme: 'nezha', gold: false, platinum: false, light: true }
  if (lower === 'nezhadark') return { theme: 'nezha', gold: false, platinum: false, light: false }
  if (lower === 'panelight') return { theme: 'pane', gold: false, platinum: false, light: true }
  if (lower === 'panedark') return { theme: 'pane', gold: false, platinum: false, light: false }
  // 喵星工坊（主控 v0.6.6 的 pixel-room）：像素机房只有一套深色配色，没有明暗后缀
  if (lower === 'pixelroom') return { theme: 'pixel-room', gold: false, platinum: false }
  // 深空星海（移植自 DStatus 的 Obsidian Cosmos）：不带后缀是自动（跟随访客系统的明暗，见 cosmosMode），-light / -dark 固定明暗；也认原主题的全名 obsidian-cosmos
  if (lower === 'cosmos' || lower === 'obsidiancosmos') return { theme: 'cosmos', gold: false, platinum: false }
  if (lower === 'cosmoslight' || lower === 'obsidiancosmoslight') return { theme: 'cosmos', gold: false, platinum: false, light: true }
  if (lower === 'cosmosdark' || lower === 'obsidiancosmosdark') return { theme: 'cosmos', gold: false, platinum: false, light: false }
  // 子午线（界面参考 Meridian 的状态页）：不带后缀是自动（跟随访客系统的明暗），-light / -dark 固定明暗；
  // 也认它两套外观的名字：meridian-romance（浅色）、meridian-umbrella（深色）
  if (lower === 'meridian') return { theme: 'meridian', gold: false, platinum: false }
  if (lower === 'meridianlight' || lower === 'meridianromance') return { theme: 'meridian', gold: false, platinum: false, light: true }
  if (lower === 'meridiandark' || lower === 'meridianumbrella') return { theme: 'meridian', gold: false, platinum: false, light: false }
  // 星澜兼容主控旧名称，明暗由配色决定。
  if (lower === 'startide' || lower === 'startidelight' || lower === 'startidedark') {
    return { theme: 'startide', gold: false, platinum: false }
  }
  if (lower === 'startide2027' || lower === 'startide2027light' || lower === 'startide2027dark') {
    return { theme: 'startide', gold: false, platinum: false, startidePalette: 'spring2027' }
  }
  if (lower === 'lite' || lower === 'mini') return { theme: 'lite', gold: false, platinum: false }
  if (lower === 'litelight' || lower === 'minilight') return { theme: 'lite', gold: false, platinum: false, light: true }
  if (lower === 'litedark' || lower === 'minidark') return { theme: 'lite', gold: false, platinum: false, light: false }
  const name = raw.trim().toLowerCase()
  return { theme: isBuiltinTheme(name) ? name : raw, gold: false, platinum: false }
}

export function isBuiltinTheme(value?: string): boolean {
  if (typeof value !== 'string') return false
  const compact = value.toLowerCase().replace(/[\s_-]/g, '')
  // pixel-room 是唯一名字里带连字符的内置主题，pixel_room、PixelRoom 也认
  return compact in LUMINAPLUS_PALETTES || compact === 'pixelroom' || compact === 'obsidiancosmos' || BUILTIN_THEMES.has(value.trim().toLowerCase())
}

export function canonicalThemeOverride(value: string | null): string | null {
  if (value === null) return null
  const name = value.trim().toLowerCase()
  const palette = LUMINAPLUS_PALETTES[name.replace(/[\s_-]/g, '')]
  if (palette) return palette.canonical
  if (name.replace(/[\s_-]/g, '') === 'pixelroom') return 'pixel-room'
  if (name.replace(/[\s_-]/g, '') === 'obsidiancosmos') return 'cosmos'
  return name === 'mini' ? 'lite' : isBuiltinTheme(name) ? name : value
}

/**
 * 深空星海和子午线实际用哪种明暗：访客自己选的优先；没选时主控主题名带 -light / -dark 就固定，
 * 不带后缀是自动（跟随访客系统的浅色 / 深色）。
 */
export function cosmosMode(saved: string | null | undefined, light: boolean | undefined): 'light' | 'dark' | 'auto' {
  if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved
  if (light !== undefined) return light ? 'light' : 'dark'
  return 'auto'
}

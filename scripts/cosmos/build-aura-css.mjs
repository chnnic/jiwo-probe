// 从 Obsidian Cosmos 的样式表生成 src/cosmos/aura.css：
//   1. 全局规则（:root、html、body、a、button、滚动条、选中色等）收进 :root.theme-cosmos / .aura-app 之下，
//      换到别的主题后这份样式表还留在页面里，不能影响它们；
//   2. 去掉本主题没用到的类（上游有服务状态页、IP 信息、置顶等本站没有的页面），以及没人引用的关键帧。
// 用法：node scripts/cosmos/build-aura-css.mjs <上游仓库路径>
// 上游更新、或 src/cosmos 里的组件用到了新的上游类名时重新运行。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'

const upstream = process.argv[2]
if (!upstream) { console.error('用法：node scripts/cosmos/build-aura-css.mjs <上游仓库路径>'); process.exit(1) }
const here = path.dirname(fileURLToPath(import.meta.url))
const themeDir = path.resolve(here, '../../src/cosmos')
const source = fs.readFileSync(path.join(upstream, 'src/styles/aura.css'), 'utf8')

// 主题代码里出现过的上游类名
const PREFIXED = /\b((?:aura|cw|chart|ti|uptime)-[A-Za-z0-9_-]+)/g
const used = new Set()
for (const file of fs.readdirSync(themeDir)) {
  if (!/\.tsx?$/.test(file) || /\.test\./.test(file)) continue
  for (const match of fs.readFileSync(path.join(themeDir, file), 'utf8').matchAll(PREFIXED)) used.add(match[1])
}

const SCOPE = ':root.theme-cosmos'
/** 返回改写后的选择器；null 表示丢掉 */
function rewrite(selector) {
  const text = selector.trim()
  if (/#[A-Za-z]/.test(text)) return null
  for (const match of text.matchAll(/\.((?:aura|cw|chart|ti|uptime)-[A-Za-z0-9_-]+)/g)) if (!used.has(match[1])) return null
  if (/^::view-transition/.test(text) || /^html\[data-ds-nav/.test(text) || /\[data-compact-cards\]/.test(text) || /\[data-reveal/.test(text)) return null
  if (/^:root/.test(text)) return text.replace(/^:root/, SCOPE)
  if (text === 'html') return SCOPE
  if (text === 'body') return `${SCOPE} body`
  if (/^\[data-static-motion\]/.test(text)) return text.replace(/^\[data-static-motion\]/, `${SCOPE}[data-static-motion]`)
  if (/^::-webkit-scrollbar/.test(text)) return `${SCOPE}${text}, ${SCOPE} ${text}`
  if (/^::selection/.test(text)) return `${SCOPE} ${text}`
  if (/^\*/.test(text) || /^(a|button|input)$/.test(text)) return `:where(.aura-app) ${text}`
  if (/^\.(aura|cw)-/.test(text)) return text
  return `:where(${SCOPE}) ${text}`
}

const root = postcss.parse(source)
root.walkComments((comment) => { comment.remove() })
root.walkRules((rule) => {
  if (rule.parent.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return
  const selectors = rule.selectors.map(rewrite).filter(Boolean)
  if (!selectors.length) { rule.remove(); return }
  rule.selectors = selectors
})
// 没被引用的关键帧
const animations = new Set()
// 字体栈最前面放国旗字体（Windows 的 Chrome / Edge 自带的 emoji 字体没有国旗，见 src/flag-font.ts）
root.walkDecls(/^(font-family|--[\w-]*font[\w-]*)$/, (decl) => {
  if (decl.value.includes(',') && !/^(inherit|var\()/.test(decl.value.trim())) decl.value = `"Twemoji Country Flags", ${decl.value.trim()}`
})
root.walkDecls(/^animation(-name)?$/, (decl) => { for (const word of decl.value.split(/[\s,]+/)) animations.add(word) })
root.walkAtRules(/keyframes$/, (at) => { if (!animations.has(at.params.trim())) at.remove() })
// 裁空了的 @media / @container / @starting-style
for (let pass = 0; pass < 3; pass++) root.walkAtRules((at) => { if (!/keyframes$/.test(at.name) && at.nodes && at.nodes.length === 0) at.remove() })

const header = `/*
 * 深空星海主题的主样式表。由 scripts/cosmos/build-aura-css.mjs 从 Obsidian Cosmos 的 src/styles/aura.css 生成，不要手改：
 * 全局规则收进了 :root.theme-cosmos / .aura-app 之下，本站没用到的页面样式已去掉。本站自己加的样式在 cosmos-jiwo.css。
 * Obsidian Cosmos — MIT License, Copyright (c) 2026 Colex（许可证全文见 NOTICE.md）。
 */
`
const output = header + root.toString().replace(/\n{3,}/g, '\n\n').trimStart() + '\n'
fs.writeFileSync(path.join(themeDir, 'aura.css'), output)
console.log(`aura.css：${(source.length / 1024).toFixed(0)} KB → ${(output.length / 1024).toFixed(0)} KB，用到的上游类名 ${used.size} 个`)

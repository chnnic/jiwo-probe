// 喵星工坊服务器明细里的解锁检测。服务目录、分类和图标用本 fork 公共的 unlocks.ts / unlock-icons.ts
// （比上游多「交易所」一类和几个本站自带的图标），这里只按上游明细抽屉的调用方式包一层。
import { unlockBrandIcon } from '../unlock-icons.ts'
import { normalizeUnlocks, unlockCategories, unlockService, type UnlockCategory } from '../unlocks.ts'
import type { ProbeUnlock } from '../types.ts'

export type UnlockTone = 'ok' | 'partial' | 'bad' | 'banned' | 'muted'

const CATEGORY_EN: Record<UnlockCategory, string> = { streaming: 'Streaming', ai: 'AI', exchange: 'Exchanges', other: 'Other' }

export const UNLOCK_CATEGORIES = unlockCategories.map((category) => ({ key: category.key, zh: category.label, en: CATEGORY_EN[category.key] }))

export type UnlockServiceMeta = {
  key: string
  label: string
  /** 没有图标时显示的缩写 */
  short: string
  /** 打包内的 SVG 路径 */
  icon?: { path: string }
  /** 本站自带的位图或 SVG 文件 */
  image?: string
  category: UnlockCategory
  info?: boolean
}

export function unlockServiceMeta(key: string): UnlockServiceMeta {
  const service = unlockService(key)
  const icon = unlockBrandIcon(key)
  return {
    key,
    label: service.label,
    short: service.label.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || key.slice(0, 2).toUpperCase(),
    icon: icon && 'path' in icon ? { path: icon.path } : undefined,
    image: icon && 'src' in icon && !icon.mask ? icon.src : undefined,
    category: service.category,
    info: service.info,
  }
}

const STATUS_META: Record<string, { tone: UnlockTone; zh: string; en: string }> = {
  yes: { tone: 'ok', zh: '已解锁', en: 'Unlocked' },
  originals_only: { tone: 'partial', zh: '仅自制剧', en: 'Originals only' },
  no: { tone: 'bad', zh: '未解锁', en: 'Blocked' },
  banned: { tone: 'banned', zh: 'IP 被封禁', en: 'IP banned' },
  failed: { tone: 'muted', zh: '检测失败', en: 'Check failed' },
}

export function unlockStatusMeta(status: string) {
  return STATUS_META[status] ?? STATUS_META.failed
}

/** 信息型检测（地区、CDN、货币）成功时直接写结果，其余写状态，带地区时接在后面 */
export function unlockStatusText(item: ProbeUnlock, zh: boolean): string {
  if (unlockService(item.service).info && item.status === 'yes') return item.region || '—'
  const status = unlockStatusMeta(item.status)
  const label = zh ? status.zh : status.en
  return item.region ? `${label} · ${item.region}` : label
}

/** 按分类分组，组内顺序与其他主题的解锁面板一致 */
export function groupUnlocks(unlocks: unknown): Record<UnlockCategory, ProbeUnlock[]> {
  const out: Record<UnlockCategory, ProbeUnlock[]> = { streaming: [], ai: [], exchange: [], other: [] }
  for (const item of normalizeUnlocks(unlocks)) out[unlockService(item.service).category].push(item)
  return out
}

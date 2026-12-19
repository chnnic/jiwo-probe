import { useLayoutEffect, useRef, useState } from 'react'

// 提前这么多像素开始渲染，正常滚动时看不到占位卡。
const NEAR_VIEWPORT_MARGIN_PX = 1000
// 手机宽度下卡片排成单列，1000px 只够提前两张；手指一甩每秒能滑过十几张，占位卡会整屏闪过。
// 单列时提前量放大到 3000px（约六七张，和桌面多列时提前渲染的张数相当）。
const NARROW_VIEWPORT_MARGIN_PX = 3000
const NARROW_VIEWPORT_MAX_WIDTH = 760

/** 提前渲染的距离：窄屏（单列）时更大 */
export const nearViewportMargin = (viewportWidth: number) =>
  viewportWidth <= NARROW_VIEWPORT_MAX_WIDTH ? NARROW_VIEWPORT_MARGIN_PX : NEAR_VIEWPORT_MARGIN_PX

const watchers = new Map<Element, () => void>()
let observer: IntersectionObserver | undefined
let observerMargin = 0

function watch(element: Element, onNear: () => void): () => void {
  const margin = nearViewportMargin(window.innerWidth)
  if (!observer || observerMargin !== margin) {
    // 窗口宽度跨过了单列 / 多列的分界：按新的提前量重建，把还在等的元素接过来
    observer?.disconnect()
    observerMargin = margin
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) watchers.get(entry.target)?.()
      }
    }, { rootMargin: `${margin}px 0px` })
    for (const pending of watchers.keys()) observer.observe(pending)
  }
  watchers.set(element, onNear)
  observer.observe(element)
  return () => {
    watchers.delete(element)
    observer?.unobserve(element)
  }
}

/** 元素第一次接近视口后变为 true 并保持：内容一旦渲染就不再卸载，滚动回去不用重建。 */
export function useNearViewport<T extends Element>() {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  // 首屏在绘制前同步判断（IntersectionObserver 的回调要到下一帧），首屏卡片不会闪一下占位。
  useLayoutEffect(() => {
    const element = ref.current
    if (near || !element) return
    const rect = element.getBoundingClientRect()
    const margin = nearViewportMargin(window.innerWidth)
    if (rect.top < window.innerHeight + margin && rect.bottom > -margin) {
      setNear(true)
      return
    }
    return watch(element, () => setNear(true))
  }, [near])
  return [ref, near] as const
}

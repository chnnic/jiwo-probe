import { createElement, lazy, useState, type ComponentType } from 'react'

/** 预载完成时直接渲染，避免首次调用 React.lazy 又进入一次 Suspense。 */
export function lazyTheme<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | undefined
  let pending: ReturnType<typeof load> | undefined
  const preload = () => pending ??= load().then(module => {
    ready = module.default
    return module
  }).catch(error => {
    pending = undefined
    throw error
  })
  const Lazy = lazy(preload)
  function Theme(props: P) {
    // 已挂载的实例保持组件类型，避免后续推送刷新时重置页面状态。
    const [Page] = useState(() => ready ?? Lazy)
    return createElement(Page, props)
  }
  return Object.assign(Theme, { preload })
}

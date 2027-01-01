import { lazy } from 'react'
import { loadGlobeBase } from './meridian-geo'

// 仅在页面确实显示地球时启动，组件和底图同时下载，挂载后复用同一个请求。
export const LazyMeridianGlobe = lazy(() => {
  void loadGlobeBase().catch(() => {})
  return import('./MeridianGlobe')
})

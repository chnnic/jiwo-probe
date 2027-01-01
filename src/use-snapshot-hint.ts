import { useEffect, useState } from 'react'
import { isRecentSnapshot, RECENT_SNAPSHOT_HINT_DELAY_MS, SNAPSHOT_HINT_DELAY_MS } from './stale-data'

/**
 * 屏幕上是快照（不是实时数据）时，过一会儿才返回 true，让界面提示「正在显示 xx:xx 的数据」。
 * 计时从这份快照显示出来算起，不是按数据的年龄算（数据本来就是旧的）。
 * 本机的旧快照被 Worker 给的较新的那份顶替时换档并重新计时；实时数据到了立即回到 false。
 */
export function useSnapshotHint(fromSnapshot: boolean | undefined, updatedAt: number | undefined): boolean {
  const [shown, setShown] = useState(false)
  const recent = fromSnapshot && updatedAt !== undefined ? isRecentSnapshot(Date.now() - updatedAt) : undefined
  useEffect(() => {
    setShown(false)
    if (recent === undefined) return
    const timer = window.setTimeout(() => setShown(true), recent ? RECENT_SNAPSHOT_HINT_DELAY_MS : SNAPSHOT_HINT_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [recent])
  // 实时数据到的那一次渲染里 shown 还没被上面的 effect 清掉，这里直接按当前状态判断，免得提示条多闪一帧
  return shown && recent !== undefined
}

// 页面打开期间攒下的实时数据：全站上下行合计的走势、状态变化事件。放在模块里，切换视图或重新挂载都不丢。
// 主控公开接口只给当前值，没有全站合计的历史，所以这张图从打开页面那一刻开始画。
import type { ProbeServer } from '../types'
import { diffEvents, initialEvents, mergeEvents, type PaneEvent } from './pane-model'

export interface PaneSample { at: number; up: number; down: number }

const MAX_SAMPLES = 240
let samples: PaneSample[] = []
let events: PaneEvent[] = []
let lastServers: ProbeServer[] | undefined

/**
 * 记一帧。同一份 servers 只记一次（渲染里调用，严格模式下重复渲染不会多记）。
 * 回访时先显示的旧快照不记：网速是清零的，状态也可能早就变了。
 */
export function recordPaneFrame(servers: ProbeServer[], live: boolean, now = Date.now()): { samples: PaneSample[]; events: PaneEvent[] } {
  if (live && servers !== lastServers && servers.length) {
    events = lastServers ? mergeEvents(events, diffEvents(lastServers, servers, now)) : initialEvents(servers, now)
    lastServers = servers
    let up = 0, down = 0
    for (const server of servers) { if (server.online) { up += server.upload_speed || 0; down += server.download_speed || 0 } }
    samples = [...samples.slice(-(MAX_SAMPLES - 1)), { at: now, up, down }]
  }
  return { samples, events }
}

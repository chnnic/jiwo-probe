// 子午线主题的转发链页：数据和判断规则用各主题共用的转发链视图（ForwardOverview），
// 配色、面板、按钮在 meridian.css 里换成这套主题的样子；这里它单独占一页，所以始终展开。
import type { ProbePayload } from '../types'
import { ForwardOverview } from '../deferred'
import { forwardSummary } from '../forward-model'
import { Figure, SectionHead } from './meridian-ui'

export default function MeridianForward({ data }: { data: ProbePayload }) {
  const chains = data.forward || []
  const probed = new Set((data.servers || []).flatMap((server) => server.name ? [server.name] : []))
  const summary = forwardSummary(chains, probed.size ? probed : undefined)
  const degraded = summary.warn + summary.down
  return <main className="md-main md-page md-forward-page">
    <SectionHead no="01" title="转发链" aside="拓扑、延迟与流量" />
    <div className="md-stats md-stats-top">
      <div><span>转发链</span><Figure value={String(summary.total)} className="is-mid" /><small>条</small></div>
      <div><span>正常</span><Figure value={String(summary.ok)} className="is-mid is-ok" /><small>各跳都通</small></div>
      <div><span>需关注</span><Figure value={String(degraded)} className={`is-mid ${summary.down > 0 ? 'is-bad' : degraded > 0 ? 'is-warn' : ''}`} /><small>偏慢 {summary.warn} · 异常 {summary.down}</small></div>
    </div>
    <ForwardOverview data={data} alwaysOpen />
  </main>
}

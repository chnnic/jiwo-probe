// 深空星海主题的转发链页：数据和判断规则用各主题共用的转发链视图（ForwardOverview），
// 配色、面板、按钮在 cosmos-jiwo.css 里换成这套主题的样子；这里它单独占一页，所以始终展开。
import { Network } from 'lucide-react'
import type { ProbePayload } from '../types'
import { ForwardOverview } from '../deferred'
import { forwardSummary } from '../forward-model'
import { usePageReveal } from './cosmos-ui'

export default function CosmosForward({ data, reveal }: { data: ProbePayload; reveal: boolean }) {
  const revealClass = usePageReveal(reveal)
  const chains = data.forward || []
  const probed = new Set((data.servers || []).flatMap((server) => server.name ? [server.name] : []))
  const summary = forwardSummary(chains, probed.size ? probed : undefined)
  return <main className={`aura-main cz-forward-page ${revealClass}`}>
    <section className="cw-hero cz-forward-hero" aria-label="转发链概览">
      <div className="cw-hero-inner">
        <div className="cw-eyebrow">
          <span className="cw-eyebrow-num">01</span><span className="cw-eyebrow-lbl">RELAY CHAINS</span><span className="cw-eyebrow-rule" aria-hidden="true" />
          <span className="cw-eyebrow-site"><Network size={12} aria-hidden="true" /> 转发链拓扑与延迟</span>
        </div>
        <div className="cw-metrics-strip no-wave">
          <div className="cw-m-col"><div className="cw-m-k">CHAINS</div><div className="cw-m-v">{summary.total}</div><div className="cw-m-sub">条转发链</div></div>
          <div className="cw-m-col"><div className="cw-m-k">HEALTHY</div><div className="cw-m-v tone-good">{summary.ok}</div><div className="cw-m-sub">正常</div></div>
          <div className="cw-m-col"><div className="cw-m-k">DEGRADED</div><div className={`cw-m-v ${summary.warn + summary.down > 0 ? summary.down > 0 ? 'tone-bad' : 'tone-warn' : ''}`}>{summary.warn + summary.down}</div><div className="cw-m-sub">偏慢 {summary.warn} · 异常 {summary.down}</div></div>
        </div>
      </div>
    </section>
    <ForwardOverview data={data} alwaysOpen />
  </main>
}

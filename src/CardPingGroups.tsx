import { useMemo, useState } from 'react'
import { ChevronDown, Clock, RotateCcw, Unplug } from 'lucide-react'
import type { ProbeBucket, ProbePingSeries } from './types'
import { useProbe } from './use-probe'
import { hasIpv6Targets, ipv6Counterpart, MAX_CONTROLLER_PING_TARGETS, pingTargetOptions, resolvePingGroups } from './ping-groups'
import { setPingFamily, usePingFamily } from './ping-family'
import { LuminaHealthBars, luminaHeatColor } from './components/LuminaHealthBars'
import { TrendDialog } from './deferred'
import './card-ping-groups.css'

type Variant = 'classic' | 'lumina' | 'gm' | 'emerald' | 'probe' | 'premium' | 'columns'
type Mode = 'latency' | 'loss'

function readSelections(key: string): Array<string | null> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || 'null')
    return Array.isArray(value) ? value.slice(0, MAX_CONTROLLER_PING_TARGETS).map(item => typeof item === 'string' ? item : null) : []
  } catch { return [] }
}

function barLevel(variant: Variant, kind: Mode, value: number, bucket?: ProbeBucket): string {
  // 经典卡片照主控探针页：整桶没数据为灰，只有延迟没回（超时）为红
  if ((variant === 'probe' || variant === 'premium' || variant === 'columns') && kind === 'latency' && bucket && bucket.ms < 0 && bucket.loss >= 0) return 'bad'
  if (!Number.isFinite(value) || value < 0) return variant === 'emerald' ? 'empty' : 'none'
  if (variant === 'emerald') {
    return kind === 'latency'
      ? value > 240 ? 'bad' : value > 180 ? 'warn' : value > 60 ? 'fair' : 'good'
      : value > 9 ? 'bad' : value > 6 ? 'warn' : value > 1 ? 'fair' : 'good'
  }
  if (kind === 'loss') return value >= 20 ? 'bad' : value > 0 ? 'warn' : 'good'
  // 黑金卡片的延迟档位沿用 Premium 转发页（forwardLatencyClass）：160ms 起算偏高
  if (variant === 'premium') return value >= 160 ? 'warn' : 'good'
  return variant === 'gm' ? value >= 200 ? 'bad' : value >= 100 ? 'warn' : 'good' : value >= 200 ? 'warn' : 'good'
}

function luminaValueColor(kind: Mode, value: number): string {
  const root = document.documentElement
  if (root.classList.contains('gold')) return '#f2d28b'
  if (root.classList.contains('platinum')) return luminaHeatColor(kind, value)
  const level = kind === 'latency' ? value < 60 ? 'success' : value < 120 ? 'warning' : 'error' : value < 1 ? 'success' : value < 5 ? 'warning' : 'error'
  return `var(--status-${level})`
}

function Bars({ variant, kind, buckets }: { variant: Variant; kind: Mode; buckets: ProbeBucket[] }) {
  if (variant === 'lumina') return <LuminaHealthBars buckets={buckets} kind={kind} />
  const recent = buckets.slice(-12)
  const padded = [...Array.from({ length: 12 - recent.length }, () => ({ ms: -1, loss: -1 })), ...recent]
  return <span className="card-ping-bars" aria-hidden="true">
    {padded.map((bucket, index) => {
      const value = kind === 'latency' ? bucket.ms : bucket.loss
      return <i key={index} className={`is-${barLevel(variant, kind, value, bucket)}`} title={value < 0 ? '无数据' : kind === 'latency' ? `${value.toFixed(0)} ms` : `${value.toFixed(1)}%`} />
    })}
  </span>
}

type CardPingProps = {
  ping?: ProbePingSeries[]
  serverIndex: number
  serverName?: string
  /** Lite 紧凑卡片只显示全目标平均，不覆盖其他视图的已保存选择。 */
  averageOnly?: boolean
}

/** 目标解析、选择记忆和 v4/v6 联动共用一份逻辑。各主题自行绘制指标。 */
export function useCardPingControls({ ping = [], serverIndex, serverName, averageOnly = false }: CardPingProps) {
  const { pingGroups: config } = useProbe()
  const options = useMemo(() => pingTargetOptions(ping), [ping])
  // 服务器改名或后台默认设置变化后不沿用旧选择；不同主题共用同一卡片选择。
  const storageKey = `jiwo-ping-groups-v1:${JSON.stringify([serverName || `#${serverIndex}`, config])}`
  const saved = useMemo(() => readSelections(storageKey), [storageKey])
  const [edited, setEdited] = useState<{ key: string; values: Array<string | null> }>()
  const overrides = edited?.key === storageKey ? edited.values : saved
  const groups = useMemo(() => averageOnly
    ? [{ requested: '__avg__', target: options.find(option => option.key === '__avg__' && option.series), fallback: false }]
    : resolvePingGroups(options, config, overrides), [options, config, overrides, averageOnly])
  // v4 / v6：这台服务器有 IPv6 目标才出现按钮；切到 v6 后每组换成对应探测点的 IPv6 目标（见 ipv6Counterpart），所有卡片共用一个选择
  const family = usePingFamily()
  const canV6 = useMemo(() => hasIpv6Targets(options), [options])
  const v6 = canV6 && family === 'v6'
  const shown = useMemo(() => groups.map(group => {
    if (!v6 || !group.target) return { ...group, label: group.target?.label }
    const swap = ipv6Counterpart(group.target, options)
    // target 要显式写：这台服务器没探对应的 IPv6 目标时是 undefined，不能留着 v4 的
    return { ...group, target: swap.target, label: swap.label }
  }), [groups, options, v6])
  const update = (values: Array<string | null>) => {
    setEdited({ key: storageKey, values })
    try {
      if (values.some(Boolean)) localStorage.setItem(storageKey, JSON.stringify(values))
      else localStorage.removeItem(storageKey)
    } catch { /* 隐私模式仍允许本次会话选择。 */ }
  }
  const name = serverName || `服务器 ${serverIndex + 1}`
  const selectFor = (group: (typeof groups)[number], index: number) => {
    const targetKey = group.target?.key || ''
    return <select aria-label={`${name} 第 ${index + 1} 组测试目标`} value={targetKey}
      title={group.fallback ? `${options.find(option => option.key === group.requested)?.label || group.requested || '默认目标'} 未命中，使用 ${group.target?.label}` : group.target?.label || '没有可用的默认或国际备用目标'}
      onClick={event => event.stopPropagation()}
      onChange={event => {
        const next = Array.from({ length: groups.length }, (_, slot) => overrides[slot] ?? null)
        next[index] = event.target.value
        update(next)
      }}>
      {!targetKey && <option value="" disabled>未配置</option>}
      {options.map(option => <option key={option.key} value={option.key}
        disabled={!option.series || groups.some((other, slot) => slot !== index && other.target?.key === option.key)}>{option.label}{!option.series ? '（无目标）' : ''}</option>)}
    </select>
  }
  const familySwitch = canV6 && <span className="card-ping-family" role="group" aria-label={`${name} IPv4 / IPv6 延迟`}
    onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    {(['v4', 'v6'] as const).map(item => <button type="button" key={item} className={family === item ? 'active' : undefined} aria-pressed={family === item}
      title={item === 'v6' ? '看各探测点的 IPv6 延迟（所有开了 IPv6 的服务器一起切换）' : '看 IPv4 延迟'}
      onClick={event => { event.stopPropagation(); setPingFamily(item) }}>{item}</button>)}
  </span>
  // v6 下目标由 v4 的选择推出来，不给下拉；要换探测点先切回 v4
  const targetLabel = (group: (typeof shown)[number], index: number) => v6
    ? <span className="card-ping-static" title={group.label}>{group.label || '未配置'}</span>
    : selectFor(group, index)
  return { groups, shown, name, v6, familySwitch, targetLabel, overrides, update }
}

/** 各主题首页卡片的延迟组（Ran 不接入）。仅复用快照，不新增轮询。 */
export function CardPingGroups({ ping = [], serverIndex, serverName, variant, averageOnly = false }: CardPingProps & { variant: Variant }) {
  const { groups, shown, name, v6, familySwitch, targetLabel, overrides, update } = useCardPingControls({ ping, serverIndex, serverName, averageOnly })
  const [trend, setTrend] = useState<{ key: string; label: string; mode: Mode } | null>(null)
  const valueText = (kind: Mode, value: number | undefined, available: boolean) => {
    const valid = value !== undefined && Number.isFinite(value) && value >= 0
    return !available ? '—' : !valid ? kind === 'latency' ? '超时' : '—' : kind === 'latency' ? `${value.toFixed(0)} ms` : `${value.toFixed(1)} %`
  }
  // 黑金卡片（照主控内置探针的高级主题）：左右两栏，左栏各组延迟、右栏各组丢包，每组一行「目标 · 数值」加一条色块条。
  // 不拦点击、不弹趋势窗：点这一块和点卡片别处一样打开详情抽屉（抽屉里有延迟历史），只有换目标的下拉和恢复按钮自己处理
  // columns（LuminaPlus 列表行）是同一个排法，但整行不可点，所以点色块条弹趋势窗；外观由用它的主题自己写
  if (variant === 'premium' || variant === 'columns') {
    const clickable = variant === 'columns'
    return <div className={`card-ping-groups card-ping-${variant}`} data-group-count={groups.length}>
      {(['latency', 'loss'] as const).map(kind => <div className="card-ping-column" key={kind}>
        <div className="card-ping-column-head">
          <b>{kind === 'latency' ? '延迟' : '丢包'}</b>
          {kind === 'latency' && familySwitch}
          {kind === 'loss' && !averageOnly && overrides.some(Boolean) && <button type="button" className="card-ping-reset" title="恢复后台默认目标" aria-label={`${name} 恢复后台默认目标`}
            onClick={event => { event.stopPropagation(); update([]) }} onKeyDown={event => event.stopPropagation()}><RotateCcw size={11} /></button>}
          <small>近 1 小时</small>
        </div>
        {shown.map((group, index) => {
          const current = group.target?.series
          const value = kind === 'latency' ? current?.current_ms : current?.loss_pct
          const valid = value !== undefined && Number.isFinite(value) && value >= 0
          const level = !current ? undefined : !valid ? kind === 'latency' ? 'bad' : undefined
            : kind === 'latency' ? value >= 300 ? 'warn' : undefined : value >= 20 ? 'bad' : value > 0 ? 'warn' : undefined
          return <div key={index} className={`card-ping-metric${!current ? ' is-unavailable' : ''}`} data-target={group.target?.key || ''} data-fallback={group.fallback}>
            <div className="card-ping-head">
              {kind === 'latency' && !averageOnly
                ? <span className="card-ping-selector" onKeyDown={event => event.stopPropagation()}>{targetLabel(group, index)}</span>
                : <span title={group.label}>{averageOnly ? v6 ? 'IPv6' : '平均' : group.label?.replace(/(.)延迟$/, '$1') || '未配置'}</span>}
              <strong data-level={level}>{valueText(kind, value, !!current).replace(' %', '%')}</strong>
            </div>
            {clickable ? <button type="button" className="card-ping-trend" disabled={!current}
              title={kind === 'latency' ? '点击查看延迟趋势' : '点击查看丢包率趋势'}
              aria-label={`${name} 第 ${index + 1} 组 ${group.target?.label || '未配置'} ${kind === 'latency' ? '延迟' : '丢包率'}趋势`}
              onClick={() => group.target && setTrend({ key: group.target.key, label: group.target.label, mode: kind })}>
              <Bars variant={variant} kind={kind} buckets={current?.buckets || []} />
            </button> : <Bars variant={variant} kind={kind} buckets={current?.buckets || []} />}
          </div>
        })}
      </div>)}
      {clickable && trend && <TrendDialog serverIndex={serverIndex} initial={ping} targetKey={trend.key} cardTarget={trend.key} title={trend.label} mode={trend.mode} close={() => setTrend(null)} />}
    </div>
  }
  // 经典卡片（照主控 v0.6.1-beta.3 探针页）：每组一行「目标 · 延迟 · 丢包」，下面并排延迟条与丢包条
  if (variant === 'probe') {
    return <div className="card-ping-groups card-ping-probe" data-group-count={groups.length}
      onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      {shown.map((group, index) => {
        const current = group.target?.series
        const targetKey = group.target?.key || ''
        const open = (mode: Mode) => group.target && setTrend({ key: targetKey, label: group.target.label, mode })
        const loss = current?.loss_pct
        return <section className="card-ping-group" key={index} aria-label={`${name} 第 ${index + 1} 组延迟与丢包`} data-target={targetKey} data-fallback={group.fallback}>
          {/* 表头与下面两条色块条同一套两列：两列都是左标签右数值：延迟值在延迟条末端上方，丢包率数值在丢包条末端上方 */}
          <div className="card-ping-row">
            <div className="card-ping-row-main">
              <span className="card-ping-selector"><Clock size={13} aria-hidden="true" />{averageOnly ? <span>{v6 ? 'IPv6 延迟' : '平均延迟'}</span> : targetLabel(group, index)}</span>
              <strong>{valueText('latency', current?.current_ms, !!current)}</strong>
            </div>
            <div className="card-ping-row-side">
              {!averageOnly && index === 0 && overrides.some(Boolean) && <button type="button" className="card-ping-reset" title="恢复后台默认目标" aria-label={`${name} 恢复后台默认目标`} onClick={event => { event.stopPropagation(); update([]) }}><RotateCcw size={11} /></button>}
              <span className={`card-ping-loss${loss !== undefined && loss > 0 ? ' warning' : ''}`}><span><Unplug size={13} aria-hidden="true" />丢包率</span>{index === 0 && familySwitch}<strong>{valueText('loss', loss, !!current)}</strong></span>
            </div>
          </div>
          <div className="card-ping-bar-pair">
            {(['latency', 'loss'] as const).map(kind => <button type="button" key={kind} className="card-ping-trend" disabled={!current}
              title={kind === 'latency' ? '点击查看延迟趋势' : '点击查看丢包率趋势'}
              aria-label={`${name} 第 ${index + 1} 组 ${group.target?.label || '未配置'} ${kind === 'latency' ? '延迟' : '丢包率'}趋势`}
              onClick={event => { event.stopPropagation(); open(kind) }}>
              <Bars variant={variant} kind={kind} buckets={current?.buckets || []} />
            </button>)}
          </div>
        </section>
      })}
      {trend && <TrendDialog serverIndex={serverIndex} initial={ping} targetKey={trend.key} cardTarget={trend.key} title={trend.label} mode={trend.mode} close={() => setTrend(null)} />}
    </div>
  }
  return <div className={`card-ping-groups card-ping-${variant}`} data-group-count={groups.length}
    onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    {shown.map((group, index) => {
      const current = group.target?.series
      const targetKey = group.target?.key || ''
      return <section className="card-ping-group" key={index} aria-label={`${name} 第 ${index + 1} 组延迟与丢包`} data-target={targetKey} data-fallback={group.fallback}>
        <div className="card-ping-metrics">
          {(['latency', 'loss'] as const).map(kind => {
            const value = kind === 'latency' ? current?.current_ms : current?.loss_pct
            const valid = value !== undefined && Number.isFinite(value) && value >= 0
            const text = valueText(kind, value, !!current).replace(' %', '%')
            const label = kind === 'latency' ? '延迟' : '丢包率'
            const openTrend = () => group.target && setTrend({ key: targetKey, label: group.target.label, mode: kind })
            return <div key={kind} className={`card-ping-metric${!current ? ' is-unavailable' : ''}`} onClick={openTrend}>
              <div className="card-ping-head">
                {kind === 'latency' ? averageOnly ? <span>{v6 ? 'IPv6 延迟' : '平均延迟'}</span> : <span className="card-ping-selector">
                  {targetLabel(group, index)}
                  {!v6 && <ChevronDown size={10} aria-hidden="true" />}
                </span> : <span>
                  {!averageOnly && index === 0 && overrides.some(Boolean)
                    ? <button type="button" className="card-ping-reset" title="恢复后台默认目标" aria-label={`${name} 恢复后台默认目标`} onClick={event => { event.stopPropagation(); update([]) }}><RotateCcw size={11} /></button>
                    : <Unplug size={11} />}
                  丢包率
                </span>}
                {/* 按钮放在丢包格：延迟格在手机宽度下放不下探测点名称加按钮，丢包格的标签短、有空位 */}
                {kind === 'loss' && index === 0 && familySwitch}
                <strong className={kind === 'loss' && valid && value > 0 ? 'warning' : undefined} style={variant === 'lumina' && valid ? { color: luminaValueColor(kind, value) } : undefined}>{text}</strong>
              </div>
              <button type="button" className="card-ping-trend" disabled={!current}
                aria-label={`${name} 第 ${index + 1} 组 ${group.target?.label || '未配置'} ${label}趋势`}
                onClick={event => { event.stopPropagation(); openTrend() }}>
                <Bars variant={variant} kind={kind} buckets={current?.buckets || []} />
              </button>
            </div>
          })}
        </div>
      </section>
    })}
    {trend && <TrendDialog serverIndex={serverIndex} initial={ping} targetKey={trend.key} cardTarget={trend.key} title={trend.label} mode={trend.mode} close={() => setTrend(null)} />}
  </div>
}

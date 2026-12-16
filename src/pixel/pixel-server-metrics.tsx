import { useState, type ReactNode } from 'react'
import {
  CalendarClock,
  ChartNoAxesColumn,
  Cpu,
  Network,
  Server,
  Wallet,
} from 'lucide-react'
import {
  ConnSparkline as ProbeConnSparkline,
  ResourceSparkline as ProbeResourceSparkline,
} from './pixel-sparkline'
import { ProviderLogo } from '../ProviderLogo'
import { resourcePercentage } from './pixel-overview'
import { formatCapacity, formatSize } from './pixel-overview'
import {
  effectiveProbeRange,
  probeRangeBucketSec,
  probeRangeOptions,
  type ProbeRange,
} from '../probe-ranges'
import {
  connHistoryFromSeries,
  probeRangeBucketCount,
  resourceHistoryFromSeries,
} from './pixel-series'
import {
  bootTraffic,
  dailyTrafficRows as dailyTrafficForRange,
  hasTrafficPeriod as hasBillingPeriod,
  trafficRuleLabel,
  trafficUsageLabel,
  type TrafficRange as ProbeTrafficRange,
} from '../traffic-display'
import type { ProbeServer } from '../types'
import { formatTrafficCompact } from './format'
import { billingTrafficUsed } from './format'
import { checkedTime, renewalText, uptimeText } from './pixel-detail-data'
import { usePixelHistory } from './pixel-probe-history'

type ServerProps = { server: ProbeServer; zh: boolean }

function Info({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className='pd-info'>
      {rows.map(
        ([name, value]) =>
          value != null &&
          value !== '' &&
          value !== false && (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          )
      )}
    </dl>
  )
}

function capacity(used?: number, total?: number) {
  if (used != null && total) return formatCapacity(used, total)
  if (total) return '— / ' + formatSize(total)
  if (used != null) return formatSize(used) + ' / —'
}

export function ResourcePanel({
  server,
  zh,
  index,
  historyDays,
}: ServerProps & { index: number; historyDays?: number }) {
  const [picked, setPicked] = useState<ProbeRange>('1h')
  const [openedAt] = useState(() => Math.floor(Date.now() / 1000))
  const ranges = probeRangeOptions(historyDays)
  const range = effectiveProbeRange(picked, ranges)
  const resources = [
    ['CPU', server.cpu_pct, undefined, 'var(--res-cpu)'],
    [
      zh ? '内存' : 'Memory',
      resourcePercentage(server.mem_used, server.mem_total),
      capacity(server.mem_used, server.mem_total),
      'var(--res-mem)',
    ],
    [
      zh ? '硬盘' : 'Disk',
      resourcePercentage(server.disk_used, server.disk_total),
      capacity(server.disk_used, server.disk_total),
      'var(--res-disk)',
    ],
  ] as const
  const hasUsage = resources.some(([, value]) => value != null)
  const localConnections = range === '1h' ? server.conn_history : undefined
  const { data, loading } = usePixelHistory(
    index,
    range,
    hasUsage || (!!server.conn_history && !localConnections)
  )
  const grid = [
    data?.generated_at ?? openedAt,
    data?.bucket_sec ?? probeRangeBucketSec(range),
    data?.buckets ?? probeRangeBucketCount(range),
  ] as const
  const history = resourceHistoryFromSeries(data?.series, ...grid)
  const connections = connHistoryFromSeries(
    data?.series?.tcp_connections,
    data?.series?.udp_connections,
    ...grid
  )
  const formatTime = (ts: number) =>
    checkedTime(new Date(ts * 1000).toISOString())
  const empty = (
    <p>
      {loading
        ? zh
          ? '正在加载曲线…'
          : 'Loading…'
        : zh
          ? '暂无该时段的采样数据'
          : 'No samples in this range'}
    </p>
  )
  const conn = localConnections ?? connections
  return (
    <>
      {(hasUsage || server.conn_history) && (
        <div className='pd-choices'>
          {ranges.map(({ key, label }) => (
            <button
              type='button'
              key={key}
              aria-pressed={range === key}
              onClick={() => setPicked(key)}
            >
              {zh ? label : key}
            </button>
          ))}
        </div>
      )}
      <section>
        <h3>
          <Cpu />
          {zh ? '资源使用率' : 'Resource usage'}
        </h3>
        {resources.map(([name, value, detail, color]) => (
          <div className='pd-resource' key={name}>
            <div>
              <b style={{ color }}>{name}</b>
              <small>{detail}</small>
              <strong>{value == null ? '—' : value.toFixed(1) + '%'}</strong>
            </div>
            <div className='pd-meter'>
              <i
                style={{
                  width: Math.min(100, Math.max(0, value ?? 0)) + '%',
                  background: color,
                }}
              />
            </div>
          </div>
        ))}
        {hasUsage &&
          ([history.cpu, history.mem, history.disk].some((series) =>
            series.some((n) => n != null)
          ) ? (
            <ProbeResourceSparkline
              className='pd-chart'
              history={history}
              labels={history.times.map(formatTime)}
            />
          ) : (
            empty
          ))}
        {/* 主控给的是 /proc/loadavg 整行，只写前三个数（1 / 5 / 15 分钟） */}
        <Info
          rows={[
            [
              zh ? '系统负载' : 'Load average',
              server.loadavg?.trim().split(/\s+/).slice(0, 3).join(' '),
            ],
          ]}
        />
      </section>
      <section>
        <h3>
          <Network />
          {zh ? '系统连接数' : 'System connections'}
        </h3>
        <div className='pd-connections'>
          <b style={{ color: 'var(--conn-tcp)' }}>
            TCP {server.tcp_connections?.toLocaleString() ?? '—'}
          </b>
          <b style={{ color: 'var(--conn-udp)' }}>
            UDP {server.udp_connections?.toLocaleString() ?? '—'}
          </b>
        </div>
        {server.conn_history &&
          ([...conn.tcp, ...conn.udp].some((v) => v != null) ? (
            <ProbeConnSparkline
              className='pd-chart'
              history={conn}
              labels={
                localConnections ? undefined : connections.times.map(formatTime)
              }
            />
          ) : (
            empty
          ))}
      </section>
    </>
  )
}

export function TrafficPanel({ server, zh }: ServerProps) {
  const period = hasBillingPeriod(server)
  const [picked, setPicked] = useState<ProbeTrafficRange>(
    period ? 'period' : 'recent7'
  )
  const range = period ? picked : 'recent7'
  const rows = dailyTrafficForRange(server, range)
  const peak = Math.max(1, ...rows.map((item) => item.downlink + item.uplink))
  const rolling = server.traffic_used_scope === 'rolling_30d'
  const boot = bootTraffic(server)
  const used =
    server.traffic_used ?? server.traffic_used_total ?? server.traffic_used_up
  const limit = server.traffic_limit
  const adjustment = server.traffic_adjustment
  const fmt = (n?: number) =>
    n == null ? '—' : formatTrafficCompact(n, server.traffic_unit)
  const pair = (down?: number, up?: number) =>
    (down != null || up != null) && `↓ ${fmt(down)}  ·  ↑ ${fmt(up)}`
  const rule = zh
    ? trafficRuleLabel(server)
    : [server.traffic_source, server.traffic_stats_mode]
        .filter(Boolean)
        .join(' · ')
  const billed = used != null ? billingTrafficUsed(server) : undefined
  const pct = resourcePercentage(billed, limit)
  return (
    <>
      <section>
        <h3>
          <Wallet />
          {zh
            ? rolling
              ? '最近 30 天计费用量'
              : trafficUsageLabel(server)
            : 'Billed traffic'}
        </h3>
        <div className='pd-billed'>
          <strong>{fmt(billed)}</strong>
          {!!limit && <span> / {fmt(limit)}</span>}
          {pct != null && <b>{pct.toFixed(1)}%</b>}
        </div>
        {pct != null && (
          <div className='pd-meter'>
            <i style={{ width: pct + '%' }} />
          </div>
        )}
        <Info
          rows={[
            [zh ? '计费口径' : 'Billing rule', rule],
            [
              zh ? '计费周期' : 'Period',
              [server.period_start, server.period_end]
                .filter(Boolean)
                .join(' — '),
            ],
            [
              zh ? '周期原始流量' : 'Raw traffic',
              pair(server.traffic_used_down, server.traffic_used_up),
            ],
            [
              zh ? '校准调整' : 'Adjustment',
              adjustment != null &&
                (adjustment < 0 ? '−' : adjustment > 0 ? '+' : '') +
                  fmt(Math.abs(adjustment)),
            ],
            [
              zh ? '本次开机网卡' : 'Since boot',
              pair(boot.downlink, boot.uplink),
            ],
          ]}
        />
      </section>
      <section>
        <h3>
          <ChartNoAxesColumn />
          {zh ? '每日原始流量' : 'Daily raw traffic'}
        </h3>
        {period && (
          <div className='pd-choices'>
            <button
              type='button'
              aria-pressed={range === 'period'}
              onClick={() => setPicked('period')}
            >
              {rolling
                ? zh
                  ? '最近 30 天'
                  : 'Last 30 days'
                : zh
                  ? '当前周期'
                  : 'Current cycle'}
            </button>
            <button
              type='button'
              aria-pressed={range === 'recent7'}
              onClick={() => setPicked('recent7')}
            >
              {zh ? '最近 7 日' : 'Last 7 days'}
            </button>
          </div>
        )}
        {rows.length ? (
          <table className='pd-days'>
            <thead>
              <tr>
                <th>{zh ? '日期' : 'Date'}</th>
                <th data-tone='ok'>↓ {zh ? '下行' : 'Down'}</th>
                <th data-tone='up'>↑ {zh ? '上行' : 'Up'}</th>
                <th>{zh ? '合计' : 'Total'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.date}>
                  <td title={row.date}>
                    {row.date.slice(5)}
                    <span>
                      <i
                        data-tone='ok'
                        style={{ width: (row.downlink / peak) * 100 + '%' }}
                      />
                      <i
                        data-tone='up'
                        style={{ width: (row.uplink / peak) * 100 + '%' }}
                      />
                    </span>
                  </td>
                  <td>{fmt(row.downlink)}</td>
                  <td>{fmt(row.uplink)}</td>
                  <td>{fmt(row.total || row.uplink + row.downlink)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>{zh ? '暂无每日流量数据' : 'No daily traffic data'}</p>
        )}
      </section>
    </>
  )
}

export function SystemPanel({
  server,
  zh,
  showPrice,
}: ServerProps & { showPrice: boolean }) {
  const provider = server.provider_name || server.provider_url
  const url = /^https?:\/\//i.test(server.provider_url ?? '')
    ? server.provider_url
    : undefined
  const region = [
    ...new Set(
      [server.region_country, server.region_name, server.region_city].filter(
        Boolean
      )
    ),
  ].join(' · ')
  const cores = [
    server.cpu_cores != null && server.cpu_cores + (zh ? ' 核' : ' cores'),
    server.cpu_threads != null &&
      server.cpu_threads + (zh ? ' 线程' : ' threads'),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      <section>
        <h3>
          <Server />
          {zh ? '系统与硬件' : 'System & hardware'}
        </h3>
        <Info
          rows={[
            [zh ? '服务器名称' : 'Server', server.name || '—'],
            [zh ? '地区' : 'Region', region || server.region],
            [zh ? '操作系统' : 'OS', server.os || '—'],
            [zh ? '内核' : 'Kernel', server.kernel],
            [zh ? '架构' : 'Architecture', server.arch],
            [zh ? '运行环境' : 'Environment', server.in_docker && 'Docker'],
            [zh ? '处理器' : 'Processor', server.cpu_model || '—'],
            [zh ? '核心数' : 'Cores', cores],
            [
              zh ? '开机时长' : 'Uptime',
              server.uptime != null && uptimeText(server.uptime, zh),
            ],
            [
              zh ? '最后心跳' : 'Last seen',
              server.last_seen &&
                new Date(server.last_seen).toLocaleString(
                  zh ? 'zh-CN' : 'en-US'
                ),
            ],
          ]}
        />
      </section>
      <section>
        <h3>
          <CalendarClock />
          {zh ? '服务商与到期时间' : 'Provider & expiry'}
        </h3>
        <Info
          rows={[
            [
              zh ? '服务商' : 'Provider',
              (provider || server.provider_logo) && (
                <span className='pd-provider'>
                  <ProviderLogo
                    path={server.provider_logo}
                    name={server.provider_name}
                  />
                  {url ? (
                    <a href={url} target='_blank' rel='noopener noreferrer'>
                      {provider}
                    </a>
                  ) : (
                    provider
                  )}
                </span>
              ),
            ],
            [
              zh ? '到期时间' : 'Expires',
              server.renewal_cycle === 'permanent'
                ? zh
                  ? '永久'
                  : 'Lifetime'
                : server.expires_at || '—',
            ],
            [
              zh ? '续费价格' : 'Renewal',
              showPrice &&
                server.renewal_cycle !== 'permanent' &&
                renewalText(server, zh),
            ],
          ]}
        />
      </section>
    </>
  )
}

import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChartNoAxesColumn,
  Cpu,
  Gauge,
  ListChecks,
  Network,
  PanelRightOpen,
  Radar,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react'
import { createPortal } from 'react-dom'
import { serverHealth } from './pixel-overview'
import { displayServerName } from '../server-name'
import { returnRoutesHidden } from '../return-routes'
import type { ProbeServer } from '../types'
import {
  groupUnlocks,
  UNLOCK_CATEGORIES,
  unlockServiceMeta,
  unlockStatusMeta,
  unlockStatusText,
} from './pixel-unlocks'
import { formatNetSpeed } from './format'
import { checkedTime, pixelRouteLines } from './pixel-detail-data'
import type { RegionCardTheme } from './pixel-room-art'
import { serverPing } from './pixel-room-state'
import './pixel-server-detail.css'
import {
  ResourcePanel,
  SystemPanel,
  TrafficPanel,
} from './pixel-server-metrics'

type ServerProps = { server: ProbeServer; zh: boolean }
type DetailProps = ServerProps & {
  index: number
  room: string
  flag: string
  theme: RegionCardTheme
  historyDays?: number
  showPrice: boolean
  showHealth: boolean
}

const pages = [
  ['network', Radar, '网络检测', 'Network'],
  ['resources', Cpu, '资源监控', 'Resources'],
  ['traffic', ChartNoAxesColumn, '流量统计', 'Traffic'],
  ['system', Server, '系统信息', 'System'],
] as const

export function PixelServerDetail(props: DetailProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type='button'
        aria-haspopup='dialog'
        aria-expanded={open}
        className='inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] leading-4 font-semibold hover:brightness-125 active:translate-y-px'
        style={{
          color: props.theme.accentHex,
          background: props.theme.badgeBg,
          borderColor: props.theme.cardBorder,
        }}
        onClick={() => setOpen(true)}
      >
        <PanelRightOpen className='size-3.5' />
        {props.zh ? '明细' : 'Details'}
      </button>
      {open &&
        createPortal(
          <ServerDrawer {...props} close={() => setOpen(false)} />,
          document.body
        )}
    </>
  )
}

function ServerDrawer({
  server,
  index,
  room,
  flag,
  theme,
  zh,
  historyDays,
  showPrice,
  showHealth,
  close,
}: DetailProps & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState<(typeof pages)[number][0]>('network')
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  const health = showHealth ? serverHealth(server, zh) : null
  const issue = health?.issues.join(zh ? '，' : ', ')
  const ping = serverPing(server, zh)
  const speed = (value?: number) =>
    server.online && value != null ? formatNetSpeed(value) : '—'
  const title = displayServerName(server.name, '#' + (index + 1), flag)
  const metrics = [
    [
      Gauge,
      zh ? '平均延迟' : 'Avg latency',
      ping.latency,
      ping.timedOut ? 'bad' : '',
    ],
    [
      Activity,
      zh ? '平均丢包' : 'Avg loss',
      ping.loss,
      ping.hasLoss ? 'partial' : '',
    ],
    [ArrowDown, zh ? '下行' : 'Download', speed(server.download_speed), 'ok'],
    [ArrowUp, zh ? '上行' : 'Upload', speed(server.upload_speed), 'up'],
  ] as const
  return (
    <dialog
      className='pixel-detail'
      aria-label={zh ? `${title} 服务器明细` : `${title} server details`}
      style={{ '--rack-accent': theme.accentHex } as CSSProperties}
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div className='pd-panel'>
        <header>
          <div className='pd-title'>
            <img
              src={
                server.online
                  ? '/pixel-probe/cat_happy.png?v=2'
                  : '/pixel-probe/cat_sleep.png?v=2'
              }
              alt=''
            />
            <div>
              <div className='pd-kicker'>
                <span>{room}</span>
                <b>#{String(index + 1).padStart(2, '0')}</b>
                <strong data-tone={server.online ? 'ok' : 'bad'}>
                  {server.online
                    ? zh
                      ? '在线'
                      : 'Online'
                    : zh
                      ? '离线'
                      : 'Offline'}
                </strong>
              </div>
              <h2 title={title}>{title}</h2>
            </div>
            <button
              type='button'
              aria-label={zh ? '关闭明细' : 'Close details'}
              onClick={close}
            >
              <X size={19} />
            </button>
          </div>
          {health && (
            <div className='pd-health'>
              <b data-tone={health.tone}>
                <ShieldCheck size={14} />
                {zh ? '健康度' : 'Health'} {health.score}
              </b>
              <span>
                {issue || (zh ? '未触发健康告警' : 'No health alerts')}
              </span>
            </div>
          )}
          <dl className='pd-stats'>
            {metrics.map(([Icon, label, value, tone]) => (
              <div key={label}>
                <dt>
                  <Icon size={13} />
                  {label}
                </dt>
                <dd data-tone={value === '—' ? 'muted' : tone}>{value}</dd>
              </div>
            ))}
          </dl>
        </header>
        <nav aria-label={zh ? '服务器明细' : 'Server details'}>
          {pages.map(([id, Icon, cn, en]) => (
            <button
              type='button'
              key={id}
              aria-pressed={page === id}
              onClick={() => setPage(id)}
            >
              <Icon size={15} />
              {zh ? cn : en}
            </button>
          ))}
        </nav>
        <div className='pd-body' key={page}>
          {!server.online && (
            <p data-tone='bad'>
              {zh
                ? '已离线，显示最近一次上报的数据'
                : 'Offline · Last reported data'}{' '}
              {checkedTime(server.last_seen)}
            </p>
          )}
          {page === 'network' && <NetworkPanel server={server} zh={zh} />}
          {page === 'resources' && (
            <ResourcePanel
              server={server}
              zh={zh}
              index={index}
              historyDays={historyDays}
            />
          )}
          {page === 'traffic' && <TrafficPanel server={server} zh={zh} />}
          {page === 'system' && (
            <SystemPanel server={server} zh={zh} showPrice={showPrice} />
          )}
        </div>
      </div>
    </dialog>
  )
}

function NetworkPanel({ server, zh }: ServerProps) {
  const routes = pixelRouteLines(server)
  const unlocks = groupUnlocks(server.unlocks ?? [])
  const carriers = {
    telecom: zh ? '电信' : 'Telecom',
    unicom: zh ? '联通' : 'Unicom',
    mobile: zh ? '移动' : 'Mobile',
  }
  return (
    <>
      <section>
        <h3>
          <Radar />
          {zh ? '延迟与丢包' : 'Latency & loss'}
          <small>
            {server.ping?.length ?? 0} {zh ? '个探测点' : 'targets'}
          </small>
        </h3>
        {!server.ping?.length ? (
          <p>{zh ? '暂无探测数据' : 'No ping data'}</p>
        ) : (
          <table className='pd-pings'>
            <thead>
              <tr>
                <th>{zh ? '探测点 · 近 1 小时丢包' : 'Target · 1h loss'}</th>
                <th>{zh ? '延迟' : 'Latency'}</th>
                <th>{zh ? '丢包率' : 'Loss'}</th>
              </tr>
            </thead>
            <tbody>
              {server.ping.map((ping, i) => (
                <tr key={ping.key || i}>
                  <td>
                    {ping.label || '#' + (i + 1)}
                    {ping.isp && <small> · {ping.isp}</small>}
                    {!!ping.buckets?.length && (
                      <span className='pd-history' aria-hidden='true'>
                        {ping.buckets.map(({ loss, ms }, j) => (
                          <i
                            key={j}
                            title={
                              loss < 0
                                ? '—'
                                : `${ms < 0 ? '—' : ms + ' ms'} · ${loss.toFixed(1)}%`
                            }
                            data-tone={
                              loss < 0
                                ? 'muted'
                                : loss >= 10
                                  ? 'bad'
                                  : loss > 0
                                    ? 'partial'
                                    : 'ok'
                            }
                          />
                        ))}
                      </span>
                    )}
                  </td>
                  <td data-tone={ping.current_ms < 0 ? 'bad' : undefined}>
                    {ping.current_ms < 0
                      ? zh
                        ? '超时'
                        : 'Timeout'
                      : `${ping.current_ms} ms`}
                  </td>
                  <td
                    data-tone={
                      ping.loss_pct >= 10
                        ? 'bad'
                        : ping.loss_pct > 0
                          ? 'partial'
                          : 'ok'
                    }
                  >
                    {ping.loss_pct >= 0 ? ping.loss_pct.toFixed(1) + '%' : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {/* 主控设了这台不在探针上显示回程：整节不画，而不是「暂无回程数据」 */}
      {!returnRoutesHidden(server) && (
        <section>
          <h3>
            <Network />
            {zh ? '三网回程' : 'Return routes'}
          </h3>
          {routes.length === 0 ? (
            <p>{zh ? '暂无回程数据' : 'No return route data'}</p>
          ) : (
            <table className='pd-routes'>
              <thead>
                <tr>
                  <th>{zh ? '运营商' : 'Carrier'}</th>
                  <th>{zh ? '线路' : 'Route'}</th>
                </tr>
              </thead>
              <tbody>
                {routes.map((line) => {
                  // 同线只写一遍、标「4·6」；IPv6 走另一条线时另写一行「v6 线路」（与其他主题同一写法）
                  const meta = (region?: string, testedAt?: string) =>
                    [region, checkedTime(testedAt)].filter(Boolean).join(' · ')
                  return (
                    <tr key={line.carrier}>
                      <td>{carriers[line.carrier]}</td>
                      <td title={line.title}>
                        {!line.v6Only && (
                          <div>
                            <b data-tone={line.gold ? 'gold' : undefined}>
                              {line.routeType}
                            </b>
                            {line.same && <i className='pd-route-both'>4·6</i>}
                            <small>
                              {meta(line.route?.region, line.route?.tested_at)}
                            </small>
                          </div>
                        )}
                        {line.v6 && !line.same && (
                          <div>
                            <i className='pd-route-v6'>v6</i>
                            <b data-tone={line.v6.premium ? 'gold' : undefined}>
                              {line.v6.routeType}
                            </b>
                            <small>{meta(line.v6.region, line.v6.tested_at)}</small>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
      <section>
        <h3>
          <ListChecks />
          {zh ? '解锁检测' : 'Service access'}
          <small>
            {server.unlocks?.length ?? 0} {zh ? '项' : 'services'}
          </small>
        </h3>
        {!server.unlocks?.length ? (
          <p>{zh ? '暂无解锁数据' : 'No service checks'}</p>
        ) : (
          UNLOCK_CATEGORIES.map((category) => {
            const items = unlocks[category.key]
            if (!items.length) return null
            return (
              <div className='pd-unlocks' key={category.key}>
                <h4>{zh ? category.zh : category.en}</h4>
                {items.map((item) => {
                  const meta = unlockServiceMeta(item.service)
                  return (
                    <div key={item.service}>
                      <span>
                        {meta.icon ? (
                          <svg
                            viewBox='0 0 24 24'
                            fill='currentColor'
                            aria-hidden='true'
                          >
                            <path d={meta.icon.path} />
                          </svg>
                        ) : meta.image ? (
                          <img src={meta.image} alt='' loading='lazy' />
                        ) : (
                          meta.short
                        )}
                      </span>
                      <div>{meta.label}</div>
                      <div data-tone={unlockStatusMeta(item.status).tone}>
                        {unlockStatusText(item, zh)}
                        {item.tested_at && (
                          <time dateTime={item.tested_at}>
                            {checkedTime(item.tested_at)}
                          </time>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })
        )}
      </section>
    </>
  )
}

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isStale, snapshotHintDelay, staleDataLabel, STALE_AFTER_MS } from './stale-data.ts'

test('只有连接出错且数据超过 20 秒没更新才提示', () => {
  const now = 1_000_000
  assert.equal(isStale(undefined, now - 60_000, now), false, '没有错误不提示')
  assert.equal(isStale('HTTP 502', undefined, now), false, '从未拿到数据由加载页处理')
  assert.equal(isStale('HTTP 502', now - STALE_AFTER_MS + 1, now), false, '偶发失败不打扰')
  assert.equal(isStale('HTTP 502', now - STALE_AFTER_MS, now), true)
})

test('提示文案按秒、分钟、小时显示数据年龄', () => {
  const at = new Date(2026, 9, 4, 9, 5).getTime()
  assert.match(staleDataLabel(42_000, at), /正在显示 42 秒前（09:05）的数据/)
  assert.match(staleDataLabel(5 * 60_000 + 30_000, at), /5 分钟前/)
  assert.match(staleDataLabel(2 * 3600_000, at), /2 小时前/)
})

test('刚存下不久的快照晚一些才提示，更早的快照照旧很快提示', () => {
  assert.equal(snapshotHintDelay(40_000), 5_000, 'Worker 冷启动给的上一份，几十秒前的')
  assert.equal(snapshotHintDelay(10 * 60_000), 5_000, '十分钟以内都算刚存下的')
  assert.equal(snapshotHintDelay(10 * 60_000 + 1), 1_500)
  assert.equal(snapshotHintDelay(18 * 60 * 60_000), 1_500, '本机昨天存的')
})

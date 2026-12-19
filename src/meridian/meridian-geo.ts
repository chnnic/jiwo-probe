// 子午线主题地球的底图：陆地点阵和海岸线。数据是预先算好的 globe-data.bin（约 50 kB，
// 由 scripts/meridian/build-globe-data.mjs 从依赖里的 world-atlas —— Natural Earth 1:50m，公有领域 —— 生成），
// 随地球组件按需加载，不进主题的首包；解开后是单位球面上的坐标，画的时候只做一次旋转。
import dataUrl from './globe-data.bin?url'
import { cosmosMap } from '../cosmos/cosmos-map'
import { decodeGlobeData, type GlobeBase } from './meridian-model'

let pending: Promise<GlobeBase> | undefined

/** 只取一次、解一次；失败了下次再试 */
export function loadGlobeBase(): Promise<GlobeBase> {
  pending ??= fetch(dataUrl)
    .then((response) => { if (!response.ok) throw new Error(`globe data ${response.status}`); return response.arrayBuffer() })
    .then(decodeGlobeData)
    .catch((error) => { pending = undefined; throw error })
  return pending
}

/** 国家代码 → 标记位置的经纬度（和深空星海的星图同一份表） */
export const countryAnchor = (code: string): [number, number] | null => cosmosMap.anchor(code)

// 物种目录前端缓存（全量约 44 条，一次加载，客户端拼音过滤）
import { api } from './api.js'

let cache = null
let pending = null

export function loadSpecies(force = false) {
  if (cache && !force) return Promise.resolve(cache)
  if (pending && !force) return pending
  pending = api.species('').then((list) => {
    cache = Array.isArray(list) ? list : []
    return cache
  }).catch((e) => {
    pending = null
    throw e
  })
  return pending
}

export function getCachedSpecies() {
  return cache || []
}

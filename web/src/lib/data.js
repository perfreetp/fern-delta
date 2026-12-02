// 数据访问：网络优先写入 IndexedDB 缓存；断网 / 请求失败时回退本地缓存。
// 这与 Workbox 的运行时缓存构成双保险：SW 缓存 HTTP 响应，IDB 缓存业务载荷。
import { idbGet, idbPut, idbGetAll, STORES } from './idb';
import { api } from './api';

export const contentKey = (pointId, lang) => `${pointId}:${lang}`;

// 点位列表（全量，含三语标题与状态）
export async function loadPoints({ forceNetwork = false } = {}) {
  try {
    const payload = await api.points();
    await idbPut(STORES.KV, { key: 'pointsList', value: payload, fetchedAt: new Date().toISOString() });
    return { ...payload, fromCache: false };
  } catch (e) {
    if (forceNetwork) throw e;
    const rec = await idbGet(STORES.KV, 'pointsList');
    if (rec?.value) return { ...rec.value, fromCache: true, fetchedAt: rec.fetchedAt };
    throw e;
  }
}

// 单个点位某语种讲解页
export async function loadContent(pointId, lang) {
  const key = contentKey(pointId, lang);
  try {
    const payload = await api.content(pointId, lang);
    await idbPut(STORES.CONTENT, { key, pointId: Number(pointId), lang, payload, fetchedAt: new Date().toISOString() });
    return { payload, fromCache: false };
  } catch (e) {
    const rec = await idbGet(STORES.CONTENT, key);
    if (rec?.payload) return { payload: rec.payload, fromCache: true, fetchedAt: rec.fetchedAt };
    throw e;
  }
}

export async function getCachedContent(pointId, lang) {
  const rec = await idbGet(STORES.CONTENT, contentKey(pointId, lang));
  return rec?.payload || null;
}

export async function cachedContentCount() {
  const all = await idbGetAll(STORES.CONTENT);
  return all.length;
}

// 主动预缓存：把所有点位 × 所有语种的讲解页拉一遍（同时预热 Workbox 运行时缓存）。
// onProgress(done, total, label)
export async function primeAll(onProgress) {
  const pointsPayload = await loadPoints();
  const langs = pointsPayload.langs?.map((l) => l.code) || ['zh', 'en', 'ja'];
  const items = [];
  for (const p of pointsPayload.items) {
    for (const lang of langs) items.push({ pointId: p.id, lang, label: `${p.code}/${lang}` });
  }
  let done = 0;
  const failed = [];
  for (const it of items) {
    try {
      await loadContent(it.pointId, it.lang);
    } catch {
      failed.push(it.label);
    }
    done++;
    onProgress?.(done, items.length, it.label);
    // 让出主线程，避免平板上卡顿
    await new Promise((r) => setTimeout(r, 0));
  }
  return { total: items.length, failed };
}

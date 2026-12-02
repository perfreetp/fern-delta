// 全局应用状态：认证 / 在线状态 / IndexedDB 待同步队列 / 顺序重放引擎 / 冲突与通知。
import { createContext, useContext, createSignal, createMemo, onMount, onCleanup } from 'solid-js';
import { idbGetAll, idbPut, idbDelete, STORES } from './lib/idb';
import { api, authStorage } from './lib/api';
import { primeAll } from './lib/data';
import { navigate } from './lib/router';
import { STALE_HOURS } from './lib/format';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const TERMINAL = new Set(['done', 'resolved']);
const ACTIVE = new Set(['pending', 'error', 'syncing', 'conflict']);

function genOpId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
const nowIso = () => new Date().toISOString();

export function AppProvider(props) {
  const [user, setUser] = createSignal(authStorage.getUser());
  const [online, setOnline] = createSignal(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [ops, setOps] = createSignal([]);
  const [syncing, setSyncing] = createSignal(false);
  const [lastSyncAt, setLastSyncAt] = createSignal(null);
  const [toasts, setToasts] = createSignal([]);
  const [queueOpen, setQueueOpen] = createSignal(false);
  const [conflictOpId, setConflictOpId] = createSignal(null);
  const [cacheCount, setCacheCount] = createSignal(0);
  const [nowTick, setNowTick] = createSignal(Date.now());

  let toastSeq = 0;
  let flushing = false;
  let flushAgain = false;

  // ---------------- Toast ----------------
  function pushToast(type, message, ttl) {
    const id = ++toastSeq;
    setToasts((list) => [...list.slice(-4), { id, type, message }]);
    setTimeout(() => dismissToast(id), ttl || (type === 'error' ? 7000 : 4200));
    return id;
  }
  function dismissToast(id) {
    setToasts((list) => list.filter((t) => t.id !== id));
  }

  // ---------------- 队列记录持久化 ----------------
  function upsertRecord(rec) {
    setOps((list) => {
      const idx = list.findIndex((o) => o.opId === rec.opId);
      if (idx >= 0) {
        const next = list.slice();
        next[idx] = { ...list[idx], ...rec };
        return next;
      }
      return [...list, rec];
    });
    idbPut(STORES.OUTBOX, rec).catch((e) => console.warn('[outbox] persist failed', e));
  }

  function patchRecord(opId, patch) {
    const cur = ops().find((o) => o.opId === opId);
    if (!cur) return null;
    const merged = { ...cur, ...patch };
    setOps((list) => list.map((o) => (o.opId === opId ? merged : o)));
    idbPut(STORES.OUTBOX, merged).catch((e) => console.warn('[outbox] persist failed', e));
    return merged;
  }

  async function deleteRecord(opId) {
    await idbDelete(STORES.OUTBOX, opId).catch(() => {});
    setOps((list) => list.filter((o) => o.opId !== opId));
  }

  async function clearTerminal() {
    const terminal = ops().filter((o) => TERMINAL.has(o.status));
    for (const o of terminal) await idbDelete(STORES.OUTBOX, o.opId).catch(() => {});
    setOps((list) => list.filter((o) => !TERMINAL.has(o.status)));
  }

  // ---------------- 派生计数 ----------------
  const queuedOps = createMemo(() => ops().filter((o) => o.status === 'pending' || o.status === 'error' || o.status === 'syncing'));
  const conflictOps = createMemo(() => ops().filter((o) => o.status === 'conflict'));
  const unsyncedCount = createMemo(
    () => ops().filter((o) => ACTIVE.has(o.status)).length
  );
  const queuedCount = createMemo(() => queuedOps().length);
  const conflictCount = createMemo(() => conflictOps().length);
  const staleOps = createMemo(() => {
    const t = nowTick();
    return ops().filter(
      (o) => ACTIVE.has(o.status) && t - new Date(o.createdAt).getTime() > STALE_HOURS * 3600 * 1000
    );
  });

  // ---------------- 认证 ----------------
  async function refreshCacheCount() {
    const n = await idbGetAll(STORES.CONTENT).then((r) => r.length).catch(() => 0);
    setCacheCount(n);
  }

  async function login(username, password) {
    const data = await api.login(username, password);
    authStorage.setAuth(data.token, data.user);
    setUser(data.user);
    setTimeout(() => {
      primeAll().then(refreshCacheCount).catch(() => {});
      flush();
    }, 300);
    return data.user;
  }

  function logout() {
    api.logout().catch(() => {});
    authStorage.clear();
    setUser(null);
    setQueueOpen(false);
    setConflictOpId(null);
    navigate('/login');
  }

  function handleUnauthorized() {
    authStorage.clear();
    setUser(null);
    setConflictOpId(null);
    navigate('/login');
  }

  // ---------------- 入队 ----------------
  // 讲解员保存一条改动。统一进入 outbox；在线时随后立即重放。
  function enqueueEdit(input) {
    const list = ops();
    const seq = list.reduce((m, o) => Math.max(m, o.seq || 0), 0) + 1;
    let baseVersion = Number(input.baseVersion) || 1;

    // 同一 key 上已有未完成的排队改动时，按本地乐观链递增基准版本，
    // 使离线期间对同一讲解词的连续编辑能按顺序干净重放。
    if (!input.isResolution) {
      const prior = [...list]
        .reverse()
        .find((o) => o.pointId === input.pointId && o.lang === input.lang && ACTIVE.has(o.status));
      if (prior) baseVersion = (prior.baseVersion || 1) + 1;
    }

    const rec = {
      opId: genOpId(),
      seq,
      pointId: input.pointId,
      pointTitle: input.pointTitle || '',
      lang: input.lang,
      langName: input.langName || input.lang,
      title: input.title,
      body: input.body,
      baseVersion,
      createdAt: input.createdAt || nowIso(),
      offline: typeof input.offline === 'boolean' ? input.offline : !navigator.onLine,
      status: 'pending',
      attempts: 0,
      lastError: null,
      serverVersion: null,
      conflict: null,
      resolvesOpId: input.resolvesOpId || null,
      isResolution: Boolean(input.isResolution),
      resolutionChoice: input.resolutionChoice || null,
      demo: Boolean(input.demo),
      updatedAt: nowIso(),
    };
    upsertRecord(rec);
    if (navigator.onLine && authStorage.getToken()) kickFlush();
    return rec;
  }

  // ---------------- 同步重放引擎 ----------------
  function kickFlush() {
    // 微任务延后，确保入队记录已写入信号
    Promise.resolve().then(() => flush());
  }

  async function applyCacheFromOp(o, version) {
    // 用已应用的操作载荷更新 IDB 内容缓存，使页面在下次渲染/离线时看到最新稿
    try {
      const key = `${o.pointId}:${o.lang}`;
      const existing = await idbGet(STORES.CONTENT, key);
      const payload = existing?.payload || {
        point: { id: o.pointId, code: null, hallName: '' },
        lang: o.lang,
        languages: [],
      };
      payload.title = o.title;
      payload.body = o.body;
      payload.version = version ?? payload.version;
      payload.reviewStatus = 'pending';
      payload.updatedAt = nowIso();
      await idbPut(STORES.CONTENT, { key, pointId: o.pointId, lang: o.lang, payload, fetchedAt: nowIso() });
      setCacheCount(await idbGetAll(STORES.CONTENT).then((r) => r.length).catch(() => 0));

      // 同步更新列表缓存中的标题/状态
      const pl = await idbGet(STORES.KV, 'pointsList');
      if (pl?.value?.items) {
        const items = pl.value.items.map((p) => {
          if (p.id !== o.pointId) return p;
          return {
            ...p,
            titles: { ...(p.titles || {}), [o.lang]: o.title },
            statuses: {
              ...(p.statuses || {}),
              [o.lang]: { ...(p.statuses?.[o.lang] || {}), version: version ?? (p.statuses?.[o.lang]?.version || 1), reviewStatus: 'pending' },
            },
          };
        });
        await idbPut(STORES.KV, { ...pl, value: { ...pl.value, items } });
      }
    } catch (e) {
      console.warn('[sync] cache update failed', e);
    }
  }

  async function flush() {
    if (!authStorage.getToken()) return;
    if (flushing) { flushAgain = true; return; }
    const pending = ops().filter((o) => o.status === 'pending' || o.status === 'error');
    if (!pending.length) return;

    flushing = true;
    setSyncing(true);
    let appliedN = 0;
    let conflictN = 0;
    let errorN = 0;
    const newConflicts = [];

    try {
      for (const o of pending) patchRecord(o.opId, { status: 'syncing' });

      const wireOps = pending.map((o) => ({
        opId: o.opId,
        seq: o.seq,
        pointId: o.pointId,
        lang: o.lang,
        title: o.title,
        body: o.body,
        baseVersion: o.baseVersion,
        clientCreatedAt: o.createdAt,
        offline: !!o.offline,
        resolvesOpId: o.resolvesOpId || null,
      }));

      let data;
      try {
        data = await api.syncOps(wireOps);
      } catch (e) {
        // 整批网络失败：全部回到 pending，保留队列，等待 online 事件 / 定时 / 手动重试
        for (const o of pending) {
          patchRecord(o.opId, { status: 'pending', lastError: e.message || '网络不可达' });
        }
        if (e.status === 0) pushToast('warn', '网络不可达，队列中的改动已保留，恢复联网后自动重放');
        return;
      }

      const results = new Map((data.results || []).map((r) => [r.opId, r]));
      for (const o of pending) {
        const r = results.get(o.opId);
        if (!r) {
          patchRecord(o.opId, { status: 'error', lastError: '服务器未返回该操作结果' });
          errorN++;
          continue;
        }
        if (r.ok && r.status === 'applied') {
          patchRecord(o.opId, {
            status: 'done',
            serverVersion: r.version ?? o.serverVersion ?? null,
            lastError: null,
            syncedAt: nowIso(),
          });
          await applyCacheFromOp(o, r.version);
          if (o.resolvesOpId) {
            patchRecord(o.resolvesOpId, { status: 'resolved', resolvedAt: nowIso() });
          }
          appliedN++;
        } else if (r.conflict) {
          patchRecord(o.opId, {
            status: 'conflict',
            conflict: { server: r.server || null },
            lastError: null,
          });
          newConflicts.push(o.opId);
          conflictN++;
        } else {
          patchRecord(o.opId, { status: 'error', lastError: r.error || '同步被拒绝' });
          errorN++;
        }
      }
      setLastSyncAt(nowIso());

      // 汇总提示；出现新冲突时自动弹出第一条的逐条对比
      if (conflictN > 0) {
        pushToast('error', `${conflictN} 条改动与服务端版本冲突，已标红，请逐条对比合并`);
        if (newConflicts.length > 0) setConflictOpId(newConflicts[0]);
      } else if (errorN > 0) {
        pushToast('error', `同步完成：${appliedN} 条已上传，${errorN} 条失败，可在队列中重试`);
      } else if (appliedN > 0) {
        pushToast('success', `已按顺序同步 ${appliedN} 条改动，服务端版本号已带回本地`);
      }
    } finally {
      flushing = false;
      setSyncing(false);
      if (flushAgain) {
        flushAgain = false;
        flush();
      }
    }
  }

  function retryOp(opId) {
    patchRecord(opId, { status: 'pending', lastError: null, attempts: 0 });
    kickFlush();
  }

  // ---------------- 冲突解决 ----------------
  // choice: 'server'（保留服务端）| 'mine'（保留我的）| 'merge'（手工合并）
  function resolveConflict(op, finalTitle, finalBody, choice) {
    const server = op?.conflict?.server;
    if (!server || !server.version) {
      pushToast('error', '冲突快照缺失，请关闭弹窗后在队列中重试该冲突');
      return;
    }
    if (finalTitle.trim() === server.title.trim() && finalBody.trim() === server.body.trim()) {
      // 选择保留服务端：本地关闭冲突即可，服务端冲突单在下次该点位操作时由… 这里无新操作，
      // 因此额外发一条幂等的“解决标记”操作代价大；改为本地闭环 + 调用专用解决接口。
      resolveKeepServer(op);
      return;
    }
    const rec = enqueueEdit({
      pointId: op.pointId,
      pointTitle: op.pointTitle,
      lang: op.lang,
      langName: op.langName,
      title: finalTitle,
      body: finalBody,
      baseVersion: server.version,
      isResolution: true,
      resolutionChoice: choice || 'merge',
      resolvesOpId: op.opId,
      offline: !online(),
    });
    patchRecord(op.opId, { resolutionOpId: rec.opId });
    setConflictOpId(null);
    pushToast('info', choice === 'mine' ? '已选择保留你的版本，合并结果正在同步' : '手工合并结果已加入队列，正在同步');
    kickFlush();
  }

  // 保留服务端：调用专用幂等接口关闭服务端冲突单（不产生内容新版本）。
  async function resolveKeepServer(op) {
    setConflictOpId(null);
    patchRecord(op.opId, { status: 'syncing', resolution: 'keep-server' });
    try {
      const res = await fetch('/api/sync/resolve-conflict', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authStorage.getToken()}`,
        },
        body: JSON.stringify({ conflictOpId: op.opId }),
      });
      if (res.ok) {
        patchRecord(op.opId, { status: 'resolved', resolution: 'keep-server', resolvedAt: nowIso(), lastError: null });
        pushToast('success', '已保留服务端版本，冲突处理完成');
      } else {
        const data = await res.json().catch(() => ({}));
        patchRecord(op.opId, { status: 'conflict', lastError: data.error || '解决失败' });
        pushToast('error', '冲突关闭失败，请重试');
        setConflictOpId(op.opId);
      }
    } catch {
      patchRecord(op.opId, { status: 'conflict', lastError: '网络不可达' });
      pushToast('warn', '网络不可达：选择已保留在本地，恢复联网后可再次处理');
      setConflictOpId(op.opId);
    }
  }

  function openConflict(opId) {
    setConflictOpId(opId);
    setQueueOpen(false);
  }
  function closeConflict() {
    setConflictOpId(null);
  }

  // ---------------- 演示辅助（便于在无第二台设备时验证 24h 提醒与冲突弹窗） ----------------
  async function injectDemo(kind) {
    let pointsPayload;
    try {
      pointsPayload = await api.points();
    } catch (e) {
      pushToast('error', '无法读取点位列表，请先登录并联网一次');
      return;
    }
    const items = pointsPayload.items || [];
    if (!items.length) return;
    const nextSeq = ops().reduce((m, o) => Math.max(m, o.seq || 0), 0) + 1;

    if (kind === 'stale') {
      const p = items[0];
      const lang = 'zh';
      const cur = p.statuses?.[lang]?.version || 1;
      const rec = {
        opId: genOpId(), seq: nextSeq, pointId: p.id,
        pointTitle: p.titles?.[lang] || p.title || p.code, lang, langName: '中文',
        title: `${p.titles?.[lang] || p.code}（过期队列演示）`,
        body: '这是一条 25 小时前在离线状态下保存、一直未能同步的演示改动，用于验证首页“超过 24 小时未同步”提醒。',
        baseVersion: cur, createdAt: new Date(Date.now() - 25 * 3600 * 1000).toISOString(),
        offline: true, status: 'pending', attempts: 0, lastError: null, serverVersion: null,
        conflict: null, resolvesOpId: null, isResolution: false, demo: true, updatedAt: nowIso(),
      };
      upsertRecord(rec);
      pushToast('info', '已注入一条 25 小时前的队列项，请到首页查看超时提醒');
    } else if (kind === 'conflict') {
      // 选当前草稿版本最高的点位，取 cur-1 作为过期基准，保证一定触发版本冲突且基准合法（>=1）
      const ranked = items
        .map((p) => ({ p, cur: p.statuses?.zh?.version || 1 }))
        .sort((a, b) => b.cur - a.cur || a.p.id - b.p.id);
      const { p, cur } = ranked[0];
      const lang = 'zh';
      const rec = {
        opId: genOpId(), seq: nextSeq, pointId: p.id,
        pointTitle: p.titles?.[lang] || p.code, lang, langName: '中文',
        title: `${p.titles?.[lang] || p.code}（我的离线修改）`,
        body: '这是讲解员在离线期间基于旧版本修改的讲解词。服务端的同一点位已被另一位讲解员更新；点击“立即同步”后将弹出逐条对比。',
        baseVersion: Math.max(1, cur - 1),
        createdAt: new Date().toISOString(), offline: true,
        status: 'pending', attempts: 0, lastError: null, serverVersion: null,
        conflict: null, resolvesOpId: null, isResolution: false, demo: true, updatedAt: nowIso(),
      };
      upsertRecord(rec);
      pushToast('info', '已注入一条基于旧版本的改动，点击队列中的“立即同步”触发冲突对比');
    }
  }

  // ---------------- 生命周期与事件 ----------------
  function handleOnline() {
    setOnline(true);
    pushToast('success', '网络已恢复，开始按顺序重放本地队列');
    flush();
  }
  function handleOffline() {
    setOnline(false);
    pushToast('warn', '已进入离线模式：编辑将保存在 IndexedDB 队列中');
  }
  function handleVisibility() {
    if (document.visibilityState === 'visible' && navigator.onLine) flush();
  }

  onMount(() => {
    // 同步注册事件与清理（onCleanup 必须在 owner 上下文中调用）
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('mg:unauthorized', handleUnauthorized);
    document.addEventListener('visibilitychange', handleVisibility);

    const timer = setInterval(() => {
      setNowTick(Date.now());
      if (navigator.onLine && authStorage.getToken() && queuedOps().length > 0) flush();
    }, 15000);

    onCleanup(() => {
      clearInterval(timer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('mg:unauthorized', handleUnauthorized);
      document.removeEventListener('visibilitychange', handleVisibility);
    });

    // 异步恢复 IndexedDB 队列与缓存计数
    (async () => {
      const all = await idbGetAll(STORES.OUTBOX).catch(() => []);
      const sorted = (all || []).sort((a, b) => (a.seq || 0) - (b.seq || 0));
      const recovered = sorted.map((o) => (o.status === 'syncing' ? { ...o, status: 'pending' } : o));
      setOps(recovered);
      for (const o of recovered) {
        if (o.status === 'pending') idbPut(STORES.OUTBOX, o).catch(() => {});
      }
      setCacheCount(await idbGetAll(STORES.CONTENT).then((r) => r.length).catch(() => 0));

      if (authStorage.getToken()) {
        setTimeout(() => {
          primeAll().then(refreshCacheCount).catch(() => {});
          flush();
        }, 500);
      }
    })();
  });

  const value = {
    // state
    user, online, ops, syncing, lastSyncAt, toasts, queueOpen, conflictOpId, cacheCount, nowTick,
    // derived
    queuedOps, conflictOps, unsyncedCount, queuedCount, conflictCount, staleOps,
    // auth
    login, logout,
    // queue
    enqueueEdit, flush, kickFlush, retryOp, deleteRecord, clearTerminal,
    patchRecord, upsertRecord,
    // conflict
    resolveConflict, openConflict, closeConflict, setQueueOpen,
    // toast
    pushToast, dismissToast,
    // demo
    injectDemo,
  };

  return <AppContext.Provider value={value}>{props.children}</AppContext.Provider>;
}

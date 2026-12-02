// 点位列表：按展厅 + 语种 + 关键词筛选；展示发布状态、离线缓存标记与本地冲突红标；
// 提供“预缓存全部讲解”操作（拉取全部点位×语种，写入 IDB 并预热 SW 缓存）。
import { createSignal, onMount, createEffect, For, Show } from 'solid-js';
import { useApp } from '../store';
import { useRoute, navigate } from '../lib/router';
import { loadPoints, primeAll } from '../lib/data';
import { idbGetAll, STORES } from '../lib/idb';
import { StatusChip, LoadingRow, EmptyState } from '../components/ui';
import {
  IconSearch, IconPin, IconDownload, IconCheck, IconMerge, IconRefresh,
  IconDatabase, IconChevronRight,
} from '../components/icons';

const LANGS = [
  { code: 'zh', name: '中文' },
  { code: 'en', name: 'English' },
  { code: 'ja', name: '日本語' },
];

export default function Points() {
  const app = useApp();
  const route = useRoute();

  const [data, setData] = createSignal(null);
  const [fromCache, setFromCache] = createSignal(false);
  const [loading, setLoading] = createSignal(true);
  const [hallId, setHallId] = createSignal(route().query.hallId ? Number(route().query.hallId) : 'all');
  const [lang, setLang] = createSignal('zh');
  const [q, setQ] = createSignal('');
  const [cachedKeys, setCachedKeys] = createSignal(new Set());
  const [priming, setPriming] = createSignal(false);
  const [progress, setProgress] = createSignal({ done: 0, total: 0, label: '' });

  async function refreshCachedKeys() {
    const all = await idbGetAll(STORES.CONTENT).catch(() => []);
    setCachedKeys(new Set((all || []).map((r) => r.key)));
  }

  async function reload() {
    setLoading(true);
    try {
      const pd = await loadPoints();
      setData(pd);
      setFromCache(!!pd.fromCache);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  onMount(() => {
    reload();
    refreshCachedKeys();
  });

  // 同步完成后缓存可能更新，刷新缓存标记
  createEffect(() => {
    app.lastSyncAt();
    refreshCachedKeys();
  });

  const halls = () => data()?.halls || [];
  const items = () => {
    const all = data()?.items || [];
    const langCode = lang();
    const kw = q().trim().toLowerCase();
    return all.filter((p) => {
      if (hallId() !== 'all' && p.hallId !== hallId()) return false;
      if (kw) {
        const hay = [p.code, p.hallName, ...Object.values(p.titles || {})].join(' ').toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  };

  const conflictFor = (p) =>
    app.conflictOps().find((o) => o.pointId === p.id && o.lang === lang());

  async function doPrime() {
    if (priming()) return;
    setPriming(true);
    setProgress({ done: 0, total: 1, label: '准备中…' });
    try {
      const res = await primeAll((done, total, label) => setProgress({ done, total, label }));
      await refreshCachedKeys();
      app.pushToast('success', `预缓存完成：${res.total} 个讲解页${res.failed.length ? `，${res.failed.length} 个失败（联网后重试）` : '，断网可直接打开'}`);
    } catch (e) {
      app.pushToast('error', '预缓存失败：' + (e.message || '网络不可达'));
    } finally {
      setPriming(false);
    }
  }

  return (
    <div>
      <div class="page-head">
        <div>
          <h1 class="page-title"><IconPin size={24} style={{ color: 'var(--primary)' }} /> 点位讲解列表</h1>
          <div class="page-sub">按展厅与语种筛选；点击卡片进入讲解页，讲解员可直接编辑。</div>
        </div>
        <div class="flex gap-8 wrap">
          <button class="btn btn-ghost" onClick={reload} disabled={loading()}><IconRefresh size={16} /> 刷新</button>
          <button class="btn btn-accent" onClick={doPrime} disabled={priming() || !app.online()}>
            {priming() ? <span class="spinner" /> : <IconDownload size={16} />}
            {priming() ? '预缓存中…' : '预缓存全部讲解（离线可读）'}
          </button>
        </div>
      </div>

      <Show when={priming()}>
        <div class="card mb-16" style={{ padding: '14px 18px' }}>
          <div class="flex items-center justify-between gap-12 mb-8">
            <span class="small" style={{ 'font-weight': 700 }}>正在缓存 {progress().label} …</span>
            <span class="small muted mono">{progress().done}/{progress().total}</span>
          </div>
          <div class="progress-track"><div class="progress-bar" style={{ width: `${progress().total ? (progress().done / progress().total) * 100 : 0}%` }} /></div>
        </div>
      </Show>

      <Show when={!app.online() || fromCache()}>
        <div class="alert-banner info" style={{ marginBottom: 16 }}>
          <span class="alert-icon"><IconDatabase size={20} /></span>
          <div class="alert-body">
            <b>{app.online() ? '当前展示本地缓存列表' : '离线模式：列表来自本机缓存'}</b>
            <p>已缓存的点位与讲解页仍可正常打开和编辑；新的改动会进入同步队列。</p>
          </div>
        </div>
      </Show>

      <div class="filter-bar">
        <div class="search-box">
          <span class="search-icon"><IconSearch size={17} /></span>
          <input class="input" placeholder="搜索点位编号 / 标题 / 展厅…" value={q()} onInput={(e) => setQ(e.currentTarget.value)} />
        </div>
        <select class="select" style={{ width: 'auto', minWidth: 150 }} value={hallId()} onChange={(e) => setHallId(Number(e.currentTarget.value) || 'all')} aria-label="按展厅筛选">
          <option value="all">全部展厅</option>
          <For each={halls()}>{(h) => <option value={h.id}>{h.name}（{h.code}）</option>}</For>
        </select>
        <div class="seg" role="group" aria-label="按语种筛选">
          <For each={LANGS}>
            {(l) => <button classList={{ active: lang() === l.code }} onClick={() => setLang(l.code)}>{l.name}</button>}
          </For>
        </div>
      </div>

      <Show when={loading() && !data()}><LoadingRow text="加载点位列表…" /></Show>

      <Show when={!loading() && items().length === 0}>
        <EmptyState icon={<IconSearch size={28} />} title="没有符合筛选条件的点位" desc="试试切换展厅或语种，或清空搜索关键词。">
          <button class="btn btn-soft mt-12" onClick={() => { setQ(''); setHallId('all'); setLang('zh'); }}>重置筛选</button>
        </EmptyState>
      </Show>

      <div class="point-grid">
        <For each={items()}>
          {(p) => {
            const st = p.statuses?.[lang()];
            const cached = () => cachedKeys().has(`${p.id}:${lang()}`);
            const conflict = () => conflictFor(p);
            const title = () => p.titles?.[lang()] || p.titles?.zh || p.code;
            return (
              <article class="card point-card hoverable" onClick={() => navigate(`/point/${p.id}?lang=${lang()}`)}>
                <div class="pc-top">
                  <span class="point-code">{p.code}</span>
                  <span class="chip">{p.hallName}</span>
                  <span style={{ 'margin-left': 'auto' }}>
                    <StatusChip status={st?.reviewStatus || 'none'} label={st ? undefined : '无版本'} />
                  </span>
                </div>
                <h3 class="point-title">{title()}</h3>
                <p class="point-excerpt clamp-2">{p.excerpts?.[lang()] || '暂无该语种讲解内容'}</p>
                <div class="pc-foot">
                  <Show when={cached()}><span class="cache-flag"><IconCheck size={14} /> 已离线缓存</span></Show>
                  <Show when={conflict()}><span class="conflict-flag"><IconMerge size={14} /> 冲突待合并</span></Show>
                  <Show when={!cached() && app.online()}><span class="tiny muted">未缓存</span></Show>
                  <span style={{ flex: 1 }} />
                  <span class="tiny muted mono">v{st?.version ?? 0}</span>
                  <span class="btn btn-xs btn-soft">打开 <IconChevronRight size={13} /></span>
                </div>
              </article>
            );
          }}
        </For>
      </div>
    </div>
  );
}

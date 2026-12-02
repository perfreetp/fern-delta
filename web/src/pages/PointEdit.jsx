// 点位讲解页：阅读 + 讲解员编辑；编辑统一进入 IndexedDB 队列（在线即重放，离线待联网）。
// 断网时读 IndexedDB/SW 缓存；同一 key 有未完成队列操作时，优先展示本地最新稿并标注。
import { createSignal, onMount, createEffect, For, Show, Match, Switch } from 'solid-js';
import { useApp } from '../store';
import { useRoute, navigate } from '../lib/router';
import { loadContent } from '../lib/data';
import { StatusChip, LoadingRow } from '../components/ui';
import {
  IconEdit, IconCheck, IconClose, IconAlert, IconMerge, IconClock, IconDatabase,
  IconRefresh, IconArrowLeft, IconShield, IconQueue,
} from '../components/icons';
import { fmtDateTime, timeAgo } from '../lib/format';

const LANG_NAME = { zh: '中文', en: 'English', ja: '日本語' };
const ACTIVE = new Set(['pending', 'error', 'syncing', 'conflict']);

export default function PointEdit() {
  const app = useApp();
  const route = useRoute();

  const pointId = () => Number(route().segments[1] || 0);
  const lang = () => route().query.lang === 'en' || route().query.lang === 'ja' ? route().query.lang : 'zh';
  const canEdit = () => app.user()?.role === 'guide';

  const [payload, setPayload] = createSignal(null);
  const [fromCache, setFromCache] = createSignal(false);
  const [loading, setLoading] = createSignal(true);
  const [loadError, setLoadError] = createSignal('');
  const [editing, setEditing] = createSignal(false);
  const [draftTitle, setDraftTitle] = createSignal('');
  const [draftBody, setDraftBody] = createSignal('');
  const [formError, setFormError] = createSignal('');
  const [localQueued, setLocalQueued] = createSignal(null);
  const [reloadToken, setReloadToken] = createSignal(0);

  async function load() {
    const id = pointId();
    const l = lang();
    if (!id) return;
    setLoading(true);
    setLoadError('');
    try {
      const { payload: p, fromCache: fc } = await loadContent(id, l);
      setPayload(p);
      setFromCache(!!fc);
    } catch (e) {
      setLoadError(e.message || '内容加载失败');
    } finally {
      setLoading(false);
    }
  }

  onMount(load);
  createEffect(() => {
    // 路由中的点位 / 语种变化，或同步完成触发的刷新
    void pointId();
    void lang();
    void reloadToken();
    setEditing(false);
    setLocalQueued(null);
    load();
  });

  // 本地队列中该点位+语种的操作（按序号倒序）
  const keyOps = () =>
    app.ops()
      .filter((o) => o.pointId === pointId() && o.lang === lang())
      .sort((a, b) => b.seq - a.seq);
  const latestActiveOp = () => keyOps().find((o) => ACTIVE.has(o.status)) || null;
  const conflictOp = () => keyOps().find((o) => o.status === 'conflict') || null;

  // 实际展示的内容：优先本地未完成稿（含冲突稿），其次刚保存的回执，最后服务端/缓存载荷
  const view = () => {
    const p = payload();
    const active = latestActiveOp();
    if (active) return { title: active.title, body: active.body, version: p?.version, source: 'queue', op: active };
    if (localQueued()) return { ...localQueued(), version: p?.version, source: 'queued' };
    if (p) return { title: p.title, body: p.body, version: p.version, source: 'server' };
    return null;
  };

  // 监听刚保存的操作同步完成 → 回到权威内容并刷新
  createEffect(() => {
    const q = localQueued();
    if (!q) return;
    const op = app.ops().find((o) => o.opId === q.opId);
    if (op && (op.status === 'done' || op.status === 'resolved')) {
      setLocalQueued(null);
      setReloadToken((t) => t + 1);
    }
  });

  function startEdit() {
    const v = view();
    if (!v) return;
    setDraftTitle(v.title);
    setDraftBody(v.body);
    setFormError('');
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setFormError('');
  }

  function save() {
    const t = draftTitle().trim();
    const b = draftBody().trim();
    if (!t || !b) {
      setFormError('标题和讲解词正文都不能为空');
      return;
    }
    const p = payload();
    const rec = app.enqueueEdit({
      pointId: pointId(),
      pointTitle: p?.point?.code ? `${p.point.code} ${p.point.hallName || ''}` : `点位 ${pointId()}`,
      lang: lang(),
      langName: LANG_NAME[lang()],
      title: t,
      body: b,
      baseVersion: p?.version || 1,
      offline: !app.online(),
    });
    setEditing(false);
    setLocalQueued({ title: t, body: b, opId: rec.opId });
    app.pushToast(
      'success',
      app.online() ? '已保存到队列并开始同步，服务端版本号将带回' : '离线已保存到 IndexedDB 队列，联网后自动按序重放'
    );
  }

  function switchLang(code) {
    navigate(`/point/${pointId()}?lang=${code}`);
  }

  return (
    <div>
      <div class="page-head">
        <div style={{ 'min-width': 0 }}>
          <button class="btn btn-ghost btn-sm mb-8" onClick={() => navigate('/points')}><IconArrowLeft size={15} /> 返回点位列表</button>
          <h1 class="page-title">
            <Show when={payload()}>{payload().point.code} · {LANG_NAME[lang()]}</Show>
            <Show when={!payload()}>点位讲解</Show>
          </h1>
          <div class="page-sub">
            <Show when={payload()}>{payload().point.hallName} · 点位 #{pointId()}</Show>
          </div>
        </div>
        <div class="flex gap-8 wrap">
          <Show when={canEdit() && !editing()}>
            <button class="btn btn-primary" onClick={startEdit}><IconEdit size={16} /> 编辑{ LANG_NAME[lang()] }讲解</button>
          </Show>
          <Show when={editing()}>
            <button class="btn btn-ghost" onClick={cancelEdit}><IconClose size={16} /> 取消</button>
            <button class="btn btn-success" onClick={save}><IconCheck size={16} /> 保存并加入队列</button>
          </Show>
        </div>
      </div>

      {/* 语种切换 */}
      <div class="lang-tabs">
        <For each={payload()?.languages || [
          { code: 'zh', name: '中文' }, { code: 'en', name: 'English' }, { code: 'ja', name: '日本語' },
        ]}>
          {(l) => (
            <button classList={{ 'lang-tab': true, active: lang() === l.code }} onClick={() => switchLang(l.code)}>
              {l.name}
              <span
                class="lt-status"
                style={{
                  background: l.reviewStatus === 'published' ? 'var(--success)'
                    : l.reviewStatus === 'rejected' ? 'var(--danger)'
                    : l.reviewStatus === 'pending' ? 'var(--warn)' : 'currentColor',
                  opacity: l.reviewStatus === 'none' ? 0.35 : 1,
                }}
                title={l.reviewStatus}
              />
            </button>
          )}
        </For>
      </div>

      {/* 冲突横幅 */}
      <Show when={conflictOp()}>
        <div class="alert-banner danger" role="alert">
          <span class="alert-icon"><IconMerge size={22} /></span>
          <div class="alert-body">
            <b>该语种讲解词存在未处理的冲突</b>
            <p>你的离线修改基于旧版本，服务端已更新到 v{conflictOp()?.conflict?.server?.version}。冲突条目标红保留，不会被静默覆盖。</p>
          </div>
          <button class="btn btn-danger btn-sm" onClick={() => app.openConflict(conflictOp().opId)}>逐条对比合并</button>
        </div>
      </Show>

      {/* 退回意见横幅 */}
      <Show when={!editing() && payload()?.reviewStatus === 'rejected' && payload()?.rejectNote}>
        <div class="alert-banner warn" role="alert">
          <span class="alert-icon"><IconAlert size={22} /></span>
          <div class="alert-body">
            <b>这条改动被审核员退回</b>
            <p>审核意见：{payload().rejectNote}</p>
          </div>
          <Show when={canEdit()}><button class="btn btn-ghost btn-sm" onClick={startEdit}><IconEdit size={14} /> 修改后重新提交</button></Show>
        </div>
      </Show>

      {/* 缓存 / 离线提示 */}
      <Show when={fromCache() || !app.online()}>
        <div class="alert-banner info">
          <span class="alert-icon"><IconDatabase size={20} /></span>
          <div class="alert-body">
            <b>{app.online() ? '当前内容来自本机缓存' : '离线模式 · 正在展示已缓存的讲解页'}</b>
            <p>你仍可编辑；保存的改动进入 IndexedDB 队列，恢复联网后自动按序重放。</p>
          </div>
        </div>
      </Show>

      <Show when={!canEdit()}>
        <div class="alert-banner" style={{ background: 'var(--purple-soft)', borderColor: '#ddd6fe', color: 'var(--purple)' }}>
          <span class="alert-icon"><IconShield size={20} /></span>
          <div class="alert-body"><b>审核员为只读视角</b><p>发布与退回请前往「审核台」；讲解员账号才可编辑讲解内容。</p></div>
          <button class="btn btn-sm" style={{ background: 'var(--purple)', color: '#fff' }} onClick={() => navigate('/review')}>前往审核台</button>
        </div>
      </Show>

      <Show when={loading()}><LoadingRow text="加载讲解内容…" /></Show>
      <Show when={loadError() && !payload()}>
        <div class="card"><EmptyLoadError message={loadError()} onRetry={load} /></div>
      </Show>

      <Show when={view() && !loading()}>
        <div class="detail-layout">
          <div class="detail-main">
            <div class="card">
              <Switch>
                <Match when={!editing()}>
                  <div class="meta-row">
                    <StatusChip status={view().source === 'queue' || view().source === 'queued' ? 'pending' : payload()?.reviewStatus}
                      label={view().source === 'queue' ? '本地待同步稿' : view().source === 'queued' ? '已入队待同步' : undefined} />
                    <Show when={view().source === 'server'}>
                      <span class="chip chip-accent"><IconCheck size={12} /> 已发布 v{payload()?.published?.version}</span>
                    </Show>
                    <span class="chip">草稿版本 v{view().version ?? '?'}</span>
                    <Show when={app.online()}>
                      <span class="chip"><IconRefresh size={12} /> {payload()?.updatedAt ? `更新于 ${timeAgo(payload().updatedAt)}` : ''}</span>
                    </Show>
                  </div>
                  <h2 style={{ 'font-size': '26px', 'margin-bottom': '16px', 'line-height': 1.4 }}>{view().title}</h2>
                  <div class="script-body">
                    <For each={view().body.split('\n')}>
                      {(para) => <Show when={para.trim()}><p>{para}</p></Show>}
                    </For>
                  </div>
                </Match>

                <Match when={editing()}>
                  <div class="editor-form">
                    <div class="field">
                      <label class="field-label">点位标题（{LANG_NAME[lang()]}）</label>
                      <input classList={{ input: true, error: !!formError() && !draftTitle().trim() }} value={draftTitle()}
                        onInput={(e) => setDraftTitle(e.currentTarget.value)} placeholder="请输入该语种的点位标题" />
                    </div>
                    <div class="field">
                      <label class="field-label">讲解词正文（支持换行分段）</label>
                      <textarea classList={{ textarea: true, error: !!formError() && !draftBody().trim() }} value={draftBody()}
                        onInput={(e) => setDraftBody(e.currentTarget.value)}
                        placeholder="请输入讲解词；每段之间空一行或直接换行分段。" spellcheck={false} />
                      <div class="char-count">{draftBody().length} 字 · 标题 {draftTitle().length} 字</div>
                    </div>
                    <Show when={formError()}><div class="login-error" style={{ marginBottom: 12 }}><IconAlert size={15} />{formError()}</div></Show>
                    <div class="flex gap-8 wrap items-center">
                      <button class="btn btn-success" onClick={save}><IconCheck size={16} /> 保存到同步队列</button>
                      <button class="btn btn-ghost" onClick={cancelEdit}><IconClose size={16} /> 取消</button>
                      <span class="tiny muted" style={{ 'margin-left': 'auto' }}>
                        基准版本 v{payload()?.version ?? '?'} · 若他人已修改该语种，同步时将弹出逐条对比
                      </span>
                    </div>
                  </div>
                </Match>
              </Switch>
            </div>
          </div>

          <aside class="detail-side">
            <div class="card">
              <div class="card-title"><IconDatabase size={16} /> 发布与版本</div>
              <div class="req-meta-grid" style={{ 'grid-template-columns': '1fr' }}>
                <div class="mi"><b>当前草稿版本</b><span>v{payload()?.version ?? '—'}</span></div>
                <div class="mi"><b>最近发布版本</b><span>v{payload()?.published?.version ?? '—'}</span></div>
                <div class="mi"><b>发布时间</b><span>{fmtDateTime(payload()?.published?.publishedAt)}</span></div>
                <div class="mi"><b>内容缓存</b>
                  <span style={{ color: fromCache() ? 'var(--accent)' : 'var(--muted)' }}>{fromCache() ? '来自 IndexedDB/SW 缓存' : '已写入本地缓存'}</span>
                </div>
              </div>
            </div>

            <div class="card">
              <div class="card-title"><IconQueue size={16} /> 本点位队列（{keyOps().length}）</div>
              <Show when={keyOps().length === 0}><p class="small muted">该点位该语种暂无本地改动。</p></Show>
              <div class="queue-mini">
                <For each={keyOps().slice(0, 6)}>
                  {(o) => (
                    <div classList={{ 'queue-mini-item': true, conflict: o.status === 'conflict' }}>
                      <div class="flex items-center gap-8">
                        <StatusChip status={o.status} />
                        <span class="tiny muted" style={{ 'margin-left': 'auto' }}>#{o.seq}</span>
                      </div>
                      <div class="small clamp-2 mt-8" style={{ 'font-weight': 600 }}>{o.title}</div>
                      <div class="tiny muted mt-8">{timeAgo(o.createdAt)}{o.offline ? ' · 离线创建' : ''}</div>
                      <Show when={o.status === 'conflict'}>
                        <button class="btn btn-xs btn-danger mt-8" onClick={() => app.openConflict(o.opId)}><IconMerge size={13} /> 处理冲突</button>
                      </Show>
                    </div>
                  )}
                </For>
              </div>
              <Show when={app.unsyncedCount() > 0}>
                <button class="btn btn-soft btn-sm btn-block mt-12" onClick={() => app.setQueueOpen(true)}>打开完整队列</button>
              </Show>
            </div>

            <div class="card">
              <div class="card-title"><IconClock size={16} /> 讲解员提示</div>
              <p class="small muted" style={{ 'line-height': 1.9 }}>
                展厅网络不稳定时可放心编辑：所有修改先存本机。恢复网络后系统按保存顺序重放；若同一讲解词被其他人改过，会先请你逐条合并，绝不会静默覆盖。
              </p>
            </div>
          </aside>
        </div>
      </Show>
    </div>
  );
}

function EmptyLoadError({ message, onRetry }) {
  return (
    <div class="empty">
      <div class="empty-icon"><IconAlert size={28} /></div>
      <div><b>内容加载失败</b><div class="small mt-8">{message}</div></div>
      <button class="btn btn-primary mt-12" onClick={onRetry}><IconRefresh size={15} /> 重试</button>
    </div>
  );
}

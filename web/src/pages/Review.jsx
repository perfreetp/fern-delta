// 审核台（审核员）：浏览全部改动单；识别“离线补发”及其原始提交时间；
// 查看与已发布版本的逐条对比；发布最新待审改动，或填写意见退回。
import { createSignal, onMount, createEffect, For, Show } from 'solid-js';
import { useApp } from '../store';
import { api } from '../lib/api';
import { StatusChip, LoadingRow, EmptyState, Modal } from '../components/ui';
import { DiffView } from '../components/DiffView';
import {
  IconReview, IconSearch, IconCheck, IconClose, IconAlert, IconDatabase,
  IconClock, IconHistory, IconRefresh, IconMerge, IconChevronRight, IconEye,
} from '../components/icons';
import { fmtDateTime, timeAgo } from '../lib/format';

const STATUS_TABS = [
  { code: 'pending', label: '待审核' },
  { code: 'published', label: '已发布' },
  { code: 'rejected', label: '已退回' },
  { code: 'conflict', label: '冲突单' },
  { code: 'all', label: '全部' },
];
const SOURCE_TABS = [
  { code: 'all', label: '全部来源' },
  { code: 'offline_replay', label: '离线补发' },
  { code: 'online', label: '在线提交' },
];
const LANGS = [
  { code: 'all', name: '全部语种' },
  { code: 'zh', name: '中文' },
  { code: 'en', name: 'English' },
  { code: 'ja', name: '日本語' },
];

export default function Review() {
  const app = useApp();
  const [items, setItems] = createSignal([]);
  const [halls, setHalls] = createSignal([]);
  const [loading, setLoading] = createSignal(true);
  const [status, setStatus] = createSignal('pending');
  const [source, setSource] = createSignal('all');
  const [lang, setLang] = createSignal('all');
  const [hallId, setHallId] = createSignal('all');
  const [qInput, setQInput] = createSignal('');
  const [q, setQ] = createSignal('');

  const [detail, setDetail] = createSignal(null);
  const [modalOpen, setModalOpen] = createSignal(false);
  const [mode, setMode] = createSignal('view');
  const [note, setNote] = createSignal('');
  const [busy, setBusy] = createSignal(false);

  async function load() {
    setLoading(true);
    try {
      const data = await api.reviewList({
        status: status(), source: source(), lang: lang(), hallId: hallId(), q: q(),
      });
      setItems(data.items);
    } catch (e) {
      app.pushToast('error', '审核列表加载失败：' + e.message);
    } finally {
      setLoading(false);
    }
  }

  onMount(async () => {
    try {
      const h = await api.halls();
      setHalls(h.halls);
    } catch { /* ignore */ }
    load();
  });

  createEffect(() => {
    void status(); void source(); void lang(); void hallId();
    load();
  });

  // 每个 点位+语种 下最新的待审单（后端同样强制）
  const latestPendingIds = () => {
    const map = new Map();
    for (const r of items()) {
      if (r.status !== 'pending') continue;
      const key = `${r.pointId}:${r.lang}`;
      const cur = map.get(key);
      if (!cur || (r.resultVersion || 0) > (cur.resultVersion || 0) || r.id > cur.id) map.set(key, r);
    }
    return new Set([...map.values()].map((r) => r.id));
  };
  const isLatest = (r) => latestPendingIds().has(r.id);

  async function fetchDetail(r) {
    try {
      const d = await api.reviewDetail(r.id);
      setDetail(d);
    } catch (e) {
      app.pushToast('error', '详情加载失败：' + e.message);
    }
  }

  function openView(r) {
    setDetail({ request: r, current: null });
    setMode('view');
    setNote('');
    setModalOpen(true);
    fetchDetail(r);
  }
  function quickPublish(r) {
    setDetail({ request: r, current: null });
    setMode('publish');
    setNote('');
    setModalOpen(true);
    fetchDetail(r);
  }
  function quickReject(r) {
    setDetail({ request: r, current: null });
    setMode('reject');
    setNote('');
    setModalOpen(true);
    fetchDetail(r);
  }
  function closeModal() {
    if (busy()) return;
    setModalOpen(false);
  }

  async function doPublish() {
    const r = detail()?.request;
    if (!r) return;
    setBusy(true);
    try {
      const res = await api.publish(r.id);
      app.pushToast('success', `已发布「${r.pointCode} · ${r.lang.toUpperCase()}」v${res.publishedVersion}`);
      setModalOpen(false);
      await load();
    } catch (e) {
      app.pushToast('error', '发布失败：' + (e.data?.error || e.message));
      setMode('view');
    } finally {
      setBusy(false);
    }
  }

  async function doReject() {
    const r = detail()?.request;
    const n = note().trim();
    if (n.length < 2) {
      app.pushToast('error', '请填写至少 2 个字的退回意见');
      return;
    }
    setBusy(true);
    try {
      await api.reject(r.id, n);
      app.pushToast('success', `已退回「${r.pointCode} · ${r.lang.toUpperCase()}」，讲解员将看到审核意见`);
      setModalOpen(false);
      await load();
    } catch (e) {
      app.pushToast('error', '退回失败：' + (e.data?.error || e.message));
      setMode('view');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div class="page-head">
        <div>
          <h1 class="page-title"><IconReview size={24} style={{ color: 'var(--purple)' }} /> 审核台</h1>
          <div class="page-sub">审核讲解员的点位描述与多语种改动；离线补发会标注原始提交时间。发布后内容进入缓存，供离线设备读取。</div>
        </div>
        <button class="btn btn-ghost" onClick={load} disabled={loading()}><IconRefresh size={16} /> 刷新</button>
      </div>

      <div class="card mb-16" style={{ display: 'grid', gap: 12 }}>
        <div class="flex gap-8 wrap items-center">
          <div class="seg">
            <For each={STATUS_TABS}>
              {(t) => <button classList={{ active: status() === t.code }} onClick={() => setStatus(t.code)}>{t.label}</button>}
            </For>
          </div>
          <div class="seg">
            <For each={SOURCE_TABS}>
              {(t) => <button classList={{ active: source() === t.code }} onClick={() => setSource(t.code)}>{t.label}</button>}
            </For>
          </div>
        </div>
        <div class="filter-bar" style={{ 'margin-bottom': 0 }}>
          <div class="search-box">
            <span class="search-icon"><IconSearch size={17} /></span>
            <input class="input" placeholder="搜索标题 / 正文 / 点位编号 / 讲解员…" value={qInput()}
              onInput={(e) => setQInput(e.currentTarget.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') setQ(qInput().trim()); }} />
          </div>
          <button class="btn btn-ghost" onClick={() => setQ(qInput().trim())}><IconSearch size={15} /> 搜索</button>
          <select class="select" style={{ width: 'auto' }} value={hallId()} onChange={(e) => setHallId(e.currentTarget.value)} aria-label="按展厅筛选">
            <option value="all">全部展厅</option>
            <For each={halls()}>{(h) => <option value={h.id}>{h.name}</option>}</For>
          </select>
          <select class="select" style={{ width: 'auto' }} value={lang()} onChange={(e) => setLang(e.currentTarget.value)} aria-label="按语种筛选">
            <For each={LANGS}>{(l) => <option value={l.code}>{l.name}</option>}</For>
          </select>
        </div>
      </div>

      <Show when={loading()}><LoadingRow text="加载审核列表…" /></Show>

      <Show when={!loading() && items().length === 0}>
        <EmptyState icon={<IconReview size={28} />} title="没有符合条件的改动单" desc="切换状态或筛选条件，或等待讲解员提交。" />
      </Show>

      <div class="review-list">
        <For each={items()}>
          {(r) => (
            <article class={`req-card is-${r.status}`}>
              <div class="req-top">
                <StatusChip status={r.status} />
                <span class="chip chip-primary">{r.lang.toUpperCase()} · {r.lang === 'zh' ? '中文' : r.lang === 'en' ? 'English' : '日本語'}</span>
                <span class="chip">{r.pointCode} · {r.hallName}</span>
                <Show when={r.source === 'offline_replay'}>
                  <span class="offline-tag" title={`讲解员原始保存时间：${fmtDateTime(r.clientCreatedAt)}；服务端接收：${fmtDateTime(r.receivedAt)}`}>
                    <IconDatabase size={13} /> 离线补发
                  </span>
                </Show>
                <span style={{ 'margin-left': 'auto' }} class="tiny muted">#{r.id} · base v{r.baseVersion} → 草稿 v{r.resultVersion ?? '—'}</span>
              </div>

              <h3 class="req-title">{r.title}</h3>
              <p class="req-body clamp-3">{r.body}</p>

              <div class="req-meta-grid">
                <div class="mi"><b>讲解员</b><span>{r.authorName}（{r.authorUsername}）</span></div>
                <div class="mi"><b><IconClock size={11} /> 原始提交时间</b><span title={fmtDateTime(r.clientCreatedAt)}>{fmtDateTime(r.clientCreatedAt)}（{timeAgo(r.clientCreatedAt)}）</span></div>
                <div class="mi"><b><IconHistory size={11} /> 服务端接收</b><span>{fmtDateTime(r.receivedAt)}</span></div>
                <Show when={r.reviewedAt}><div class="mi"><b>审核时间</b><span>{fmtDateTime(r.reviewedAt)}</span></div></Show>
                <Show when={r.status === 'rejected' && r.reviewNote}>
                  <div class="mi" style={{ 'grid-column': '1 / -1' }}><b style={{ color: 'var(--danger)' }}>退回意见</b><span style={{ color: 'var(--danger-dark)' }}>{r.reviewNote}</span></div>
                </Show>
              </div>

              <div class="req-actions">
                <button class="btn btn-sm btn-ghost" onClick={() => openView(r)}><IconEye size={15} /> 查看逐条对比</button>
                <Show when={r.status === 'pending'}>
                  <Show when={isLatest(r)} fallback={
                    <span class="tiny" style={{ color: 'var(--warn-dark)', 'font-weight': 600, display: 'inline-flex', gap: 5, 'align-items': 'center' }}>
                      <IconAlert size={13} /> 该点位/语种已有更新的待审改动，请审核最新一条
                    </span>
                  }>
                    <button class="btn btn-sm btn-danger-soft" onClick={() => quickReject(r)}><IconClose size={14} /> 退回</button>
                    <button class="btn btn-sm btn-success" onClick={() => quickPublish(r)}><IconCheck size={14} /> 发布</button>
                  </Show>
                </Show>
                <Show when={r.status === 'conflict'}>
                  <span class="tiny" style={{ color: 'var(--danger-dark)', 'font-weight': 700, display: 'inline-flex', gap: 5, 'align-items': 'center' }}>
                    <IconMerge size={14} /> 讲解员侧冲突未合并，处理后会生成新的改动单
                  </span>
                </Show>
                <span style={{ flex: 1 }} />
                <button class="btn btn-xs btn-ghost" onClick={() => openView(r)}>详情 <IconChevronRight size={13} /></button>
              </div>
            </article>
          )}
        </For>
      </div>

      <Modal
        open={modalOpen()}
        size="lg"
        title={mode() === 'publish' ? '确认发布改动' : mode() === 'reject' ? '退回改动并填写意见' : '改动详情与逐条对比'}
        sub={detail()?.request ? `${detail().request.pointCode} · ${detail().request.title}` : ''}
        onClose={closeModal}
      >
        <Show when={detail()?.request}>
          <ReviewModalBody
            detail={detail()}
            mode={mode()}
            note={note()}
            setNote={setNote}
            busy={busy()}
            onSwitchMode={setMode}
            onPublish={doPublish}
            onReject={doReject}
          />
        </Show>
      </Modal>
    </div>
  );
}

function ReviewModalBody(props) {
  const r = () => props.detail.request;
  const cur = () => props.detail.current;

  return (
    <div>
      <div class="req-meta-grid mb-16">
        <div class="mi"><b>状态</b><span><StatusChip status={r().status} /></span></div>
        <div class="mi"><b>来源</b>
          <span>
            {r().source === 'offline_replay'
              ? <span class="offline-tag"><IconDatabase size={12} /> 离线补发 · 原提交 {fmtDateTime(r().clientCreatedAt)}</span>
              : '在线提交'}
          </span>
        </div>
        <div class="mi"><b>讲解员</b><span>{r().authorName}</span></div>
        <div class="mi"><b>版本链路</b><span>base v{r().baseVersion} → 草稿 v{r().resultVersion ?? '—'}</span></div>
      </div>

      <Show when={props.mode === 'view'}>
        <div class="detail-diff-title"><IconHistory size={16} /> 标题对比（当前已发布 → 本次改动）</div>
        <DiffView oldText={cur()?.published?.title || '（尚无已发布标题）'} newText={r().title} oldLabel="当前已发布标题" newLabel="本次改动标题" />
        <div class="detail-diff-title"><IconHistory size={16} /> 正文逐行对比（当前已发布 → 本次改动）</div>
        <div style={{ 'max-height': '42vh', overflow: 'auto', 'border-radius': 10 }}>
          <DiffView oldText={cur()?.published?.body || '（尚无已发布正文）'} newText={r().body} oldLabel="当前已发布正文" newLabel="本次改动正文" />
        </div>

        <Show when={r().status === 'rejected' && r().reviewNote}>
          <div class="alert-banner warn mt-16" style={{ 'margin-bottom': 0 }}>
            <span class="alert-icon"><IconAlert size={18} /></span>
            <div class="alert-body"><b>退回意见</b><p>{r().reviewNote}</p></div>
          </div>
        </Show>

        <Show when={r().status === 'pending'}>
          <div class="conflict-footer-bar" style={{ position: 'static', margin: '18px -22px -18px' }}>
            <span class="tiny muted">发布后该版本进入正式内容与离线缓存；退回需填写意见。</span>
            <span style={{ flex: 1 }} />
            <button class="btn btn-danger-soft" onClick={() => props.onSwitchMode('reject')}><IconClose size={15} /> 退回</button>
            <button class="btn btn-success" onClick={() => props.onSwitchMode('publish')}><IconCheck size={16} /> 通过并发布</button>
          </div>
        </Show>
      </Show>

      <Show when={props.mode === 'publish'}>
        <div class="conflict-intro" style={{ background: 'var(--success-soft)', borderColor: '#bbf7d0', color: 'var(--success)' }}>
          <IconCheck size={18} />
          <div>确认发布 <b>{r().pointCode} · {r().lang.toUpperCase()}</b> 的这次改动？发布后讲解员端与离线缓存将以 v{r().resultVersion ?? cur()?.version} 为最新正式版本。</div>
        </div>
        <div class="conflict-footer-bar" style={{ position: 'static', margin: '18px -22px -18px' }}>
          <button class="btn btn-ghost" onClick={() => props.onSwitchMode('view')} disabled={props.busy}>返回对比</button>
          <span style={{ flex: 1 }} />
          <button class="btn btn-success" onClick={props.onPublish} disabled={props.busy}>
            {props.busy ? <span class="spinner" /> : <IconCheck size={16} />} 确认发布
          </button>
        </div>
      </Show>

      <Show when={props.mode === 'reject'}>
        <div class="field">
          <label class="field-label">退回意见（讲解员可见，必填）</label>
          <textarea class="textarea" rows={5} placeholder="例如：英文术语请统一为官方译法，请核对后重新提交。"
            value={props.note} onInput={(e) => props.setNote(e.currentTarget.value)} />
          <div class="char-count">{props.note.length}/500</div>
        </div>
        <div class="conflict-footer-bar" style={{ position: 'static', margin: '18px -22px -18px' }}>
          <button class="btn btn-ghost" onClick={() => props.onSwitchMode('view')} disabled={props.busy}>返回对比</button>
          <span style={{ flex: 1 }} />
          <button class="btn btn-danger" onClick={props.onReject} disabled={props.busy || props.note.trim().length < 2}>
            {props.busy ? <span class="spinner" /> : <IconClose size={16} />} 确认退回
          </button>
        </div>
      </Show>
    </div>
  );
}

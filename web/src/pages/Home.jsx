// 首页：超时队列提醒（>24h）、同步状态、角色化待办、展厅概览、离线工作流说明。
import { createSignal, onMount, Show, For } from 'solid-js';
import { useApp } from '../store';
import { navigate } from '../lib/router';
import { loadPoints } from '../lib/data';
import { api } from '../lib/api';
import { fmtDateTime, timeAgo, ageHours, STALE_HOURS } from '../lib/format';
import { StatusChip, LoadingRow, EmptyState } from '../components/ui';
import {
  IconClock, IconQueue, IconMerge, IconDatabase, IconCloudUp, IconAlert,
  IconPin, IconChevronRight, IconReview, IconHistory, IconShield, IconSpark,
} from '../components/icons';

function StatCard(props) {
  return (
    <div class="card stat-card hoverable" onClick={props.onClick} role={props.onClick ? 'button' : undefined}>
      <span class="stat-icon" style={{ background: props.bg, color: props.fg }}>{props.icon}</span>
      <div style={{ 'min-width': 0 }}>
        <div class="stat-value">{props.value}</div>
        <div class="stat-label">{props.label}</div>
      </div>
    </div>
  );
}

export default function Home() {
  const app = useApp();
  const user = () => app.user();
  const isReviewer = () => user()?.role === 'reviewer';

  const [pointsData, setPointsData] = createSignal(null);
  const [fromCache, setFromCache] = createSignal(false);
  const [myReqs, setMyReqs] = createSignal([]);
  const [stats, setStats] = createSignal(null);
  const [recentPending, setRecentPending] = createSignal([]);
  const [loading, setLoading] = createSignal(true);

  onMount(async () => {
    try {
      const pd = await loadPoints();
      setPointsData(pd);
      setFromCache(!!pd.fromCache);
    } catch { /* 无缓存且离线 */ }
    try {
      if (isReviewer()) {
        const [st, rl] = await Promise.all([api.stats(), api.reviewList({ status: 'pending' })]);
        setStats(st);
        setRecentPending(rl.items.slice(0, 6));
      } else {
        const mr = await api.myRequests();
        setMyReqs(mr.items.slice(0, 8));
      }
    } catch { /* 离线时服务端数据不可用，本地队列状态仍由 store 展示 */ }
    setLoading(false);
  });

  const staleList = () => app.staleOps();
  const oldestStale = () => {
    const list = staleList();
    if (!list.length) return null;
    return list.reduce(
      (oldest, o) => (!oldest || new Date(o.createdAt).getTime() < new Date(oldest).getTime() ? o.createdAt : oldest),
      null
    );
  };
  const halls = () => pointsData()?.halls || [];
  const pointsByHall = (hid) => (pointsData()?.items || []).filter((p) => p.hallId === hid).length;

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 6) return '夜深了';
    if (h < 12) return '上午好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  };

  return (
    <div>
      <div class="page-head">
        <div>
          <h1 class="page-title">{greeting()}，{user()?.name}</h1>
          <div class="page-sub">
            {isReviewer() ? '审核台概览：发布讲解员的改动，或退回并填写意见。' : '今天也要让每一段讲解词准确、鲜活。离线编辑会自动进入同步队列。'}
          </div>
        </div>
        <div class="flex gap-8 wrap">
          {isReviewer() ? (
            <button class="btn btn-primary" onClick={() => navigate('/review')}><IconReview size={16} /> 进入审核台</button>
          ) : (
            <button class="btn btn-primary" onClick={() => navigate('/points')}><IconPin size={16} /> 打开点位列表</button>
          )}
          <button class="btn btn-ghost" onClick={() => app.setQueueOpen(true)}><IconQueue size={16} /> 同步队列{app.unsyncedCount() > 0 ? `（${app.unsyncedCount()}）` : ''}</button>
        </div>
      </div>

      {/* 超过 24 小时未同步提醒 */}
      <Show when={staleList().length > 0}>
        <div class="alert-banner danger" role="alert">
          <span class="alert-icon"><IconClock size={22} /></span>
          <div class="alert-body">
            <b>{staleList().length} 条改动在队列中超过 {STALE_HOURS} 小时仍未同步</b>
            <p>最早一条保存于 {oldestStale() ? fmtDateTime(oldestStale()) : '—'}（{oldestStale() ? timeAgo(oldestStale()) : ''}）。请尽快联网重放，避免讲解内容长期停留在本机。</p>
          </div>
          <button class="btn btn-danger btn-sm" onClick={() => app.setQueueOpen(true)}>查看队列</button>
          <button class="btn btn-ghost btn-sm" onClick={() => app.flush()} disabled={app.syncing()}><IconCloudUp size={14} /> 立即同步</button>
        </div>
      </Show>

      {/* 冲突醒目提醒 */}
      <Show when={app.conflictCount() > 0}>
        <div class="alert-banner" style={{ background: 'var(--danger-soft)', 'border-color': '#fca5a5', color: 'var(--danger-dark)' }} role="alert">
          <span class="alert-icon"><IconMerge size={22} /></span>
          <div class="alert-body">
            <b>{app.conflictCount()} 条讲解词存在双方修改冲突，尚未处理</b>
            <p>冲突条目已在队列中标红，不会被静默覆盖；请逐条对比并选择保留或手工合并。</p>
          </div>
          <button class="btn btn-danger btn-sm" onClick={() => app.setQueueOpen(true)}>去处理</button>
        </div>
      </Show>

      {/* 状态卡片 */}
      <div class="grid grid-4 mb-16">
        <StatCard
          icon={<IconQueue size={24} />}
          bg="var(--primary-soft)" fg="var(--primary-dark)"
          value={app.unsyncedCount()}
          label="未同步条目（角标同数）"
          onClick={() => app.setQueueOpen(true)}
        />
        <StatCard
          icon={<IconMerge size={24} />}
          bg="var(--danger-soft)" fg="var(--danger-dark)"
          value={app.conflictCount()}
          label="待处理冲突"
          onClick={() => app.setQueueOpen(true)}
        />
        <StatCard
          icon={<IconDatabase size={24} />}
          bg="var(--accent-soft)" fg="#0f766e"
          value={app.cacheCount()}
          label="本地缓存讲解页"
          onClick={() => navigate('/points')}
        />
        <StatCard
          icon={app.online() ? <IconCloudUp size={24} /> : <IconAlert size={24} />}
          bg={app.online() ? 'var(--success-soft)' : 'var(--warn-soft)'}
          fg={app.online() ? 'var(--success)' : 'var(--warn-dark)'}
          value={app.syncing() ? '同步中' : app.online() ? '在线' : '离线'}
          label={app.lastSyncAt() ? `上次同步 ${timeAgo(app.lastSyncAt())}` : '尚未完成同步'}
        />
      </div>

      <div class="home-grid">
        {/* 左列 */}
        <div style={{ display: 'grid', gap: 16 }}>
          <Show when={isReviewer() && stats()}>
            <div class="card">
              <div class="card-title"><IconShield size={17} style={{ color: 'var(--purple)' }} /> 审核工作台概览</div>
              <div class="grid grid-4" style={{ gap: 10 }}>
                <div style={{ background: 'var(--warn-soft)', borderRadius: 12, padding: '12px 14px' }}>
                  <div class="stat-value" style={{ color: 'var(--warn-dark)' }}>{stats().pending}</div>
                  <div class="stat-label">待审核</div>
                </div>
                <div style={{ background: 'var(--purple-soft)', borderRadius: 12, padding: '12px 14px' }}>
                  <div class="stat-value" style={{ color: 'var(--purple)' }}>{stats().offlinePending}</div>
                  <div class="stat-label">其中离线补发</div>
                </div>
                <div style={{ background: 'var(--danger-soft)', borderRadius: 12, padding: '12px 14px' }}>
                  <div class="stat-value" style={{ color: 'var(--danger-dark)' }}>{stats().conflict}</div>
                  <div class="stat-label">服务端冲突单</div>
                </div>
                <div style={{ background: 'var(--success-soft)', borderRadius: 12, padding: '12px 14px' }}>
                  <div class="stat-value" style={{ color: 'var(--success)' }}>{stats().published}</div>
                  <div class="stat-label">已发布改动</div>
                </div>
              </div>
              <button class="btn btn-primary mt-16" onClick={() => navigate('/review')}><IconReview size={16} /> 前往审核台处理</button>
            </div>

            <div class="card">
              <div class="card-title"><IconHistory size={17} /> 最新待审改动（含离线补发）</div>
              <Show when={recentPending().length === 0}><EmptyState title="暂无待审改动" desc="讲解员提交或离线补发的改动会出现在这里。" /></Show>
              <For each={recentPending()}>
                {(r) => (
                  <div class="mini-req" style={{ cursor: 'pointer' }} onClick={() => navigate('/review')}>
                    <span class="mr-title">{r.pointCode} · {r.title}</span>
                    <Show when={r.source === 'offline_replay'}><span class="offline-tag">离线补发</span></Show>
                    <StatusChip status="pending" />
                    <IconChevronRight size={16} style={{ color: 'var(--muted-2)' }} />
                  </div>
                )}
              </For>
            </div>
          </Show>

          <Show when={!isReviewer()}>
            <div class="card">
              <div class="card-title"><IconHistory size={17} /> 我的最近改动
                <button class="btn btn-xs btn-ghost" style={{ 'margin-left': 'auto' }} onClick={() => app.setQueueOpen(true)}>本地队列</button>
              </div>
              <Show when={loading()}><LoadingRow text="加载我的改动…" /></Show>
              <Show when={!loading() && myReqs().length === 0}>
                <EmptyState title="还没有提交过改动" desc="去点位列表打开任意点位，点击“编辑讲解”开始。" />
              </Show>
              <For each={myReqs()}>
                {(r) => (
                  <div class="mini-req">
                    <div style={{ 'min-width': 0, flex: 1 }}>
                      <div class="mr-title">{r.pointCode} · {r.title}</div>
                      <div class="tiny muted">
                        {r.lang.toUpperCase()} · 提交于 {fmtDateTime(r.clientCreatedAt)}
                        <Show when={r.source === 'offline_replay'}> · <span style={{ color: 'var(--purple)', 'font-weight': 700 }}>离线补发</span></Show>
                        <Show when={r.status === 'rejected' && r.reviewNote}> · <span style={{ color: 'var(--danger)' }}>退回意见：{r.reviewNote}</span></Show>
                      </div>
                    </div>
                    <StatusChip status={r.status} />
                  </div>
                )}
              </For>
            </div>
          </Show>

          {/* 工作流说明 */}
          <div class="card">
            <div class="card-title"><IconSpark size={17} style={{ color: 'var(--primary)' }} /> 离线工作流</div>
            <div class="grid grid-3" style={{ gap: 12 }}>
              <div style={{ background: 'var(--surface-2)', borderRadius: 12, padding: 14 }}>
                <b class="small">1 · 预缓存</b>
                <p class="small muted mt-8">登录后自动拉取全部点位与三语讲解页；Service Worker 预缓存应用外壳并运行时缓存数据，发布内容下次离线可读。</p>
              </div>
              <div style={{ background: 'var(--surface-2)', borderRadius: 12, padding: 14 }}>
                <b class="small">2 · 离线编辑与队列</b>
                <p class="small muted mt-8">断网照常打开已访问点位并修改，改动写入 IndexedDB 队列，角标实时显示未同步条数；超过 24 小时首页提醒。</p>
              </div>
              <div style={{ background: 'var(--surface-2)', borderRadius: 12, padding: 14 }}>
                <b class="small">3 · 重放与冲突</b>
                <p class="small muted mt-8">联网后按序幂等重放并带回版本号；双方同改时弹出逐条对比，保留一侧或手工合并，未处理冲突标红不覆盖。</p>
              </div>
            </div>
          </div>
        </div>

        {/* 右列：展厅概览 */}
        <div style={{ display: 'grid', gap: 16 }}>
          <div class="card">
            <div class="card-title"><IconPin size={17} /> 展厅与点位</div>
            <Show when={loading() && !pointsData()}><LoadingRow text="加载展厅…" /></Show>
            <Show when={pointsData()}>
              <Show when={fromCache()}><div class="chip chip-accent mb-12"><IconDatabase size={12} /> 当前展示本地缓存列表</div></Show>
              <div class="hall-list">
                <For each={halls()}>
                  {(h, idx) => (
                    <div class="hall-row" onClick={() => navigate(`/points?hallId=${h.id}`)}>
                      <span class="hall-num">{String(idx() + 1).padStart(2, '0')}</span>
                      <span class="grow">
                        <b>{h.name}</b>
                        <div class="tiny muted">{h.code} · {pointsByHall(h.id)} 个点位 · 中/英/日</div>
                      </span>
                      <IconChevronRight size={18} style={{ color: 'var(--muted-2)' }} />
                    </div>
                  )}
                </For>
              </div>
              <button class="btn btn-soft btn-block mt-16" onClick={() => navigate('/points')}>查看全部点位</button>
            </Show>
          </div>

          <div class="card" style={{ background: 'linear-gradient(135deg,#1e3a8a,#0e7490)', color: '#fff', border: 'none' }}>
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 6, display: 'flex', gap: 8, 'align-items': 'center' }}>
              <IconShield size={18} /> 双角色协作
            </div>
            <p class="small" style={{ color: 'rgba(255,255,255,.85)', 'line-height': 1.8 }}>
              讲解员负责点位描述与语种版本；审核员在审核台查看每条改动（含离线补发的原始提交时间），执行发布或退回。发布后的内容进入缓存，展厅离线设备下次即可读取。
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

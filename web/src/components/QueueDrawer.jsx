// 全局同步队列抽屉：IndexedDB outbox 的可视化 + 手动重放 / 重试 / 冲突入口 / 演示工具。
import { Show, For } from 'solid-js';
import { useApp } from '../store';
import { EmptyState, StatusChip } from './ui';
import {
  IconClose, IconCloudUp, IconRefresh, IconTrash, IconMerge, IconClock,
  IconAlert, IconCheck, IconQueue, IconDatabase,
} from './icons';
import { fmtDateTime, timeAgo, ageHours, STALE_HOURS } from '../lib/format';

function OpItem(props) {
  const app = useApp();
  const op = props.op;
  const stale = () => ['pending', 'error', 'conflict', 'syncing'].includes(op.status) && ageHours(op.createdAt) > STALE_HOURS;

  return (
    <div class={`op-item status-${op.status}`}>
      <div class="op-top">
        <span class="chip chip-primary">{op.langName || op.lang}</span>
        <StatusChip status={op.status} />
        <Show when={op.offline}><span class="chip chip-purple"><IconDatabase size={12} />离线创建</span></Show>
        <Show when={stale()}><span class="chip chip-danger"><IconClock size={12} />已超 24 小时</span></Show>
        <span class="tiny muted" style={{ 'margin-left': 'auto' }}># {op.seq}</span>
      </div>

      <div class="op-title">{op.title || `点位 ${op.pointId}`}</div>

      <div class="op-meta">
        <span>点位 #{op.pointId}{op.pointTitle ? ` · ${op.pointTitle}` : ''}</span>
        <span title={fmtDateTime(op.createdAt)}>保存于 {timeAgo(op.createdAt)}</span>
        <Show when={op.status === 'done' && op.serverVersion != null}>
          <span style={{ color: 'var(--success)', 'font-weight': 700 }}><IconCheck size={12} /> 服务端版本 v{op.serverVersion}</span>
        </Show>
        <Show when={op.status === 'resolved'}>
          <span style={{ color: 'var(--accent)', 'font-weight': 700 }}><IconCheck size={12} /> 冲突已解决{op.resolution === 'keep-server' ? '（保留服务端）' : ''}</span>
        </Show>
      </div>

      <Show when={op.status === 'conflict' && op.conflict?.server}>
        <div class="op-error" style={{ background: 'var(--danger-soft)', color: 'var(--danger-dark)' }}>
          <IconAlert size={14} /> 服务端已更新到 v{op.conflict.server.version}（{op.conflict.server.title}），需要逐条对比合并。
        </div>
      </Show>

      <Show when={op.status === 'error' && op.lastError}>
        <div class="op-error"><IconAlert size={14} /> {op.lastError}</div>
      </Show>

      <div class="op-actions">
        <Show when={op.status === 'conflict'}>
          <button class="btn btn-sm btn-danger" onClick={() => app.openConflict(op.opId)}>
            <IconMerge size={14} /> 处理冲突（逐条对比）
          </button>
        </Show>
        <Show when={op.status === 'error'}>
          <button class="btn btn-sm btn-soft" onClick={() => app.retryOp(op.opId)}>
            <IconRefresh size={14} /> 重试（幂等）
          </button>
        </Show>
        <Show when={op.status === 'pending' || op.status === 'syncing'}>
          <span class="small muted" style={{ display: 'inline-flex', 'align-items': 'center', gap: 6 }}>
            {op.status === 'syncing' ? <><span class="spinner dark" /> 正在按顺序重放…</> : <><IconClock size={14} /> 等待联网同步</>}
          </span>
        </Show>
        <Show when={op.status === 'done' || op.status === 'resolved'}>
          <button class="btn btn-xs btn-ghost" onClick={() => app.deleteRecord(op.opId)}>
            <IconTrash size={13} /> 移除记录
          </button>
        </Show>
      </div>
    </div>
  );
}

export default function QueueDrawer() {
  const app = useApp();
  const sorted = () => [...app.ops()].sort((a, b) => (b.seq || 0) - (a.seq || 0));
  const terminalCount = () => app.ops().filter((o) => o.status === 'done' || o.status === 'resolved').length;

  return (
    <Show when={app.queueOpen()}>
      <div class="overlay" onClick={() => app.setQueueOpen(false)} />
      <aside class="drawer" role="dialog" aria-label="待同步队列">
        <div class="drawer-head">
          <span style={{ color: 'var(--primary)' }}><IconQueue size={22} /></span>
          <h3>待同步队列</h3>
          <Show when={app.unsyncedCount() > 0}>
            <span class={`badge-count ${app.conflictCount() > 0 ? 'pulse' : 'amber'}`}>{app.unsyncedCount()}</span>
          </Show>
          <button class="icon-btn" aria-label="关闭队列" onClick={() => app.setQueueOpen(false)}><IconClose size={18} /></button>
        </div>

        <div class="drawer-body">
          <div class="card" style={{ padding: '12px 14px', display: 'grid', gap: 8 }}>
            <div class="flex items-center gap-8 wrap">
              <span class="chip chip-info">待发送 {app.queuedCount()}</span>
              <span class="chip chip-danger">冲突 {app.conflictCount()}</span>
              <span class="chip chip-success">已完成 {terminalCount()}</span>
              <span class="tiny muted" style={{ 'margin-left': 'auto' }}>
                {app.lastSyncAt() ? `上次同步 ${fmtDateTime(app.lastSyncAt())}` : '尚未同步'}
              </span>
            </div>
            <div class="small muted">
              恢复联网后按队列顺序重放；每条操作带客户端幂等 ID，重试不会写重；服务端版本号会带回本地。
            </div>
          </div>

          <Show when={app.ops().length === 0}>
            <EmptyState icon={<IconQueue size={28} />} title="队列为空" desc="在点位页编辑讲解内容后，改动会先保存在这里；断网也不会丢失。" />
          </Show>

          <For each={sorted()}>{(op) => <OpItem op={op} />}</For>

          <div class="demo-tools">
            <div class="dt-title">演示工具（验证超时提醒与冲突弹窗）</div>
            <button class="btn btn-sm btn-ghost btn-block" onClick={() => app.injectDemo('stale')}>
              <IconClock size={14} /> 注入一条 25 小时前的队列项
            </button>
            <button class="btn btn-sm btn-ghost btn-block" onClick={() => app.injectDemo('conflict')}>
              <IconMerge size={14} /> 注入一条基于旧版本的冲突改动
            </button>
          </div>
        </div>

        <div class="drawer-foot">
          <button class="btn btn-ghost" onClick={() => app.clearTerminal()} disabled={terminalCount() === 0}>
            <IconTrash size={15} /> 清理已完成
          </button>
          <span style={{ flex: 1 }} />
          <button
            class="btn btn-primary"
            onClick={() => app.flush()}
            disabled={app.syncing() || app.queuedCount() === 0}
          >
            {app.syncing() ? <span class="spinner" /> : <IconCloudUp size={16} />}
            {app.syncing() ? '同步中…' : '立即同步'}
          </button>
        </div>
      </aside>
    </Show>
  );
}

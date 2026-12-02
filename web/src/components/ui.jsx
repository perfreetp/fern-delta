// 通用 UI：Modal、ToastHost、状态芯片、空状态、加载行
import { Show, For } from 'solid-js';
import { useApp } from '../store';
import { IconClose, IconAlert, IconCheck, IconX, IconBell } from './icons';

export function Modal(props) {
  return (
    <Show when={props.open}>
      <div class="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && props.dismissable !== false) props.onClose?.(); }}>
        <div classList={{ modal: true, sm: props.size === 'sm' }} role="dialog" aria-modal="true">
          <div class="modal-head">
            <div style={{ 'min-width': '0' }}>
              <h3>{props.title}</h3>
              <Show when={props.sub}><div class="sub">{props.sub}</div></Show>
            </div>
            <button class="icon-btn modal-close" aria-label="关闭" onClick={props.onClose}>
              <IconClose size={18} />
            </button>
          </div>
          <div class="modal-body">{props.children}</div>
          <Show when={props.footer}>
            <div class="modal-foot">{props.footer}</div>
          </Show>
        </div>
      </div>
    </Show>
  );
}

const TOAST_ICON = {
  success: IconCheck,
  error: IconAlert,
  warn: IconAlert,
  info: IconBell,
};

export function ToastHost() {
  const app = useApp();
  return (
    <div class="toast-stack" aria-live="polite">
      <For each={app.toasts()}>
        {(t) => {
          const Icon = TOAST_ICON[t.type] || IconBell;
          return (
            <div class={`toast ${t.type}`}>
              <Icon size={17} />
              <div class="t-msg">{t.message}</div>
              <button class="t-close" aria-label="关闭通知" onClick={() => app.dismissToast(t.id)}><IconX size={14} /></button>
            </div>
          );
        }}
      </For>
    </div>
  );
}

const STATUS_META = {
  published: { label: '已发布', cls: 'chip-success' },
  pending: { label: '待审核', cls: 'chip-warn' },
  rejected: { label: '已退回', cls: 'chip-danger' },
  conflict: { label: '冲突待合并', cls: 'chip-danger' },
  resolved: { label: '冲突已解决', cls: 'chip-accent' },
  done: { label: '已同步', cls: 'chip-success' },
  syncing: { label: '同步中', cls: 'chip-info' },
  error: { label: '同步失败', cls: 'chip-danger' },
  none: { label: '无内容', cls: 'chip-ghost' },
};

export function StatusChip(props) {
  const meta = () => STATUS_META[props.status] || { label: props.status || '未知', cls: 'chip' };
  return (
    <span class={`chip ${meta().cls}`}>
      <Show when={props.dot !== false}><span class="dot" /></Show>
      {props.label || meta().label}
    </span>
  );
}

export function LangChip(props) {
  const map = { zh: '中文', en: 'English', ja: '日本語' };
  return <span class="chip chip-primary">{props.name || map[props.lang] || props.lang}</span>;
}

export function EmptyState(props) {
  return (
    <div class="empty">
      <div class="empty-icon">{props.icon || <IconBell size={28} />}</div>
      <div>
        <div style={{ 'font-weight': '700', color: 'var(--text-2)', 'font-size': '15px' }}>{props.title || '暂无数据'}</div>
        <Show when={props.desc}><div class="small mt-8">{props.desc}</div></Show>
      </div>
      {props.children}
    </div>
  );
}

export function LoadingRow(props) {
  return (
    <div class="loading-row">
      <span class="spinner dark" />
      <span>{props.text || '加载中…'}</span>
    </div>
  );
}

export function Spinner({ dark } = {}) {
  return <span classList={{ spinner: true, dark: !!dark }} />;
}

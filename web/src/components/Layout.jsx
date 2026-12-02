// 应用外壳：顶栏导航 + 在线状态 + 同步角标 + 队列抽屉 + 冲突弹窗 + Toast。
import { Show, For } from 'solid-js';
import { useApp } from '../store';
import { useRoute, navigate } from '../lib/router';
import QueueDrawer from './QueueDrawer';
import ConflictModal from './ConflictModal';
import { ToastHost } from './ui';
import { IconHome, IconPin, IconReview, IconQueue, IconWifi, IconWifiOff, IconLogout, IconAlert } from './icons';

const NAV = [
  { path: '/', label: '首页', icon: IconHome, match: (p) => p === '/' },
  { path: '/points', label: '点位列表', icon: IconPin, match: (p) => p.startsWith('/points') || p.startsWith('/point/') },
  { path: '/review', label: '审核台', icon: IconReview, roles: ['reviewer'], match: (p) => p.startsWith('/review') },
];

function BrandMark() {
  return (
    <span class="brand-mark" style={{ background: 'linear-gradient(135deg,#2563eb,#0e7490)' }}>
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3 3 8h18L12 3Z" fill="#fff" />
        <rect x="5" y="9" width="2.4" height="9" rx="1" fill="#fff" />
        <rect x="10.8" y="9" width="2.4" height="9" rx="1" fill="#fff" />
        <rect x="16.6" y="9" width="2.4" height="9" rx="1" fill="#fff" />
        <rect x="3.5" y="18" width="17" height="2.4" rx="1" fill="#fff" />
      </svg>
    </span>
  );
}

export default function Layout(props) {
  const app = useApp();
  const route = useRoute();
  const user = () => app.user();
  const navItems = () => NAV.filter((n) => !n.roles || n.roles.includes(user()?.role));

  return (
    <div>
      <header class="topbar">
        <div class="topbar-inner">
          <button class="brand" onClick={() => navigate('/')} aria-label="返回首页">
            <BrandMark />
            <span class="brand-text">
              展厅讲解工作台
              <small>MUSEUM GUIDE · OFFLINE</small>
            </span>
          </button>

          <nav class="main-nav" aria-label="主导航">
            <For each={navItems()}>
              {(n) => (
                <button
                  classList={{ 'nav-link': true, active: n.match(route().path) }}
                  onClick={() => navigate(n.path)}
                >
                  <n.icon size={17} />
                  <span class="nav-label">{n.label}</span>
                </button>
              )}
            </For>
          </nav>

          <div class="top-actions">
            <span class={`net-pill ${app.online() ? 'online' : 'offline'}`} title={app.online() ? '网络已连接' : '当前离线，使用本地缓存与队列'}>
              {app.online() ? <IconWifi size={15} /> : <IconWifiOff size={15} />}
              <span class="net-label">{app.online() ? '在线' : '离线'}</span>
            </span>

            <button class="icon-btn" onClick={() => app.setQueueOpen(true)} title="打开同步队列" aria-label="打开同步队列">
              <IconQueue size={19} />
              <Show when={app.unsyncedCount() > 0}>
                <span class={`badge-count ${app.conflictCount() > 0 ? 'pulse' : ''}`}>{app.unsyncedCount()}</span>
              </Show>
            </button>

            <span class="user-chip">
              <span class={`avatar ${user()?.role === 'reviewer' ? 'reviewer' : 'guide'}`}>
                {user()?.name?.slice(0, 1) || '?'}
              </span>
              <span class="user-meta">
                <b>{user()?.name}</b>
                <span>{user()?.role === 'reviewer' ? '审核员' : '讲解员'}</span>
              </span>
            </span>

            <button class="icon-btn" onClick={app.logout} title="退出登录" aria-label="退出登录">
              <IconLogout size={18} />
            </button>
          </div>
        </div>
      </header>

      <Show when={!app.online()}>
        <div class="offline-strip" role="status">
          <IconAlert size={15} />
          当前处于离线模式：可照常打开已访问过的点位并修改讲解内容，改动保存在 IndexedDB 队列，恢复联网后自动按序重放。
        </div>
      </Show>

      <main class="container">{props.children}</main>

      <QueueDrawer />
      <ConflictModal />
      <ToastHost />
    </div>
  );
}

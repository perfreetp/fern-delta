import { render } from 'solid-js/web';
import App from './app.jsx';
import './styles.css';
import { registerSW } from 'virtual:pwa-register';

// 注册 Workbox Service Worker（自动更新）。SW 负责 App Shell 预缓存与 API 运行时缓存。
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    // 有新版本：下次刷新即生效；这里不打断讲解员正在编辑的内容。
    console.info('[pwa] 发现新版本，将在下次加载时启用');
  },
  onOfflineReady() {
    console.info('[pwa] 应用已可离线使用');
  },
  onRegisterError(err) {
    console.warn('[pwa] Service Worker 注册失败', err);
  },
});

// 暴露给调试/手动更新
window.__updateSW = updateSW;

render(() => <App />, document.getElementById('root'));

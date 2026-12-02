// 自定义 Service Worker（vite-plugin-pwa injectManifest + Workbox 7）
// 1) 预缓存构建产物（App Shell）——安装后离线即可打开应用；
// 2) 对 /api 的点位列表、展厅、讲解页等 GET 做 StaleWhileRevalidate 运行时缓存，
//    讲解员访问过的点位列表与讲解页断网仍可打开（应用层另有 IndexedDB 缓存双保险）；
// 3) 写接口（登录 / 同步 / 审核）不注册缓存，断网时由前端队列接管。
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { StaleWhileRevalidate, NetworkFirst } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';

const API_CACHE = 'museum-api-v1';

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// 数据 GET：在线时优先网络（保证拿到最新草稿版本号，避免基于旧基准误判），
// 网络不可用 / 超时则回退缓存——讲解员访问过的列表与讲解页断网仍可读。
registerRoute(
  ({ request, url }) =>
    request.method === 'GET' &&
    url.pathname.startsWith('/api/') &&
    /^\/api\/(points|halls|langs|content|stats|my\/requests)(\/|$)/.test(url.pathname),
  new NetworkFirst({
    cacheName: API_CACHE,
    networkTimeoutSeconds: 3,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 240, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  })
);

// 导航请求：优先缓存页面（哈希路由下实际只有 /）
registerRoute(
  ({ request }) => request.mode === 'navigate',
  new StaleWhileRevalidate({
    cacheName: 'museum-pages-v1',
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] })],
  })
);

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// 前端在检测到新版本时可 postMessage 触发立即接管
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

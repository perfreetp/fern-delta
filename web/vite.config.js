import { defineConfig } from 'vite';
import solid from 'vite-plugin-solid';
import { VitePWA } from 'vite-plugin-pwa';

// 生产模式由 Node 服务在 3000 端口同时提供 API 与 dist；
// 开发模式（npm run dev:web，5173）把 /api 代理到 3000。
export default defineConfig({
  plugins: [
    solid(),
    VitePWA({
      // 自定义 SW 源码（src/sw.js），用 Workbox 模块本地打包，离线不依赖任何 CDN
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      injectRegister: false, // main.jsx 中显式注册 virtual:pwa-register
      manifest: {
        name: '展厅讲解离线工作台',
        short_name: '展厅讲解',
        description: '展厅点位讲解内容的离线编辑、同步与审核发布',
        lang: 'zh-CN',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#0b1220',
        theme_color: '#1d4ed8',
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,ico,woff,woff2,png,jpg,webmanifest}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true },
    },
  },
  build: {
    target: 'es2020',
    outDir: 'dist',
    sourcemap: false,
  },
});

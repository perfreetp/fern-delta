import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 审阅台：React + pdf.js + SheetJS
// base './' 以便构建产物可在任意静态路径下打开
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5188,
    strictPort: false,
  },
  preview: {
    host: '127.0.0.1',
    port: 5188,
    strictPort: false,
  },
  build: {
    chunkSizeWarningLimit: 6000,
    sourcemap: false,
  },
})

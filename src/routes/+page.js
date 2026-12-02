/**
 * 本应用全部数据存于浏览器 IndexedDB / localStorage，
 * 表格与交互均为客户端能力，因此关闭 SSR：首屏输出外壳，
 * 由客户端 Svelte 挂载（配合 adapter-static 的 SPA fallback）。
 */
export const ssr = false;
export const prerender = true;

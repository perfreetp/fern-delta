// 极简哈希路由（展厅平板上稳定、且与 SW 回退天然兼容）
import { createSignal } from 'solid-js';

function parseHash() {
  const raw = (window.location.hash || '').replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const query = {};
  if (qs) new URLSearchParams(qs).forEach((v, k) => { query[k] = v; });
  const segments = path.split('/').filter(Boolean);
  return { raw, path: path || '/', query, segments };
}

const [route, setRoute] = createSignal(parseHash());

window.addEventListener('hashchange', () => setRoute(parseHash()));

export function navigate(to) {
  const target = to.startsWith('#') ? to.slice(1) : to;
  if ((window.location.hash || '') === '#' + target) {
    setRoute(parseHash());
  } else {
    window.location.hash = target;
  }
  window.scrollTo({ top: 0 });
}

export function useRoute() {
  return route;
}

// 端到端 API 冒烟测试：需要先启动服务（npm start，默认 http://localhost:3000）。
// 用法：node scripts/smoke-api.mjs [baseUrl]
const BASE = process.argv[2] || process.env.BASE_URL || 'http://localhost:3000';

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.error(`  FAIL  ${name} ${extra}`); }
}

async function waitForServer(timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'guide', password: 'guide123' }),
      });
      if (r.ok) return;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('server not reachable');
}

async function api(path, token, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* no json */ }
  return { status: res.status, data };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  await waitForServer();
  console.log('server ready at', BASE);

  // 登录
  const guideLogin = await api('/api/auth/login', null, { method: 'POST', body: { username: 'guide', password: 'guide123' } });
  check('guide login', guideLogin.status === 200 && guideLogin.data.token && guideLogin.data.user.role === 'guide');
  const guideToken = guideLogin.data.token;

  const revLogin = await api('/api/auth/login', null, { method: 'POST', body: { username: 'reviewer', password: 'review123' } });
  check('reviewer login', revLogin.status === 200 && revLogin.data.user.role === 'reviewer');
  const revToken = revLogin.data.token;

  const badLogin = await api('/api/auth/login', null, { method: 'POST', body: { username: 'guide', password: 'wrong' } });
  check('bad password 401', badLogin.status === 401);

  const noToken = await api('/api/points', null);
  check('no token 401', noToken.status === 401);

  const forbidden = await api('/api/review/requests', guideToken);
  check('guide cannot open review console (403)', forbidden.status === 403);

  // 基础数据
  const points = await api('/api/points', guideToken);
  check('points list 8', points.data.items?.length === 8, `got ${points.data.items?.length}`);
  check('points include 3 langs', points.data.items[0]?.titles?.en && points.data.items[0]?.titles?.ja);

  const c1 = await api('/api/content/1/zh', guideToken);
  check('content P-101 zh v1 published', c1.data.version === 1 && c1.data.reviewStatus === 'published');

  // 1) 离线改动 A（base=1）-> 应用为 v2，标记离线补发与原始时间
  const oldTime = new Date(Date.now() - 5 * 3600 * 1000).toISOString();
  const opA = {
    opId: 'smoke-op-A', seq: 1, pointId: 1, lang: 'zh',
    title: '序厅主题浮雕《文明长河》（冒烟修改A）',
    body: 'A 版本正文：讲解员离线修改，用于冒烟测试。',
    baseVersion: 1, clientCreatedAt: oldTime, offline: true,
  };
  const sync1 = await api('/api/sync/ops', guideToken, { method: 'POST', body: { ops: [opA] } });
  check('opA applied v2', sync1.data.results?.[0]?.ok && sync1.data.results[0].version === 2, JSON.stringify(sync1.data));

  // 2) 幂等重放 A：返回 duplicate，版本仍为 2，内容不被写第二次
  const sync1b = await api('/api/sync/ops', guideToken, { method: 'POST', body: { ops: [opA] } });
  check('opA replay idempotent', sync1b.data.results[0].duplicate === true && sync1b.data.results[0].version === 2);
  const c1afterA = await api('/api/content/1/zh', guideToken);
  check('content now v2 with A text', c1afterA.data.version === 2 && c1afterA.data.title.includes('冒烟修改A') && c1afterA.data.reviewStatus === 'pending');

  // 3) 旧基准 B（base=1）与服务端 v2 冲突
  const opB = {
    opId: 'smoke-op-B', seq: 2, pointId: 1, lang: 'zh',
    title: '序厅主题浮雕《文明长河》（冒烟修改B-我的）',
    body: 'B 版本正文：另一个讲解员基于旧版本的离线修改。',
    baseVersion: 1, clientCreatedAt: new Date().toISOString(), offline: true,
  };
  const sync2 = await api('/api/sync/ops', guideToken, { method: 'POST', body: { ops: [opB] } });
  const rB = sync2.data.results[0];
  check('opB conflict detected', rB.conflict === true && rB.server?.version === 2 && rB.server.title.includes('冒烟修改A'), JSON.stringify(rB));

  // 4) 合并解决 C：以服务端 v2 为基准，手工合并文本，指向冲突 opB
  const mergedTitle = '序厅主题浮雕《文明长河》（合并版）';
  const mergedBody = '合并正文：保留 A 的结构，融入 B 的细节。';
  const opC = {
    opId: 'smoke-op-C', seq: 3, pointId: 1, lang: 'zh',
    title: mergedTitle, body: mergedBody, baseVersion: 2,
    clientCreatedAt: new Date().toISOString(), offline: true, resolvesOpId: 'smoke-op-B',
  };
  const sync3 = await api('/api/sync/ops', guideToken, { method: 'POST', body: { ops: [opC] } });
  check('resolution opC applied v3', sync3.data.results[0].ok && sync3.data.results[0].version === 3, JSON.stringify(sync3.data));
  const sync3b = await api('/api/sync/ops', guideToken, { method: 'POST', body: { ops: [opC] } });
  check('opC replay idempotent', sync3b.data.results[0].duplicate === true);

  // 冲突单已关闭
  const revListAll = await api('/api/review/requests?status=all', revToken);
  const conflictRow = revListAll.data.items.find((r) => r.opId === 'smoke-op-B');
  check('conflict row marked resolved', conflictRow?.status === 'resolved', `status=${conflictRow?.status}`);
  const c1v3 = await api('/api/content/1/zh', guideToken);
  check('content v3 merged', c1v3.data.version === 3 && c1v3.data.title === mergedTitle);

  // 5) 审核台：旧单 A 不能先于最新单 C 发布
  const pending = await api('/api/review/requests?status=pending', revToken);
  const rowA = pending.data.items.find((r) => r.opId === 'smoke-op-A');
  const rowC = pending.data.items.find((r) => r.opId === 'smoke-op-C');
  check('review queue has A and C', !!rowA && !!rowC);
  const pubOld = await api(`/api/review/requests/${rowA.id}/publish`, revToken, { method: 'POST', body: {} });
  check('publish older rejected 409', pubOld.status === 409 && pubOld.data.code === 'not_latest', JSON.stringify(pubOld.data));
  const pubC = await api(`/api/review/requests/${rowC.id}/publish`, revToken, { method: 'POST', body: {} });
  check('publish latest C ok', pubC.status === 200 && pubC.data.publishedVersion === 3, JSON.stringify(pubC.data));
  const c1pub = await api('/api/content/1/zh', guideToken);
  check('published content is merged v3', c1pub.data.reviewStatus === 'published' && c1pub.data.published.title === mergedTitle && c1pub.data.published.version === 3);

  // 6) 退回流程（P-102 中文）
  const opD = {
    opId: 'smoke-op-D', seq: 4, pointId: 2, lang: 'zh',
    title: '沉浸式环幕影片《千年一瞬》（待退回修改）',
    body: 'D 正文：一条会被退回的修改。', baseVersion: 1,
    clientCreatedAt: new Date().toISOString(), offline: false,
  };
  await api('/api/sync/ops', guideToken, { method: 'POST', body: { ops: [opD] } });
  const pending2 = await api('/api/review/requests?status=pending&lang=zh', revToken);
  const rowD = pending2.data.items.find((r) => r.opId === 'smoke-op-D');
  const rejectNoNote = await api(`/api/review/requests/${rowD.id}/reject`, revToken, { method: 'POST', body: { note: 'x' } });
  check('reject requires note', rejectNoNote.status === 400);
  const rejectD = await api(`/api/review/requests/${rowD.id}/reject`, revToken, { method: 'POST', body: { note: '术语需要统一，请修改后重新提交。' } });
  check('reject D ok', rejectD.status === 200);
  const c2 = await api('/api/content/2/zh', guideToken);
  check('content2 rejected with note', c2.data.reviewStatus === 'rejected' && /术语/.test(c2.data.rejectNote || ''));
  const myReqs = await api('/api/my/requests', guideToken);
  check('guide sees own requests incl rejected', myReqs.data.items.some((r) => r.opId === 'smoke-op-D' && r.status === 'rejected'));

  // 7) 离线补发标记与原提交时间可见
  const offlinePending = (await api('/api/review/requests?source=offline_replay', revToken)).data.items;
  const seedOffline = offlinePending.find((r) => r.opId === 'seed-offline-op-0001');
  check('seed offline replay visible with original client time', !!seedOffline && !!seedOffline.clientCreatedAt && seedOffline.source === 'offline_replay', JSON.stringify(seedOffline && { s: seedOffline.source, c: seedOffline.clientCreatedAt }));

  const stats = await api('/api/stats', revToken);
  check('stats ok', stats.status === 200 && stats.data.points === 8 && stats.data.halls === 4, JSON.stringify(stats.data));

  // 8) 非法操作不炸批
  const badBatch = await api('/api/sync/ops', guideToken, { method: 'POST', body: { ops: [
    { opId: 'smoke-bad-1', pointId: 999, lang: 'zh', title: 'x', body: 'y', baseVersion: 1 },
    { opId: 'smoke-bad-2', pointId: 1, lang: 'fr', title: 'x', body: 'y', baseVersion: 1 },
  ] } });
  check('invalid ops return per-item errors', badBatch.data.results[0].ok === false && badBatch.data.results[1].ok === false);

  // 9) “保留服务端”专用幂等关闭接口
  const opE0 = { opId: 'smoke-op-E0', seq: 9, pointId: 4, lang: 'zh', title: 'P-202 第一版修改', body: '先把 P-202 推进到 v2', baseVersion: 1, clientCreatedAt: new Date().toISOString(), offline: true };
  await api('/api/sync/ops', guideToken, { method: 'POST', body: { ops: [opE0] } });
  const opE1 = { opId: 'smoke-op-E-conflict', seq: 10, pointId: 4, lang: 'zh', title: 'P-202 旧基准冲突', body: '基于 v1 的过期修改', baseVersion: 1, clientCreatedAt: new Date().toISOString(), offline: true };
  const syncE = await api('/api/sync/ops', guideToken, { method: 'POST', body: { ops: [opE1] } });
  check('opE conflict for keep-server flow', syncE.data.results[0].conflict === true);
  const resolve1 = await api('/api/sync/resolve-conflict', guideToken, { method: 'POST', body: { conflictOpId: 'smoke-op-E-conflict' } });
  check('resolve-conflict ok', resolve1.status === 200 && resolve1.data.ok === true);
  const resolve2 = await api('/api/sync/resolve-conflict', guideToken, { method: 'POST', body: { conflictOpId: 'smoke-op-E-conflict' } });
  check('resolve-conflict retry idempotent', resolve2.status === 200);
  const allReqs = await api('/api/review/requests?status=all', revToken);
  const eRow = allReqs.data.items.find((r) => r.opId === 'smoke-op-E-conflict');
  check('conflict E closed as resolved', eRow?.status === 'resolved');

  console.log(`\nSMOKE RESULT: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

main().catch((e) => { console.error('SMOKE FATAL', e); process.exit(1); });

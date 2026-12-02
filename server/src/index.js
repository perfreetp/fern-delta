// 展厅讲解内容管理 —— Node + 内置 SQLite 服务端（零第三方运行时依赖）
// 同时托管 web/dist 构建产物，单进程即可运行完整应用。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, seedIfEmpty, nowIso, verifyPassword } from './db.js';
import { LANGS, SEED_HALLS } from './seed-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = process.env.WEB_DIST || path.resolve(__dirname, '../../web/dist');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;

// ---------------- 工具 ----------------
class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code || 'error';
  }
}

function sendJson(res, status, obj) {
  const buf = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': buf.length,
  });
  res.end(buf);
}

function readJson(req, limitBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limitBytes) {
        reject(new HttpError(413, 'payload_too_large', '请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new HttpError(400, 'bad_json', 'JSON 解析失败'));
      }
    });
    req.on('error', reject);
  });
}

function safeIso(v) {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function parseJsonSafe(s, fallback = null) {
  if (!s) return fallback;
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}

function publicUser(u) {
  return { id: u.id, username: u.username, name: u.name, role: u.role };
}

// ---------------- 认证 ----------------
function authenticate(req) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+([a-f0-9]{32,})$/i);
  if (!m) return null;
  const row = db
    .prepare(
      `SELECT s.token, s.expires_at, u.id AS uid, u.username, u.name, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`
    )
    .get(m[1]);
  if (!row) return null;
  if (row.expires_at && Date.parse(row.expires_at) < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(m[1]);
    return null;
  }
  return { id: row.uid, username: row.username, name: row.name, role: row.role, token: m[1] };
}

// ---------------- 路由（极简） ----------------
const routes = [];
function addRoute(method, pattern, handler, opts = {}) {
  const keys = [];
  const src = pattern
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1));
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  routes.push({ method, regex: new RegExp('^' + src + '/?$'), keys, handler, opts });
}

function matchRoute(method, pathname) {
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.regex.exec(pathname);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return { route: r, params };
    }
  }
  return null;
}

// ---------------- 业务查询 ----------------
function getHalls() {
  return db.prepare('SELECT id, code, name, sort FROM halls ORDER BY sort, id').all();
}

function getPointsPayload() {
  const halls = getHalls();
  const hallById = new Map(halls.map((h) => [h.id, h]));
  const points = db.prepare('SELECT id, code, hall_id FROM points ORDER BY id').all();
  const contents = db.prepare('SELECT * FROM content').all();
  const byPoint = new Map();
  for (const c of contents) {
    if (!byPoint.has(c.point_id)) byPoint.set(c.point_id, {});
    byPoint.get(c.point_id)[c.lang] = c;
  }
  const items = points.map((p) => {
    const cs = byPoint.get(p.id) || {};
    const titles = {};
    const pubTitles = {};
    const excerpts = {};
    const statuses = {};
    for (const l of LANGS) {
      const c = cs[l.code];
      titles[l.code] = c ? c.title : null;
      pubTitles[l.code] = c ? c.pub_title : null;
      excerpts[l.code] = c ? c.body.replace(/\s+/g, ' ').slice(0, 120) : null;
      statuses[l.code] = c
        ? {
            version: c.draft_version,
            reviewStatus: c.review_status,
            rejectNote: c.reject_note || null,
            publishedVersion: c.pub_version,
            publishedAt: c.published_at || null,
            updatedAt: c.updated_at,
          }
        : null;
    }
    const hall = hallById.get(p.hall_id);
    return {
      id: p.id,
      code: p.code,
      hallId: p.hall_id,
      hallName: hall ? hall.name : '',
      hallCode: hall ? hall.code : '',
      titles,
      pubTitles,
      excerpts,
      statuses,
    };
  });
  return { items, langs: LANGS, halls };
}

function getContentPayload(pointId, lang) {
  const p = db
    .prepare(
      `SELECT p.id, p.code, p.hall_id, h.name AS hall_name
       FROM points p JOIN halls h ON h.id = p.hall_id WHERE p.id = ?`
    )
    .get(Number(pointId));
  if (!p) throw new HttpError(404, 'point_not_found', '点位不存在');
  if (!LANGS.some((l) => l.code === lang)) throw new HttpError(400, 'bad_lang', '不支持的语种');
  const c = db.prepare('SELECT * FROM content WHERE point_id=? AND lang=?').get(p.id, lang);
  if (!c) throw new HttpError(404, 'content_not_found', '该语种讲解内容不存在');
  const all = db.prepare('SELECT lang, title, draft_version, review_status, published_at FROM content WHERE point_id=?').all(p.id);
  const langSummaries = LANGS.map((l) => {
    const row = all.find((a) => a.lang === l.code);
    return {
      code: l.code,
      name: l.name,
      title: row ? row.title : null,
      version: row ? row.draft_version : 0,
      reviewStatus: row ? row.review_status : 'none',
      publishedAt: row ? row.published_at : null,
    };
  });
  return {
    point: { id: p.id, code: p.code, hallId: p.hall_id, hallName: p.hall_name },
    lang: c.lang,
    title: c.title,
    body: c.body,
    version: c.draft_version,
    reviewStatus: c.review_status,
    rejectNote: c.reject_note || null,
    updatedAt: c.updated_at,
    published: { title: c.pub_title, body: c.pub_body, version: c.pub_version, publishedAt: c.published_at },
    languages: langSummaries,
  };
}

function mapRequestRow(r) {
  return {
    id: r.id,
    opId: r.op_id,
    pointId: r.point_id,
    lang: r.lang,
    title: r.title,
    body: r.body,
    baseVersion: r.base_version,
    resultVersion: r.result_version,
    authorId: r.author_id,
    authorName: r.author_name,
    authorUsername: r.author_username,
    source: r.source,
    clientCreatedAt: r.client_created_at,
    receivedAt: r.received_at,
    status: r.status,
    conflictServer: parseJsonSafe(r.conflict_server),
    resolvesOpId: r.resolves_op_id,
    reviewNote: r.review_note || null,
    reviewerId: r.reviewer_id,
    reviewedAt: r.reviewed_at,
    pointCode: r.point_code,
    hallId: r.hall_id,
    hallName: r.hall_name,
  };
}

const REQUEST_SELECT = `
  SELECT cr.*, u.name AS author_name, u.username AS author_username,
         p.code AS point_code, p.hall_id AS hall_id, h.name AS hall_name
  FROM change_requests cr
  JOIN users u ON u.id = cr.author_id
  JOIN points p ON p.id = cr.point_id
  JOIN halls h ON h.id = p.hall_id
`;

// ---------------- 同步重放（幂等 + 冲突检测） ----------------
function insertChangeRequest(rec) {
  const r = db
    .prepare(
      `INSERT INTO change_requests
        (op_id, point_id, lang, title, body, base_version, result_version, author_id,
         source, client_created_at, received_at, status, conflict_server, resolves_op_id, created_at)
      VALUES (@opId, @pointId, @lang, @title, @body, @baseVersion, @resultVersion, @authorId,
               @source, @clientCreatedAt, @receivedAt, @status, @conflictServer, @resolvesOpId, @createdAt)`
    )
    .run(rec);
  return Number(r.lastInsertRowid);
}

function processOp(user, op) {
  const opId = op && typeof op.opId === 'string' ? op.opId.slice(0, 128) : '';
  if (!opId) return { opId: null, ok: false, error: 'missing_op_id' };

  // 1) 幂等：同一 op_id 重放（网络重试 / 整批重发）直接返回首次结果，绝不写重。
  const existing = db.prepare('SELECT * FROM change_requests WHERE op_id = ?').get(opId);
  if (existing) {
    if (existing.status === 'conflict') {
      return {
        opId, ok: false, duplicate: true, conflict: true, status: 'conflict',
        server: parseJsonSafe(existing.conflict_server),
      };
    }
    return {
      opId, ok: true, duplicate: true, status: 'applied',
      version: existing.result_version || null,
      unchanged: existing.status === 'resolved',
    };
  }

  // 2) 校验
  const pointId = Number(op.pointId);
  const lang = String(op.lang || '');
  const title = String(op.title == null ? '' : op.title);
  const body = String(op.body == null ? '' : op.body);
  const baseVersion = Number(op.baseVersion);
  if (!Number.isInteger(pointId) || !LANGS.some((l) => l.code === lang)) {
    return { opId, ok: false, error: 'invalid_target' };
  }
  if (!title.trim() || !body.trim()) return { opId, ok: false, error: 'empty_content' };
  if (!Number.isInteger(baseVersion) || baseVersion < 1) return { opId, ok: false, error: 'invalid_base_version' };

  const content = db.prepare('SELECT * FROM content WHERE point_id=? AND lang=?').get(pointId, lang);
  if (!content) return { opId, ok: false, error: 'content_not_found' };

  const receivedAt = nowIso();
  const clientCreatedAt = safeIso(op.clientCreatedAt) || receivedAt;
  const source = op.offline === true ? 'offline_replay' : 'online';
  const resolvesOpId = op.resolvesOpId ? String(op.resolvesOpId).slice(0, 128) : null;
  const isResolution = Boolean(resolvesOpId);

  // 3) 乐观并发：基准版本与服务端草稿版本不一致 => 两边都改过，交端上逐条对比，不静默覆盖。
  if (baseVersion !== content.draft_version) {
    const serverSnap = {
      version: content.draft_version,
      title: content.title,
      body: content.body,
      reviewStatus: content.review_status,
    };
    insertChangeRequest({
      opId, pointId, lang, title, body, baseVersion,
      resultVersion: null, authorId: user.id, source, clientCreatedAt, receivedAt,
      status: 'conflict', conflictServer: JSON.stringify(serverSnap),
      resolvesOpId: null, createdAt: receivedAt,
    });
    return { opId, ok: false, conflict: true, status: 'conflict', server: serverSnap };
  }

  // 4) 版本一致 => 应用。若为冲突解决且内容与服务端完全相同（选择“保留服务端”），
  //    不产生新版本/新审核单，只把原冲突单关闭——整个操作仍按 op_id 幂等。
  const unchanged = title === content.title && body === content.body;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (unchanged && isResolution) {
      if (resolvesOpId) {
        db.prepare(`UPDATE change_requests SET status = 'resolved' WHERE op_id = ? AND status = 'conflict'`).run(resolvesOpId);
      }
      db.exec('COMMIT');
      return { opId, ok: true, status: 'applied', version: content.draft_version, unchanged: true };
    }

    const newVersion = content.draft_version + 1;
    db.prepare(
      `UPDATE content
         SET title = ?, body = ?, draft_version = ?, review_status = 'pending',
             reject_note = NULL, updated_at = ?
       WHERE point_id = ? AND lang = ?`
    ).run(title, body, newVersion, receivedAt, pointId, lang);

    insertChangeRequest({
      opId, pointId, lang, title, body, baseVersion,
      resultVersion: newVersion, authorId: user.id, source, clientCreatedAt, receivedAt,
      status: 'pending', conflictServer: null, resolvesOpId, createdAt: receivedAt,
    });

    if (resolvesOpId) {
      db.prepare(`UPDATE change_requests SET status = 'resolved' WHERE op_id = ? AND status = 'conflict'`).run(resolvesOpId);
    }
    db.exec('COMMIT');
    return { opId, ok: true, status: 'applied', version: newVersion, resolution: isResolution };
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw e;
  }
}

// ---------------- 审核动作 ----------------
function getRequestOrThrow(id) {
  const row = db.prepare(REQUEST_SELECT + ' WHERE cr.id = ?').get(Number(id));
  if (!row) throw new HttpError(404, 'request_not_found', '改动单不存在');
  return mapRequestRow(row);
}

function latestPendingFor(pointId, lang) {
  const row = db
    .prepare(
      `SELECT id FROM change_requests
       WHERE point_id=? AND lang=? AND status='pending'
       ORDER BY result_version DESC, id DESC LIMIT 1`
    )
    .get(pointId, lang);
  return row ? row.id : null;
}

// ---------------- API 路由定义 ----------------
addRoute('POST', '/api/auth/login', async (ctx) => {
  const { username, password } = ctx.body || {};
  if (!username || !password) throw new HttpError(400, 'missing_credentials', '请输入用户名和密码');
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
  if (!u || !verifyPassword(password, u.password)) {
    throw new HttpError(401, 'bad_credentials', '用户名或密码错误');
  }
  const token = crypto.randomBytes(32).toString('hex');
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, u.id, createdAt, expiresAt);
  return { token, user: publicUser(u) };
}, { public: true });

addRoute('POST', '/api/auth/logout', async (ctx) => {
  if (ctx.user) db.prepare('DELETE FROM sessions WHERE token = ?').run(ctx.user.token);
  return { ok: true };
});

addRoute('GET', '/api/auth/me', async (ctx) => ({ user: publicUser(ctx.user) }));

addRoute('GET', '/api/langs', async () => ({ langs: LANGS }));

addRoute('GET', '/api/halls', async () => ({ halls: getHalls() }));

addRoute('GET', '/api/points', async () => getPointsPayload());

addRoute('GET', '/api/content/:pointId/:lang', async (ctx) => getContentPayload(ctx.params.pointId, ctx.params.lang));

addRoute('POST', '/api/sync/ops', async (ctx) => {
  const ops = Array.isArray(ctx.body?.ops) ? ctx.body.ops : [];
  if (ops.length === 0) return { results: [] };
  if (ops.length > 100) throw new HttpError(400, 'too_many_ops', '单次最多重放 100 条操作');
  // 顺序重放：数组顺序即端上队列顺序；每条独立幂等，单条失败不影响其余。
  const results = ops.map((op) => {
    try {
      return processOp(ctx.user, op);
    } catch (e) {
      return { opId: op && op.opId ? String(op.opId) : null, ok: false, error: e.message || 'process_failed' };
    }
  });
  return { results, serverTime: nowIso() };
});

// 冲突选择“保留服务端版本”时，端上不产生新内容，只幂等地关闭服务端冲突单。
addRoute('POST', '/api/sync/resolve-conflict', async (ctx) => {
  const conflictOpId = String(ctx.body?.conflictOpId || '').slice(0, 128);
  if (!conflictOpId) throw new HttpError(400, 'missing_conflict_op', '缺少冲突操作 ID');
  const row = db.prepare('SELECT id, status FROM change_requests WHERE op_id = ?').get(conflictOpId);
  if (!row) throw new HttpError(404, 'conflict_not_found', '冲突记录不存在');
  if (row.status === 'conflict') {
    db.prepare(`UPDATE change_requests SET status = 'resolved' WHERE op_id = ? AND status = 'conflict'`)
      .run(conflictOpId);
  }
  // 重复调用（重试）幂等：已是 resolved 直接返回成功。
  return { ok: true, status: 'resolved' };
});

addRoute('GET', '/api/review/requests', async (ctx) => {
  const q = ctx.query;
  const where = [];
  const params = [];
  if (q.status && q.status !== 'all') { where.push('cr.status = ?'); params.push(q.status); }
  if (q.source && q.source !== 'all') { where.push('cr.source = ?'); params.push(q.source); }
  if (q.lang && q.lang !== 'all') { where.push('cr.lang = ?'); params.push(q.lang); }
  if (q.hallId && q.hallId !== 'all') { where.push('p.hall_id = ?'); params.push(Number(q.hallId)); }
  if (q.q) {
    where.push('(cr.title LIKE ? OR cr.body LIKE ? OR p.code LIKE ? OR u.name LIKE ?)');
    const like = `%${String(q.q).slice(0, 80)}%`;
    params.push(like, like, like, like);
  }
  const sql = REQUEST_SELECT + (where.length ? ' WHERE ' + where.join(' AND ') : '') +
    " ORDER BY CASE cr.status WHEN 'pending' THEN 0 WHEN 'conflict' THEN 1 WHEN 'resolved' THEN 2 ELSE 3 END, cr.received_at DESC, cr.id DESC LIMIT 300";
  const rows = db.prepare(sql).all(...params);
  return { items: rows.map(mapRequestRow) };
}, { roles: ['reviewer'] });

addRoute('GET', '/api/review/requests/:id', async (ctx) => {
  const r = getRequestOrThrow(ctx.params.id);
  const content = db.prepare('SELECT * FROM content WHERE point_id=? AND lang=?').get(r.pointId, r.lang);
  return {
    request: r,
    current: content
      ? {
          version: content.draft_version, title: content.title, body: content.body,
          reviewStatus: content.review_status, rejectNote: content.reject_note || null,
          published: { title: content.pub_title, body: content.pub_body, version: content.pub_version },
        }
      : null,
  };
}, { roles: ['reviewer'] });

addRoute('POST', '/api/review/requests/:id/publish', async (ctx) => {
  const cr = getRequestOrThrow(ctx.params.id);
  if (cr.status !== 'pending') throw new HttpError(409, 'already_handled', `该改动当前状态为 ${cr.status}，不能发布`);
  const latestId = latestPendingFor(cr.pointId, cr.lang);
  if (latestId !== cr.id) {
    throw new HttpError(409, 'not_latest', '该点位/语种已有更新的待审改动，请审核最新一条');
  }
  const content = db.prepare('SELECT * FROM content WHERE point_id=? AND lang=?').get(cr.pointId, cr.lang);
  if (!content) throw new HttpError(404, 'content_not_found', '内容不存在');
  const at = nowIso();
  const pubVersion = cr.resultVersion || content.draft_version;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE content
         SET pub_title=?, pub_body=?, pub_version=?, published_at=?,
             review_status='published', reject_note=NULL, updated_at=?
       WHERE point_id=? AND lang=?`
    ).run(cr.title, cr.body, pubVersion, at, at, cr.pointId, cr.lang);
    // 该点位语种下所有待审单（同一版本链上的较早快照）随最新发布一并归档。
    db.prepare(
      `UPDATE change_requests SET status='published', reviewer_id=?, reviewed_at=?
       WHERE point_id=? AND lang=? AND status='pending'`
    ).run(ctx.user.id, at, cr.pointId, cr.lang);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw e;
  }
  return { ok: true, publishedVersion: pubVersion, publishedAt: at };
}, { roles: ['reviewer'] });

addRoute('POST', '/api/review/requests/:id/reject', async (ctx) => {
  const note = String(ctx.body?.note || '').trim();
  if (note.length < 2) throw new HttpError(400, 'note_required', '退回时必须填写审核意见（至少 2 个字）');
  if (note.length > 500) throw new HttpError(400, 'note_too_long', '审核意见不能超过 500 字');
  const cr = getRequestOrThrow(ctx.params.id);
  if (cr.status !== 'pending') throw new HttpError(409, 'already_handled', `该改动当前状态为 ${cr.status}，不能退回`);
  const latestId = latestPendingFor(cr.pointId, cr.lang);
  if (latestId !== cr.id) throw new HttpError(409, 'not_latest', '该点位/语种已有更新的待审改动，请处理最新一条');
  const at = nowIso();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE change_requests SET status='rejected', review_note=?, reviewer_id=?, reviewed_at=? WHERE id=?`
    ).run(note, ctx.user.id, at, cr.id);
    db.prepare(
      `UPDATE content SET review_status='rejected', reject_note=?, updated_at=?
       WHERE point_id=? AND lang=?`
    ).run(note, at, cr.pointId, cr.lang);
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw e;
  }
  return { ok: true, reviewedAt: at };
}, { roles: ['reviewer'] });

addRoute('GET', '/api/my/requests', async (ctx) => {
  const rows = db
    .prepare(
      `${REQUEST_SELECT} WHERE cr.author_id = ? ORDER BY cr.id DESC LIMIT 100`
    )
    .all(ctx.user.id);
  return { items: rows.map(mapRequestRow) };
}, { roles: ['guide'] });

addRoute('GET', '/api/stats', async () => {
  const one = (sql, ...p) => db.prepare(sql).get(...p).n;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  return {
    halls: one('SELECT COUNT(*) AS n FROM halls'),
    points: one('SELECT COUNT(*) AS n FROM points'),
    contentRows: one('SELECT COUNT(*) AS n FROM content'),
    pending: one("SELECT COUNT(*) AS n FROM change_requests WHERE status='pending'"),
    conflict: one("SELECT COUNT(*) AS n FROM change_requests WHERE status='conflict'"),
    rejected: one("SELECT COUNT(*) AS n FROM change_requests WHERE status='rejected'"),
    published: one("SELECT COUNT(*) AS n FROM change_requests WHERE status='published'"),
    offlinePending: one("SELECT COUNT(*) AS n FROM change_requests WHERE status='pending' AND source='offline_replay'"),
    offlineTotal: one("SELECT COUNT(*) AS n FROM change_requests WHERE source='offline_replay'"),
    receivedToday: one('SELECT COUNT(*) AS n FROM change_requests WHERE received_at >= ?', todayStart.toISOString()),
  };
});

// ---------------- API 分发 ----------------
async function handleApi(req, res, url, pathname) {
  // CORS（开发直连 / 平板跨端口访问时友好；同源生产环境不受影响）
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const matched = matchRoute(req.method, pathname);
  if (!matched) return sendJson(res, 404, { error: '接口不存在', code: 'not_found' });
  const { route, params } = matched;

  let user = null;
  if (!route.opts.public) {
    user = authenticate(req);
    if (!user) return sendJson(res, 401, { error: '未登录或会话已过期', code: 'unauthorized' });
    if (route.opts.roles && !route.opts.roles.includes(user.role)) {
      return sendJson(res, 403, { error: '当前角色无权执行该操作', code: 'forbidden' });
    }
  }

  let body = {};
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    body = await readJson(req);
  }
  const query = Object.fromEntries(url.searchParams.entries());
  const ctx = { req, res, url, params, query, body, user };

  try {
    const data = await route.handler(ctx);
    if (!res.writableEnded) sendJson(res, 200, data || { ok: true });
  } catch (e) {
    if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message, code: e.code });
    console.error('[api error]', e);
    return sendJson(res, 500, { error: '服务器内部错误', code: 'internal' });
  }
}

// ---------------- 静态站点（web/dist）+ SPA 回退 ----------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end('Method Not Allowed');
  }
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  let filePath = path.normalize(path.join(WEB_DIST, rel));
  if (!filePath.startsWith(path.normalize(WEB_DIST) + path.sep) && filePath !== path.normalize(WEB_DIST)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA 回退（哈希路由下其实主要是 / 与 /index.html，这里保证直接访问任何路径都可用）
    filePath = path.join(WEB_DIST, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(
      '<!doctype html><meta charset="utf-8"><title>尚未构建前端</title>' +
        '<body style="font-family:sans-serif;padding:40px"><h2>前端尚未构建</h2>' +
        '<p>请先在项目根目录执行 <code>npm run build</code>，然后重新启动服务。</p></body>'
    );
  }
  const ext = path.extname(filePath).toLowerCase();
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
  // Service Worker 与入口 HTML 不缓存，保证更新及时；带哈希的静态资源可长缓存。
  if (rel === '/sw.js' || rel === '/index.html' || rel === '/registerSW.js') {
    headers['Cache-Control'] = 'no-cache';
  } else if (rel.startsWith('/assets/')) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
}

// ---------------- 启动 ----------------
seedIfEmpty();

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url, url.pathname).catch((e) => {
      console.error('[server]', e);
      if (!res.headersSent) sendJson(res, 500, { error: '服务器内部错误', code: 'internal' });
      else res.end();
    });
  } else {
    try {
      serveStatic(req, res, url.pathname);
    } catch (e) {
      console.error('[static]', e);
      if (!res.headersSent) res.writeHead(500);
      res.end('Internal Error');
    }
  }
});

server.listen(PORT, HOST, () => {
  const nets = os.networkInterfaces();
  const lan = [];
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) lan.push(ni.address);
    }
  }
  console.log('');
  console.log('  展厅讲解内容管理 · 服务已启动');
  console.log(`  本机访问:   http://localhost:${PORT}`);
  for (const ip of lan) console.log(`  局域网/平板: http://${ip}:${PORT}`);
  console.log(`  前端目录:   ${WEB_DIST}${fs.existsSync(path.join(WEB_DIST, 'index.html')) ? '（已构建）' : '（未构建，请先 npm run build）'}`);
  console.log('  演示账号:   guide / guide123（讲解员林晓）');
  console.log(`              guide2 / guide123（讲解员王悦）`);
  console.log(`              reviewer / review123（审核员陈砚）`);
  console.log('');
});

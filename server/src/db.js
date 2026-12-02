// SQLite 数据层：使用 Node 22.5+ 内置的 node:sqlite（真实 SQLite，无需原生编译）。
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { SEED_USERS, SEED_HALLS, SEED_POINTS, LANGS } from './seed-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DB_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const DB_PATH = process.env.DB_PATH || path.join(dataDir, 'museum.sqlite');
export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 8000;');

export const nowIso = () => new Date().toISOString();

// ---- 密码哈希（scrypt，演示项目不引入第三方依赖）----
export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
export function verifyPassword(password, stored) {
  try {
    const [scheme, salt, hash] = String(stored || '').split('$');
    if (scheme !== 'scrypt' || !salt || !hash) return false;
    const expected = Buffer.from(hash, 'hex');
    const actual = crypto.scryptSync(String(password), salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('guide','reviewer')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS halls (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS points (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  hall_id INTEGER NOT NULL REFERENCES halls(id),
  created_at TEXT NOT NULL
);

-- 每个点位 × 语种一行：draft_* 是讲解员工作稿（同步后前进），pub_* 是审核发布稿。
CREATE TABLE IF NOT EXISTS content (
  point_id INTEGER NOT NULL REFERENCES points(id) ON DELETE CASCADE,
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  draft_version INTEGER NOT NULL DEFAULT 1,
  review_status TEXT NOT NULL DEFAULT 'published'
    CHECK (review_status IN ('published','pending','rejected')),
  reject_note TEXT,
  updated_at TEXT NOT NULL,
  pub_title TEXT NOT NULL,
  pub_body TEXT NOT NULL,
  pub_version INTEGER NOT NULL DEFAULT 1,
  published_at TEXT,
  PRIMARY KEY (point_id, lang)
);

-- 改动单（同步操作 / 审核对象）。op_id 是客户端生成的幂等键，UNIQUE 保证重试不写重。
CREATE TABLE IF NOT EXISTS change_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  op_id TEXT NOT NULL UNIQUE,
  point_id INTEGER NOT NULL REFERENCES points(id),
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  base_version INTEGER NOT NULL,
  result_version INTEGER,
  author_id INTEGER NOT NULL REFERENCES users(id),
  source TEXT NOT NULL DEFAULT 'online' CHECK (source IN ('online','offline_replay')),
  client_created_at TEXT NOT NULL,   -- 讲解员在端上点击保存的原始时间
  received_at TEXT NOT NULL,         -- 服务端收到补发的时间
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','published','rejected','conflict','resolved')),
  conflict_server TEXT,              -- 冲突时服务端最新快照 JSON
  resolves_op_id TEXT,               -- 合并解决时指向的冲突 op_id
  review_note TEXT,
  reviewer_id INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cr_status ON change_requests(status);
CREATE INDEX IF NOT EXISTS idx_cr_point ON change_requests(point_id, lang);
CREATE INDEX IF NOT EXISTS idx_cr_author ON change_requests(author_id);
`;

export function initSchema() {
  db.exec(SCHEMA);
}

// ---- 种子数据（仅在空库时执行）----
export function seedIfEmpty() {
  initSchema();
  const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (userCount > 0) return { seeded: false };

  const ts = nowIso();

  const insertUser = db.prepare(
    'INSERT INTO users (username, password, name, role, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const userId = {};
  for (const u of SEED_USERS) {
    const r = insertUser.run(u.username, hashPassword(u.password), u.name, u.role, ts);
    userId[u.username] = Number(r.lastInsertRowid);
  }

  const insertHall = db.prepare('INSERT INTO halls (id, code, name, sort) VALUES (?, ?, ?, ?)');
  const hallId = {};
  SEED_HALLS.forEach((h, i) => {
    insertHall.run(i + 1, h.code, h.name, h.sort);
    hallId[h.code] = i + 1;
  });

  const insertPoint = db.prepare('INSERT INTO points (id, code, hall_id, created_at) VALUES (?, ?, ?, ?)');
  const insertContent = db.prepare(
    `INSERT INTO content
       (point_id, lang, title, body, draft_version, review_status, reject_note, updated_at,
        pub_title, pub_body, pub_version, published_at)
     VALUES (?, ?, ?, ?, 1, 'published', NULL, ?, ?, ?, 1, ?)`
  );

  SEED_POINTS.forEach((p, i) => {
    const pid = i + 1;
    insertPoint.run(pid, p.code, hallId[p.hallCode], ts);
    for (const lang of LANGS) {
      const c = p.contents[lang.code];
      insertContent.run(pid, lang.code, c.title, c.body, ts, c.title, c.body, ts);
    }
  });

  // 预置一条“离线补发、等待审核”的改动：王悦 26 小时前在离线状态下改了 P-201 中文，
  // 服务端在约 25 8 小时前收到并已应用为草稿 v2（待审核）。审核台可直接看到离线标记与原提交时间。
  const oldClientAt = new Date(Date.now() - 26 * 3600 * 1000).toISOString();
  const oldReceivedAt = new Date(Date.now() - 25.8 * 3600 * 1000).toISOString();
  const p201zh = SEED_POINTS[2].contents.zh;
  const offlineBody =
    p201zh.body +
    '\n补充讲解：展项旁的互动屏可观看范铸法工艺流程的三维动画，建议在观众等候时播放，时长约 3 分钟。';
  const offlineTitle = p201zh.title;

  db.prepare(
    `INSERT INTO change_requests
       (op_id, point_id, lang, title, body, base_version, result_version, author_id,
        source, client_created_at, received_at, status, created_at)
     VALUES (?, 3, 'zh', ?, ?, 1, 2, ?, 'offline_replay', ?, ?, 'pending', ?)`
  ).run(
    'seed-offline-op-0001',
    offlineTitle,
    offlineBody,
    userId.guide2,
    oldClientAt,
    oldReceivedAt,
    oldReceivedAt
  );
  db.prepare(
    `UPDATE content
       SET title = ?, body = ?, draft_version = 2, review_status = 'pending', updated_at = ?
     WHERE point_id = 3 AND lang = 'zh'`
  ).run(offlineTitle, offlineBody, oldReceivedAt);

  // 预置一条被退回的英文改动（讲解员林晓），其草稿保留退回状态与批注，供“我的改动”展示。
  const rejectedClientAt = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  const rejectedReviewedAt = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
  const p401en = SEED_POINTS[6].contents.en;
  const rejectedTitle = 'Shenzhou Return Module (Real Backup)';
  const rejectNote = '英文术语请统一为官方译法 “Shenzhou spacecraft return capsule”，并核对“实物备份舱”的表述后重新提交。';
  db.prepare(
    `INSERT INTO change_requests
       (op_id, point_id, lang, title, body, base_version, result_version, author_id,
        source, client_created_at, received_at, status, review_note, reviewer_id, reviewed_at, created_at)
     VALUES (?, 7, 'en', ?, ?, 1, 2, ?, 'online', ?, ?, 'rejected', ?, ?, ?, ?)`
  ).run(
    'seed-rejected-op-0002',
    rejectedTitle,
    p401en.body,
    userId.guide,
    rejectedClientAt,
    rejectedClientAt,
    rejectNote,
    userId.reviewer,
    rejectedReviewedAt,
    rejectedClientAt
  );
  db.prepare(
    `UPDATE content
       SET title = ?, body = ?, draft_version = 2, review_status = 'rejected',
           reject_note = ?, updated_at = ?
     WHERE point_id = 7 AND lang = 'en'`
  ).run(rejectedTitle, p401en.body, rejectNote, rejectedReviewedAt);

  return { seeded: true, users: SEED_USERS.length, points: SEED_POINTS.length };
}

// 供 reset 脚本使用：关闭连接（WAL 文件可随后删除）。
export function closeDb() {
  try {
    db.close();
  } catch {
    /* ignore */
  }
}

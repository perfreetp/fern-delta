// SQLite 数据层（Node 内置 node:sqlite，无需原生依赖）
// 正文以结构化 ProseMirror JSON 存 content_json；附件落盘 data/uploads
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SPECIES, USERS } from './speciesData.js'
import {
  paragraph, heading, speciesCard, coordinateBlock, photoGroup, quadratTable, createEmptyDoc,
} from '../src/core/docFactory.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// 允许通过 FIELDLOG_DATA_DIR 重定向数据目录（冒烟测试用临时库，避免污染演示数据）
export const DATA_DIR = process.env.FIELDLOG_DATA_DIR
  ? path.resolve(process.env.FIELDLOG_DATA_DIR)
  : path.join(__dirname, '..', 'data')
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads')
export const DB_PATH = path.join(DATA_DIR, 'fieldlog.sqlite')

fs.mkdirSync(UPLOAD_DIR, { recursive: true })

export const db = new DatabaseSync(DB_PATH)
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('member','teacher')),
  title TEXT,
  color TEXT
);
CREATE TABLE IF NOT EXISTS species (
  id TEXT PRIMARY KEY,
  name_cn TEXT NOT NULL,
  name_latin TEXT NOT NULL,
  pinyin TEXT NOT NULL,
  initials TEXT NOT NULL,
  category TEXT,
  family TEXT,
  unit TEXT DEFAULT '只'
);
CREATE TABLE IF NOT EXISTS logs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted')),
  content_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  submitted_at TEXT
);
CREATE TABLE IF NOT EXISTS annotations (
  id TEXT PRIMARY KEY,
  log_id TEXT NOT NULL REFERENCES logs(id) ON DELETE CASCADE,
  block_id TEXT NOT NULL,
  author_id TEXT NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  name TEXT,
  url TEXT NOT NULL,
  mime TEXT,
  size INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);
`)

// ---------- 种子 SVG 示意图（演示照片组的本地附件） ----------
function seedSvg(file, { sky1, sky2, sun, reed, label, motif }) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${sky1}"/><stop offset="1" stop-color="${sky2}"/>
    </linearGradient>
  </defs>
  <rect width="960" height="600" fill="url(#sky)"/>
  <circle cx="720" cy="150" r="58" fill="${sun}" opacity="0.9"/>
  <rect y="380" width="960" height="220" fill="${reed}" opacity="0.55"/>
  ${motif}
  <g stroke="${reed}" stroke-width="6" stroke-linecap="round" opacity="0.9">
    <line x1="90" y1="600" x2="110" y2="330"/><line x1="150" y1="600" x2="140" y2="300"/>
    <line x1="820" y1="600" x2="800" y2="320"/><line x1="880" y1="600" x2="895" y2="350"/>
  </g>
  <text x="480" y="560" text-anchor="middle" font-family="Microsoft YaHei, sans-serif" font-size="34" fill="#ffffff" opacity="0.92">${label}</text>
</svg>`
  fs.writeFileSync(path.join(UPLOAD_DIR, file), svg, 'utf8')
}

function ensureSeedPhotos() {
  const photos = [
    {
      file: 'seed-morning-hide.svg',
      name: '观鸟屋清晨.jpg（示意）',
      opts: {
        sky1: '#f6b26b', sky2: '#9fc5e8', sun: '#fff2cc', reed: '#6d4c2f', label: '西溪湿地 · 观鸟屋清晨',
        motif: `<path d="M120 420 Q260 360 420 420 T760 420 L760 470 L120 470 Z" fill="#4a3728" opacity="0.8"/>
          <rect x="300" y="300" width="180" height="120" fill="#5d4037"/><polygon points="280,300 390,230 500,300" fill="#3e2723"/>
          <rect x="360" y="350" width="60" height="70" fill="#ffe0b2" opacity="0.8"/>`,
      },
    },
    {
      file: 'seed-reed-marsh.svg',
      name: '芦苇荡样线.jpg（示意）',
      opts: {
        sky1: '#cfe8c9', sky2: '#7fb069', sun: '#fff9c4', reed: '#33691e', label: '芦苇荡 · 样线调查',
        motif: `<g stroke="#558b2f" stroke-width="5" stroke-linecap="round">
          <line x1="240" y1="600" x2="250" y2="260"/><line x1="300" y1="600" x2="290" y2="220"/>
          <line x1="620" y1="600" x2="630" y2="240"/><line x1="700" y1="600" x2="690" y2="280"/>
        </g>
          <ellipse cx="250" cy="250" rx="10" ry="46" fill="#8d6e63"/><ellipse cx="290" cy="210" rx="10" ry="42" fill="#a1887f"/>
          <ellipse cx="630" cy="230" rx="10" ry="44" fill="#8d6e63"/><ellipse cx="690" cy="270" rx="10" ry="40" fill="#a1887f"/>`,
      },
    },
    {
      file: 'seed-egret-pond.svg',
      name: '荷塘白鹭.jpg（示意）',
      opts: {
        sky1: '#b3e5fc', sky2: '#4dd0e1', sun: '#ffffff', reed: '#00695c', label: '荷塘 · 白鹭觅食',
        motif: `<ellipse cx="480" cy="430" rx="360" ry="70" fill="#00838f" opacity="0.55"/>
          <g fill="#ffffff">
            <ellipse cx="470" cy="330" rx="70" ry="42"/>
            <path d="M520 310 Q560 250 545 210 Q540 200 532 208 Q540 250 505 300 Z"/>
            <circle cx="540" cy="205" r="14"/>
            <polygon points="552,202 590,196 554,212" fill="#f9a825"/>
            <line x1="455" y1="370" x2="450" y2="430" stroke="#f9a825" stroke-width="6"/>
            <line x1="485" y1="370" x2="490" y2="430" stroke="#f9a825" stroke-width="6"/>
          </g>
          <ellipse cx="200" cy="470" rx="70" ry="18" fill="#2e7d32"/><ellipse cx="760" cy="480" rx="80" ry="20" fill="#2e7d32"/>`,
      },
    },
  ]
  for (const p of photos) {
    const fp = path.join(UPLOAD_DIR, p.file)
    if (!fs.existsSync(fp)) seedSvg(p.file, p.opts)
  }
  return photos
}

function buildDemoLogs() {
  const now = Date.now()
  const iso = (daysAgo, h = 10, m = 0) => new Date(now - daysAgo * 86400000 + h * 3600000 + m * 60000).toISOString()
  const photos = ensureSeedPhotos()

  // —— 演示日志 1：已提交（老师已有批注） ——
  const h1 = heading(2, '一、考察概况'); h1.attrs.blockId = 'seed1-h1'
  const p1 = paragraph('考察时间：2026-11-28 07:30–11:00；天气晴、微风；路线：湿地东侧观鸟屋 → 芦苇荡样线 → 荷塘浅水区。'); p1.attrs.blockId = 'seed1-p1'
  const h2 = heading(2, '二、物种记录'); h2.attrs.blockId = 'seed1-h2'
  const sp1 = speciesCard({ speciesId: 'sp-b02', nameCn: '白头鹎', nameLatin: 'Pycnonotus sinensis', count: 18, unit: '只', category: '鸟类', remark: '结小群在香樟树冠活动，鸣声频繁，可见亚成体。' }); sp1.attrs.blockId = 'seed1-sp1'
  const sp2 = speciesCard({ speciesId: 'sp-b01', nameCn: '麻雀', nameLatin: 'Passer montanus', count: 46, unit: '只', category: '鸟类', remark: '观鸟屋周边成群觅食。' }); sp2.attrs.blockId = 'seed1-sp2'
  const sp3 = speciesCard({ speciesId: 'sp-b04', nameCn: '白鹭', nameLatin: 'Egretta garzetta', count: 7, unit: '只', category: '鸟类', remark: '荷塘浅水区站立等待捕鱼。' }); sp3.attrs.blockId = 'seed1-sp3'
  const h3 = heading(2, '三、坐标点位与照片'); h3.attrs.blockId = 'seed1-h3'
  const co1 = coordinateBlock({ lat: 30.276543, lng: 120.087654, altitude: 8, note: '观鸟屋北侧芦苇荡入口，手机 GPS 单点定位。' }); co1.attrs.blockId = 'seed1-co1'
  const co2 = coordinateBlock({ lat: 30.2712, lng: 120.0934, altitude: 6, note: '荷塘浅水区，白鹭集中觅食位置。' }); co2.attrs.blockId = 'seed1-co2'
  const pg1 = photoGroup(photos.map((p, i) => ({ id: `seed-ph-${i + 1}`, name: p.name, url: `/uploads/${p.file}`, mime: 'image/svg+xml', size: 0 })))
  pg1.attrs.blockId = 'seed1-pg1'
  const h4 = heading(2, '四、样方统计'); h4.attrs.blockId = 'seed1-h4'
  const qt1 = quadratTable({
    title: '芦苇荡样方 Q1 统计（10m × 10m）',
    columns: ['样方编号', '物种', '学名', '个体数', '盖度(%)', '备注'],
    rows: [
      ['Q1-1', '白头鹎', 'Pycnonotus sinensis', '6', '25', '香樟层活动'],
      ['Q1-2', '麻雀', 'Passer montanus', '12', '40', '芦苇缘'],
      ['Q1-3', '芒草', 'Miscanthus sinensis', '30', '80', '优势种'],
      ['Q1-4', '狗尾草', 'Setaria viridis', '15', '35', '林缘'],
    ],
  })
  qt1.attrs.blockId = 'seed1-qt1'
  const p2 = paragraph('本次考察共记录鸟类 12 种、植物 8 种；芦苇荡样方中芒草盖度最高，冬季鸟类多集中在林缘与荷塘。'); p2.attrs.blockId = 'seed1-p2'

  const doc1 = { type: 'doc', content: [h1, p1, h2, sp1, sp2, sp3, h3, co1, co2, pg1, h4, qt1, p2] }

  // —— 演示日志 2：草稿（队员正在写） ——
  const d1 = paragraph('（草稿）明天前往天目山常绿阔叶林样地，先把样方统计表和坐标点位搭好，现场再补物种卡片和照片。'); d1.attrs.blockId = 'seed2-p1'
  const hb = heading(2, '样方设置'); hb.attrs.blockId = 'seed2-h1'
  const qt2 = quadratTable({
    title: '常绿阔叶林样方 T1（20m × 20m）',
    columns: ['样方编号', '物种', '学名', '个体数', '盖度(%)', '备注'],
    rows: [['T1-1', '樟树', 'Cinnamomum camphora', '', '', '乔木层'], ['T1-2', '毛竹', 'Phyllostachys edulis', '', '', '']],
  })
  qt2.attrs.blockId = 'seed2-qt1'
  const co3 = coordinateBlock({ lat: null, lng: null, altitude: null, note: '待现场定位' }); co3.attrs.blockId = 'seed2-co1'
  const pg2 = photoGroup([]); pg2.attrs.blockId = 'seed2-pg1'
  const doc2 = { type: 'doc', content: [d1, hb, qt2, co3, pg2, paragraph('')] }

  const logs = [
    {
      id: 'log-demo-wetland', title: '西溪湿地秋冬鸟类观察日志', author_id: 'u_member', status: 'submitted',
      content: doc1, created_at: iso(6, 8, 20), updated_at: iso(5, 16, 40), submitted_at: iso(5, 17, 5),
      annotations: [
        { id: 'ann-seed-1', block_id: 'seed1-sp1', author_id: 'u_teacher', text: '卡片信息完整。建议数量栏区分成鸟与幼鸟，并补充行为描述（觅食 / 鸣唱 / 飞行）。', created_at: iso(4, 9, 12) },
        { id: 'ann-seed-2', block_id: 'seed1-co1', author_id: 'u_teacher', text: '坐标请统一使用 WGS84 经纬度，并在备注写明定位设备与精度（米），方便后续统一上图。', created_at: iso(4, 9, 20) },
        { id: 'ann-seed-3', block_id: 'seed1-qt1', author_id: 'u_teacher', text: '盖度按目测均值填写；个体数为 0 时统一填 0 或留空，全表保持一致。表格可以再增加一列“物候期”。', created_at: iso(4, 10, 5) },
      ],
    },
    {
      id: 'log-demo-tianmu', title: '天目山常绿阔叶林样方调查（草稿）', author_id: 'u_member', status: 'draft',
      content: doc2, created_at: iso(1, 20, 10), updated_at: iso(0, 8, 30), submitted_at: null,
      annotations: [],
    },
  ]
  return logs
}

export function seedDatabase() {
  const userStmt = db.prepare(`INSERT OR IGNORE INTO users (id,name,role,title,color) VALUES (?,?,?,?,?)`)
  for (const u of USERS) userStmt.run(u.id, u.name, u.role, u.title, u.color)

  const spCount = db.prepare('SELECT COUNT(*) AS n FROM species').get().n
  if (Number(spCount) === 0) {
    const stmt = db.prepare(`INSERT INTO species (id,name_cn,name_latin,pinyin,initials,category,family,unit) VALUES (?,?,?,?,?,?,?,?)`)
    for (const s of SPECIES) stmt.run(s.id, s.nameCn, s.nameLatin, s.pinyin, s.initials, s.category, s.family, s.unit)
  }

  const logCount = db.prepare('SELECT COUNT(*) AS n FROM logs').get().n
  if (Number(logCount) === 0) {
    const logs = buildDemoLogs()
    const insLog = db.prepare(`INSERT INTO logs (id,title,author_id,status,content_json,created_at,updated_at,submitted_at) VALUES (?,?,?,?,?,?,?,?)`)
    const insAnn = db.prepare(`INSERT INTO annotations (id,log_id,block_id,author_id,text,created_at) VALUES (?,?,?,?,?,?)`)
    for (const l of logs) {
      insLog.run(l.id, l.title, l.author_id, l.status, JSON.stringify(l.content), l.created_at, l.updated_at, l.submitted_at)
      for (const a of l.annotations) insAnn.run(a.id, l.id, a.block_id, a.author_id, a.text, a.created_at)
    }
  }
}

seedDatabase()

// 便捷查询
export function getUser(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null
}

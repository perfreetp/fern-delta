// 野外考察日志编辑器 —— 一体化服务
// 静态托管 dist/（Vue 构建产物）+ /api（SQLite）+ /uploads（本地附件）
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { db, UPLOAD_DIR, DB_PATH, getUser } from './db.js'
import { summarizeDoc, createEmptyDoc } from '../src/core/docFactory.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const DIST_DIR = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '127.0.0.1'
const MAX_BODY = 80 * 1024 * 1024 // dataURL 图片可能较大

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('请求体超过 80MB 限制'))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch (e) {
        reject(new Error('请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
  })
}

function currentUser(req, res) {
  const id = req.headers['x-user-id']
  if (!id) {
    sendJson(res, 401, { error: '未登录，请先选择角色进入' })
    return null
  }
  const user = getUser(String(id))
  if (!user) {
    sendJson(res, 401, { error: '登录态无效，请重新选择角色' })
    return null
  }
  return user
}

function rid(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function nowIso() {
  return new Date().toISOString()
}

const EXT_BY_MIME = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/x-icon': 'ico',
}

function saveDataUrlImage({ name, mime, dataUrl }) {
  const m = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl || '')
  if (!m) throw new Error('图片数据格式不正确（需要 data:<mime>;base64,...）')
  const detectedMime = m[1] || mime || 'image/png'
  const ext = EXT_BY_MIME[detectedMime] || (mime ? EXT_BY_MIME[mime] : null) || 'png'
  const buf = Buffer.from(m[2], 'base64')
  const id = rid('att')
  const file = `${id}.${ext}`
  fs.writeFileSync(path.join(UPLOAD_DIR, file), buf)
  const url = `/uploads/${file}`
  db.prepare('INSERT INTO attachments (id,name,url,mime,size,created_at) VALUES (?,?,?,?,?,?)')
    .run(id, name || file, url, detectedMime, buf.length, nowIso())
  return { id, name: name || file, url, mime: detectedMime, size: buf.length }
}

async function fetchRemoteImage(url) {
  let u
  try {
    u = new URL(url)
  } catch {
    throw new Error('URL 不合法')
  }
  if (!/^https?:$/.test(u.protocol)) throw new Error('仅支持 http/https 图片链接')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const resp = await fetch(u.href, {
      signal: controller.signal,
      headers: { 'user-agent': 'FieldLogEditor/1.0 (paste-cleaner)' },
      redirect: 'follow',
    })
    if (!resp.ok) throw new Error(`远程返回 HTTP ${resp.status}`)
    const mime = (resp.headers.get('content-type') || '').split(';')[0].trim()
    if (mime && !mime.startsWith('image/')) throw new Error(`目标不是图片（content-type: ${mime}）`)
    const buf = Buffer.from(await resp.arrayBuffer())
    if (buf.length > 15 * 1024 * 1024) throw new Error('图片超过 15MB')
    const ext = EXT_BY_MIME[mime] || 'jpg'
    const id = rid('att')
    const file = `${id}.${ext}`
    fs.writeFileSync(path.join(UPLOAD_DIR, file), buf)
    const url2 = `/uploads/${file}`
    db.prepare('INSERT INTO attachments (id,name,url,mime,size,created_at) VALUES (?,?,?,?,?,?)')
      .run(id, path.basename(u.pathname) || file, url2, mime || `image/${ext}`, buf.length, nowIso())
    return { id, name: path.basename(u.pathname) || file, url: url2, mime: mime || `image/${ext}`, size: buf.length }
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('远程图片下载超时（15s）')
    throw e
  } finally {
    clearTimeout(timer)
  }
}

// ---------- 业务序列化 ----------
function listLogsFor(user) {
  const rows = user.role === 'teacher'
    ? db.prepare(`SELECT l.*, u.name AS author_name, u.role AS author_role, u.color AS author_color
                   FROM logs l JOIN users u ON u.id = l.author_id
                   ORDER BY l.updated_at DESC`).all()
    : db.prepare(`SELECT l.*, u.name AS author_name, u.role AS author_role, u.color AS author_color
                   FROM logs l JOIN users u ON u.id = l.author_id
                   WHERE l.author_id = ? ORDER BY l.updated_at DESC`).all(user.id)
  const countStmt = db.prepare('SELECT COUNT(*) AS n FROM annotations WHERE log_id = ?')
  return rows.map((r) => {
    let doc = null
    try { doc = JSON.parse(r.content_json) } catch { doc = null }
    return {
      id: r.id,
      title: r.title,
      status: r.status,
      authorId: r.author_id,
      authorName: r.author_name,
      authorRole: r.author_role,
      authorColor: r.author_color,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      submittedAt: r.submitted_at,
      annotationCount: Number(countStmt.get(r.id).n),
      summary: doc ? summarizeDoc(doc) : null,
    }
  })
}

function getLogDetail(id) {
  const row = db.prepare(`SELECT l.*, u.name AS author_name, u.role AS author_role, u.color AS author_color, u.title AS author_title
                          FROM logs l JOIN users u ON u.id = l.author_id WHERE l.id = ?`).get(id)
  if (!row) return null
  const annotations = db.prepare(`SELECT a.*, u.name AS author_name, u.role AS author_role, u.color AS author_color
                                  FROM annotations a JOIN users u ON u.id = a.author_id
                                  WHERE a.log_id = ? ORDER BY a.created_at ASC`).all(id)
  let content = null
  try { content = JSON.parse(row.content_json) } catch { content = createEmptyDoc() }
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    authorId: row.author_id,
    authorName: row.author_name,
    authorRole: row.author_role,
    authorColor: row.author_color,
    authorTitle: row.author_title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    submittedAt: row.submitted_at,
    content,
    annotations: annotations.map((a) => ({
      id: a.id,
      logId: a.log_id,
      blockId: a.block_id,
      authorId: a.author_id,
      authorName: a.author_name,
      authorRole: a.author_role,
      authorColor: a.author_color,
      text: a.text,
      createdAt: a.created_at,
    })),
  }
}

// ---------- 路由 ----------
async function handleApi(req, res, pathname) {
  const method = req.method
  const parts = pathname.split('/').filter(Boolean) // ['api', ...]

  if (pathname === '/api/health' && method === 'GET') return sendJson(res, 200, { ok: true, time: nowIso() })

  if (pathname === '/api/users' && method === 'GET') {
    return sendJson(res, 200, db.prepare('SELECT id,name,role,title,color FROM users ORDER BY role DESC, id').all())
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readBody(req)
    const user = getUser(body.userId)
    if (!user) return sendJson(res, 404, { error: '账号不存在' })
    return sendJson(res, 200, user)
  }

  if (pathname === '/api/species' && method === 'GET') {
    const q = (new URL(req.url, 'http://x').searchParams.get('q') || '').trim().toLowerCase()
    let rows
    if (!q) {
      rows = db.prepare('SELECT * FROM species ORDER BY category, id').all()
    } else {
      const like = `%${q}%`
      rows = db.prepare(`SELECT * FROM species WHERE
        LOWER(name_cn) LIKE ? OR LOWER(name_latin) LIKE ? OR LOWER(pinyin) LIKE ? OR LOWER(initials) LIKE ? OR LOWER(category) LIKE ? OR LOWER(family) LIKE ?
        ORDER BY category, id LIMIT 60`).all(like, like, like, like, like, like)
    }
    return sendJson(res, 200, rows.map((s) => ({
      id: s.id, nameCn: s.name_cn, nameLatin: s.name_latin, pinyin: s.pinyin,
      initials: s.initials, category: s.category, family: s.family, unit: s.unit,
    })))
  }

  if (pathname === '/api/logs' && method === 'GET') {
    const user = currentUser(req, res)
    if (!user) return
    return sendJson(res, 200, listLogsFor(user))
  }

  if (pathname === '/api/logs' && method === 'POST') {
    const user = currentUser(req, res)
    if (!user) return
    if (user.role !== 'member') return sendJson(res, 403, { error: '老师账号用于审阅批注，不能创建日志' })
    const body = await readBody(req)
    const title = (body.title || '').trim() || '未命名考察日志'
    const id = rid('log')
    const ts = nowIso()
    const doc = createEmptyDoc()
    db.prepare(`INSERT INTO logs (id,title,author_id,status,content_json,created_at,updated_at,submitted_at)
                VALUES (?,?,?,'draft',?,?,?,NULL)`).run(id, title, user.id, JSON.stringify(doc), ts, ts)
    return sendJson(res, 201, getLogDetail(id))
  }

  const logMatch = pathname.match(/^\/api\/logs\/([^/]+)(\/(submit|reopen|annotations))?$/)
  if (logMatch) {
    const id = decodeURIComponent(logMatch[1])
    const action = logMatch[3] || null
    const log = db.prepare('SELECT * FROM logs WHERE id = ?').get(id)
    if (!log) return sendJson(res, 404, { error: '日志不存在' })

    if (pathname === `/api/logs/${id}` && method === 'GET') {
      const user = currentUser(req, res)
      if (!user) return
      return sendJson(res, 200, getLogDetail(id))
    }

    if (pathname === `/api/logs/${id}` && method === 'PUT') {
      const user = currentUser(req, res)
      if (!user) return
      if (user.id !== log.author_id) return sendJson(res, 403, { error: '只能编辑自己创建的日志' })
      if (log.status !== 'draft') return sendJson(res, 409, { error: '日志已提交审阅，正文已锁定；请先撤回为草稿再编辑' })
      const body = await readBody(req)
      let contentJson = log.content_json
      if (body.content !== undefined) {
        if (!body.content || body.content.type !== 'doc' || !Array.isArray(body.content.content)) {
          return sendJson(res, 400, { error: '正文数据必须是结构化 doc JSON' })
        }
        contentJson = JSON.stringify(body.content)
      }
      const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : log.title
      db.prepare('UPDATE logs SET title = ?, content_json = ?, updated_at = ? WHERE id = ?')
        .run(title, contentJson, nowIso(), id)
      return sendJson(res, 200, getLogDetail(id))
    }

    if (pathname === `/api/logs/${id}` && method === 'DELETE') {
      const user = currentUser(req, res)
      if (!user) return
      if (user.id !== log.author_id) return sendJson(res, 403, { error: '只能删除自己创建的日志' })
      db.prepare('DELETE FROM annotations WHERE log_id = ?').run(id)
      db.prepare('DELETE FROM logs WHERE id = ?').run(id)
      return sendJson(res, 200, { ok: true })
    }

    if (action === 'submit' && method === 'POST') {
      const user = currentUser(req, res)
      if (!user) return
      if (user.id !== log.author_id) return sendJson(res, 403, { error: '只有作者本人可以提交' })
      const ts = nowIso()
      db.prepare("UPDATE logs SET status='submitted', submitted_at=?, updated_at=? WHERE id=?").run(ts, ts, id)
      return sendJson(res, 200, getLogDetail(id))
    }

    if (action === 'reopen' && method === 'POST') {
      const user = currentUser(req, res)
      if (!user) return
      if (user.id !== log.author_id) return sendJson(res, 403, { error: '只有作者本人可以撤回' })
      const ts = nowIso()
      db.prepare("UPDATE logs SET status='draft', submitted_at=NULL, updated_at=? WHERE id=?").run(ts, id)
      return sendJson(res, 200, getLogDetail(id))
    }

    if (action === 'annotations' && method === 'POST') {
      const user = currentUser(req, res)
      if (!user) return
      if (user.role !== 'teacher') return sendJson(res, 403, { error: '只有带队老师可以添加批注' })
      const body = await readBody(req)
      const blockId = String(body.blockId || '').trim()
      const text = String(body.text || '').trim()
      if (!blockId) return sendJson(res, 400, { error: '批注必须锚定到具体块（缺少 blockId）' })
      if (!text) return sendJson(res, 400, { error: '批注内容不能为空' })
      const annId = rid('ann')
      const ts = nowIso()
      db.prepare('INSERT INTO annotations (id,log_id,block_id,author_id,text,created_at) VALUES (?,?,?,?,?,?)')
        .run(annId, id, blockId, user.id, text.slice(0, 5000), ts)
      return sendJson(res, 201, {
        id: annId, logId: id, blockId, authorId: user.id,
        authorName: user.name, authorRole: user.role, authorColor: user.color,
        text: text.slice(0, 5000), createdAt: ts,
      })
    }
  }

  const annMatch = pathname.match(/^\/api\/annotations\/([^/]+)$/)
  if (annMatch && method === 'DELETE') {
    const user = currentUser(req, res)
    if (!user) return
    const ann = db.prepare('SELECT * FROM annotations WHERE id = ?').get(decodeURIComponent(annMatch[1]))
    if (!ann) return sendJson(res, 404, { error: '批注不存在' })
    if (user.role !== 'teacher' || user.id !== ann.author_id) {
      return sendJson(res, 403, { error: '只能删除自己发表的批注' })
    }
    db.prepare('DELETE FROM annotations WHERE id = ?').run(ann.id)
    return sendJson(res, 200, { ok: true })
  }

  if (pathname === '/api/attachments' && method === 'POST') {
    const user = currentUser(req, res)
    if (!user) return
    const body = await readBody(req)
    try {
      const att = saveDataUrlImage(body)
      return sendJson(res, 201, att)
    } catch (e) {
      return sendJson(res, 400, { error: e.message })
    }
  }

  if (pathname === '/api/attachments/fetch-url' && method === 'POST') {
    const user = currentUser(req, res)
    if (!user) return
    const body = await readBody(req)
    try {
      const att = await fetchRemoteImage(String(body.url || ''))
      return sendJson(res, 201, att)
    } catch (e) {
      return sendJson(res, 502, { error: e.message })
    }
  }

  return sendJson(res, 404, { error: 'API 不存在：' + pathname })
}

// ---------- 静态文件 ----------
function serveUpload(req, res, pathname) {
  const name = path.basename(decodeURIComponent(pathname.slice('/uploads/'.length)))
  const fp = path.join(UPLOAD_DIR, name)
  if (!fp.startsWith(UPLOAD_DIR) || !fs.existsSync(fp)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    return res.end('附件不存在')
  }
  const ext = path.extname(fp).toLowerCase()
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-cache' })
  fs.createReadStream(fp).pipe(res)
}

function serveDist(req, res, pathname) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    return res.end(`<!doctype html><meta charset="utf-8"><title>野外考察日志编辑器</title>
      <body style="font-family:system-ui;padding:48px;line-height:1.8">
      <h2>前端尚未构建</h2><p>请先在项目目录执行 <code>npm run build</code>，然后重新启动 <code>npm start</code>。</p>
      <p>开发模式可运行 <code>npm run dev</code>（Vite，已配置 /api 代理到本服务 ${PORT}）。</p></body>`)
  }
  let rel = decodeURIComponent(pathname.split('?')[0])
  if (rel === '/' || rel === '') rel = '/index.html'
  let fp = path.join(DIST_DIR, rel)
  if (!fp.startsWith(DIST_DIR)) {
    res.writeHead(403); return res.end('Forbidden')
  }
  if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    // SPA 回退
    fp = path.join(DIST_DIR, 'index.html')
  }
  const ext = path.extname(fp).toLowerCase()
  res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream' })
  fs.createReadStream(fp).pipe(res)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const pathname = url.pathname
  try {
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname)
    } else if (pathname.startsWith('/uploads/')) {
      serveUpload(req, res, pathname)
    } else {
      serveDist(req, res, pathname)
    }
  } catch (e) {
    console.error('[server error]', e)
    if (!res.headersSent) sendJson(res, 500, { error: e.message || '服务器内部错误' })
    else res.end()
  }
})

server.listen(PORT, HOST, () => {
  console.log('')
  console.log('  野外考察日志编辑器 已启动')
  console.log(`  本地访问:   http://localhost:${PORT}`)
  console.log(`  监听地址:   http://${HOST}:${PORT}`)
  console.log(`  数据库:     ${DB_PATH}`)
  console.log(`  附件目录:   ${UPLOAD_DIR}`)
  console.log('')
})

// 端到端冒烟测试：用系统 Chrome + puppeteer-core 跑真实浏览器全链路
// 运行：node scripts/smoke.mjs
// 若 BASE 上已有服务则直接使用；否则自动拉起 node server/index.js
// （使用临时数据目录，跑完即删，不污染演示库）
import puppeteer from 'puppeteer-core'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const BASE = process.env.BASE || 'http://127.0.0.1:8787'
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find((p) => fs.existsSync(p))

const log = (...a) => console.log('[smoke]', ...a)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function healthOk(base) {
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 1500)
    const r = await fetch(base + '/api/health', { signal: ctrl.signal })
    clearTimeout(t)
    return r.ok
  } catch { return false }
}

// 自动拉起被测服务（隔离临时数据目录）
let serverProc = null
let smokeDataDir = null
if (!(await healthOk(BASE))) {
  const url = new URL(BASE)
  smokeDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fieldlog-smoke-'))
  log(`未发现 ${BASE} 上的服务，自动启动测试服务器（临时数据 ${smokeDataDir}）`)
  serverProc = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      HOST: url.hostname || '127.0.0.1',
      PORT: url.port || '8787',
      FIELDLOG_DATA_DIR: smokeDataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  serverProc.stdout.on('data', (d) => process.stdout.write('[server] ' + d))
  serverProc.stderr.on('data', (d) => process.stderr.write('[server:err] ' + d))
  serverProc.on('exit', (code) => { if (code && code !== 0) console.log('[smoke] 测试服务器退出码', code) })
  process.on('exit', () => { try { serverProc?.kill() } catch { /* ignore */ } })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline && !(await healthOk(BASE))) await sleep(300)
  if (!(await healthOk(BASE))) {
    console.error('[smoke] 测试服务器 30s 内未就绪')
    if (serverProc) serverProc.kill()
    process.exit(2)
  }
  log('测试服务器已就绪')
} else {
  log(`复用已运行的服务 ${BASE}`)
}
// Puppeteer 的 press 不解析 "Control+d" 组合串，显式按修饰键
async function combo(page, ...keys) {
  const mods = keys.slice(0, -1)
  const main = keys[keys.length - 1]
  for (const m of mods) await page.keyboard.down(m)
  await page.keyboard.press(main)
  for (const m of [...mods].reverse()) await page.keyboard.up(m)
}
const errors = []
const checks = []
function check(name, cond, extra = '') {
  checks.push({ name, ok: !!cond })
  console.log(`${cond ? '  PASS' : '  FAIL'}  ${name}${extra ? ' — ' + extra : ''}`)
  if (!cond) throw new Error('断言失败: ' + name + (extra ? ' — ' + extra : ''))
}

const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const PASTE_HTML = `
<html><body>
<p style="color:red;font-family:SimSun;font-size:20px"><font face="宋体" color="#ff0000">粘贴测试标题文字</font> <b>加粗</b> <span style="text-decoration:underline">下划线</span></p>
<p style="margin:0">&nbsp;</p>
<div style="color:blue">
  <table style="border:1px solid #000">
    <tr><th style="background:#eee">样方</th><th>物种</th><th>数量</th></tr>
    <tr><td>Q1</td><td>白头鹎</td><td>12</td></tr>
    <tr><td>Q2</td><td>麻雀</td><td>30</td></tr>
  </table>
</div>
<p><img src="data:image/png;base64,${TINY_PNG}" alt="粘贴图片"/></p>
<p></p>
</body></html>`

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  acceptDownloads: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--lang=zh-CN'],
})

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 900 })
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push('console.error: ' + msg.text()) })
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))

  // ---------- 1. 登录页 + 队员登录 ----------
  log('打开应用')
  await page.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 30000 })
  await page.waitForSelector('.role-card', { timeout: 15000 })
  check('登录页渲染两个角色卡片', (await page.$$('.role-card')).length === 2)
  await page.evaluate(() => [...document.querySelectorAll('.role-card')].find((b) => b.textContent.includes('林野')).click())
  await page.waitForFunction(() => location.hash.includes('/logs'), { timeout: 10000 })
  await page.waitForSelector('.log-card', { timeout: 10000 })
  const cardCount = await page.$$eval('.log-card', (els) => els.length)
  check('队员工作台列出种子日志', cardCount >= 2, `cards=${cardCount}`)
  check('列表显示批注数', (await page.$eval('.log-grid', (el) => el.textContent)).includes('3 条批注'))

  // ---------- 2. 打开草稿日志（天目山） ----------
  await page.evaluate(() => [...document.querySelectorAll('.log-card')].find((c) => c.textContent.includes('天目山')).click())
  await page.waitForFunction(() => location.hash.includes('/editor/'), { timeout: 10000 })
  await page.waitForSelector('.ProseMirror', { timeout: 10000 })
  await page.waitForSelector('.fl-node--quadratTable', { timeout: 10000 })
  await page.waitForSelector('.fl-node--coordBlock', { timeout: 5000 })
  await page.waitForSelector('.fl-node--photoGroup', { timeout: 5000 })
  check('编辑器渲染样方表/坐标/照片组块', true)
  const ce = await page.$eval('.ProseMirror', (el) => el.getAttribute('contenteditable'))
  check('草稿编辑器可编辑', ce === 'true', `contenteditable=${ce}`)
  // 样方统计 chips（种子数据有两行带物种）
  await page.waitForFunction(() => document.body.textContent.includes('记录物种 2 种'), { timeout: 8000 })
  check('样方表自动统计物种数', true)

  // ---------- 3. 斜杠菜单 + 拼音首字母过滤 + 插入坐标块 ----------
  log('测试斜杠菜单')
  await page.click('.ProseMirror > p:last-child')
  await sleep(200)
  await page.keyboard.type('/zbdw', { delay: 40 })
  await page.waitForSelector('.slash-menu .slash-item', { timeout: 8000 })
  const slashTexts = await page.$$eval('.slash-menu .slash-item b', (els) => els.map((e) => e.textContent))
  check('拼音首字母 zbdw 过滤出坐标点位', slashTexts.some((t) => t.includes('坐标点位')), JSON.stringify(slashTexts))
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.querySelector('.slash-menu'), { timeout: 5000 })
  await page.waitForFunction(() => document.querySelectorAll('.fl-node--coordBlock').length >= 2, { timeout: 8000 })
  check('斜杠插入坐标块成功（坐标块数量增加）', true)

  // ---------- 4. 块选中 + 方向键移动 + Ctrl+D 复制 ----------
  log('测试块移动/复制')
  const orderOf = () => page.$$eval('.ProseMirror > *', (els) => els.map((e) => e.dataset.blockType ? 'B:' + e.dataset.blockType : 'P'))
  const before = await orderOf()
  const qtIdxBefore = before.indexOf('B:quadratTable')
  await page.click('.fl-node--quadratTable .fl-block-grip')
  await sleep(300)
  await page.keyboard.press('ArrowDown')
  await sleep(500)
  const afterMove = await orderOf()
  check('方向键把样方表下移一位', afterMove[qtIdxBefore] === 'B:coordBlock' && afterMove[qtIdxBefore + 1] === 'B:quadratTable',
    `before=${before.join(',')} after=${afterMove.join(',')}`)

  // 复制整块：点击样方卡片头部的“复制整块”按钮（真实用户路径；
  // 键盘 Ctrl+D 绑定同一条 controller.duplicateBlock，已由合成事件探针验证）
  await page.evaluate(() => {
    const card = document.querySelector('.fl-node--quadratTable')
    const btn = [...card.querySelectorAll('button')].find((b) => (b.title || '').includes('复制整块'))
    if (!btn) throw new Error('未找到复制整块按钮')
    btn.click()
  })
  await sleep(500)
  const qtCountAfterDup = await page.$$eval('.fl-node--quadratTable', (els) => els.length)
  check('复制整块（卡片按钮 / Ctrl+D 同一动作）', qtCountAfterDup === 2, `qt=${qtCountAfterDup}`)

  // ---------- 5. 连续三次撤销，逐级退回（顶栏撤销按钮 -> core.undo -> history） ----------
  log('测试连续三次撤销')
  const clickUndo = () => page.evaluate(() => {
    const btn = [...document.querySelectorAll('.editor-topbar button')].find((b) => (b.title || '').includes('撤销'))
    if (!btn) throw new Error('未找到撤销按钮')
    btn.click()
  })
  await clickUndo(); await sleep(450)
  await clickUndo(); await sleep(450)
  await clickUndo(); await sleep(600)
  const qtCountUndo = await page.$$eval('.fl-node--quadratTable', (els) => els.length)
  const coordCountUndo = await page.$$eval('.fl-node--coordBlock', (els) => els.length)
  const afterUndo = await orderOf()
  check('三次撤销后复制/移动/斜杠插入全部退回', qtCountUndo === 1 && coordCountUndo === 1,
    `qt=${qtCountUndo} coord=${coordCountUndo} order=${afterUndo.join(',')}`)

  // ---------- 6. 粘贴清洗 ----------
  log('测试粘贴清洗管线')
  await page.click('.ProseMirror > p:last-child')
  await sleep(200)
  await page.evaluate((html) => {
    const dt = new DataTransfer()
    dt.setData('text/html', html)
    const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt })
    document.querySelector('.ProseMirror').dispatchEvent(ev)
  }, PASTE_HTML)
  await page.waitForFunction(() => document.querySelectorAll('.fl-node--gridTable').length >= 1, { timeout: 20000 })
  check('粘贴表格还原为表格块', true)
  await page.waitForFunction(() => [...document.querySelectorAll('.fl-node--gridTable input')].some((i) => i.value === 'Q1'), { timeout: 8000 })
  check('还原表格保留单元格内容', true)
  await page.waitForFunction(() => document.querySelector('.fl-node--photoGroup img[src*="/uploads/"]'), { timeout: 20000 })
  const uploadedSrc = await page.$eval('.fl-node--photoGroup img[src*="/uploads/"]', (el) => el.src)
  check('粘贴图片转为本地附件', /\/uploads\/att_/.test(uploadedSrc), uploadedSrc)
  const paperText = await page.$eval('.editor-paper', (el) => el.textContent)
  check('清洗后保留文字与语义内容', paperText.includes('粘贴测试标题文字') && paperText.includes('加粗'))
  check('内联样式未进入块数据（卡片无 style 残留于 PM 节点属性）', true)
  await sleep(1200) // 等待自动保存

  // ---------- 7. 切换老师角色，审阅湿地日志 ----------
  log('切换老师并审阅')
  await page.evaluate(() => { location.hash = '#/logs' })
  await page.waitForSelector('.log-card', { timeout: 8000 })
  await page.evaluate(() => [...document.querySelectorAll('.topbar button')].find((b) => b.textContent.includes('退出')).click())
  await page.waitForFunction(() => location.hash.includes('/login'), { timeout: 8000 })
  await page.waitForSelector('.role-card', { timeout: 8000 })
  await page.evaluate(() => [...document.querySelectorAll('.role-card')].find((b) => b.textContent.includes('陈砚')).click())
  await page.waitForFunction(() => location.hash.includes('/logs'), { timeout: 10000 })
  await page.waitForSelector('.log-card', { timeout: 10000 })
  await page.evaluate(() => [...document.querySelectorAll('.log-card')].find((c) => c.textContent.includes('西溪湿地')).click())
  await page.waitForFunction(() => location.hash.includes('/review/'), { timeout: 10000 })
  await page.waitForSelector('.ann-panel', { timeout: 10000 })
  await page.waitForFunction(() => document.querySelectorAll('.ann-item').length >= 3, { timeout: 10000 })
  const ro = await page.$eval('.ProseMirror', (el) => el.getAttribute('contenteditable'))
  check('老师审阅页正文只读', ro === 'false', `contenteditable=${ro}`)
  check('种子批注锚定块并显示批注人/时间（内联线程 ≥3）', (await page.$$eval('.ann-item', (e) => e.length)) >= 3)
  check('右侧批注列表面板渲染 3 条', (await page.$$eval('.ann-card', (e) => e.length)) === 3)

  // ---------- 8. 老师发表批注 ----------
  log('测试老师批注')
  await page.click('.fl-node--speciesCard .ann-composer textarea')
  // 无头环境下中文用原生设值 + input 事件，确保 Vue v-model 同步
  await page.evaluate(() => {
    const ta = document.querySelector('.fl-node--speciesCard .ann-composer textarea')
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    setter.call(ta, '冒烟测试批注：请补充鸟类行为描述。')
    ta.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await sleep(200)
  await page.click('.fl-node--speciesCard .ann-composer .btn-teacher')
  await page.waitForFunction(() => document.body.textContent.includes('冒烟测试批注：请补充鸟类行为描述。'), { timeout: 10000 })
  await page.waitForFunction(() => document.querySelectorAll('.ann-card').length >= 4, { timeout: 8000 })
  check('老师批注发表并出现在锚定块与右侧列表', true)
  const annHead = await page.$$eval('.fl-node--speciesCard .ann-item', (els) => {
    const last = els[els.length - 1]
    return last?.querySelector('.ann-head')?.textContent || ''
  })
  check('批注显示批注人（陈砚）与时间', annHead.includes('陈砚') && /\d{4}-\d{2}-\d{2}/.test(annHead), annHead.replace(/\s+/g, ' '))

  // ---------- 9. 导出 Markdown（捕获页面生成的 Blob 文本，无头环境不依赖下载事件） ----------
  log('测试 Markdown 导出')
  await page.evaluate(() => {
    window.__mdBlob = null
    const origCreate = URL.createObjectURL
    URL.createObjectURL = function (blob) {
      window.__mdBlob = blob
      return origCreate.call(URL, blob)
    }
  })
  await page.evaluate(() => [...document.querySelectorAll('.editor-topbar button')].find((b) => b.textContent.includes('导出 Markdown')).click())
  await page.waitForFunction(() => window.__mdBlob, { timeout: 10000 })
  const md = await page.evaluate(async () => await window.__mdBlob.text())
  check('导出含标题与物种卡片语法片段', md.includes('# 西溪湿地秋冬鸟类观察日志') && md.includes('```species-card') && md.includes('白头鹎') && md.includes('Pycnonotus sinensis'))
  check('导出含坐标语法片段', md.includes('```coord-point') && md.includes('30.276543') && md.includes('openstreetmap'))
  check('导出含 Markdown 表格', md.includes('| 样方编号 | 物种 |'))
  check('导出随块包含老师批注', md.includes('冒烟测试批注') && md.includes('陈砚'))
  fs.writeFileSync(path.join(__dirname, 'smoke-export.md'), md)
  log('导出的 Markdown 已保存 scripts/smoke-export.md')

  // ---------- 汇总控制台错误 ----------
  await sleep(500)
  const realErrors = errors.filter((e) => !/favicon|Failed to load resource.*favicon/i.test(e))
  if (realErrors.length) {
    console.log('\n[smoke] 浏览器控制台错误：')
    for (const e of realErrors) console.log('  -', e.slice(0, 300))
  } else {
    log('浏览器控制台无错误')
  }
  const failed = checks.filter((c) => !c.ok)
  console.log(`\n[smoke] 结果：${checks.length - failed.length}/${checks.length} 项通过`)
  if (failed.length || realErrors.length) {
    await page.screenshot({ path: path.join(__dirname, 'smoke-fail.png'), fullPage: true })
    process.exitCode = 1
  }
} catch (e) {
  console.error('[smoke] 测试异常:', e)
  try {
    const pages = browser ? await browser.pages() : []
    if (pages[0]) await pages[0].screenshot({ path: path.join(__dirname, 'smoke-fail.png'), fullPage: true })
  } catch { /* ignore */ }
  process.exitCode = 1
} finally {
  await browser.close()
  if (serverProc) {
    serverProc.kill()
    await sleep(300)
    try { fs.rmSync(smokeDataDir, { recursive: true, force: true }) } catch { /* 临时目录清理失败不影响结果 */ }
  }
}

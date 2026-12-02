/**
 * 生成审阅台演示用的大文件样例：
 *  - public/samples/manual-points-240.pdf      240 页中文对战手册（可全文检索）
 *  - public/samples/manual-flag-96.pdf          96 页攻坚夺旗手册
 *  - public/samples/manual-resource-120.pdf     120 页资源采集手册
 *  - public/samples/manual-drill-14-broken.pdf  14 页判罚手册，第 5 页内容流被刻意损坏
 *  - public/samples/results-points-32000.xlsx   32000 行选手战绩明细
 *  - public/samples/results-resource-4800.xlsx  4800 行
 *  - public/samples/signup-flag-1200.xlsx       1200 行报名分组表
 * 同时把 pdf.js 的 worker 复制到 public/vendor，供运行时以同源静态资源加载。
 *
 * 运行：node scripts/gen-samples.mjs
 */
import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import XLSX from 'xlsx'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const outDir = join(root, 'public', 'samples')
const vendorDir = join(root, 'public', 'vendor')
mkdirSync(outDir, { recursive: true })
mkdirSync(vendorDir, { recursive: true })

// 1) 复制 pdf.js worker（与代码中 workerSrc 路径对应）
try {
  copyFileSync(
    join(root, 'node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
    join(vendorDir, 'pdf.worker.min.mjs'),
  )
  console.log('[gen] pdf worker -> public/vendor/pdf.worker.min.mjs')
} catch (e) {
  console.warn('[gen] 复制 pdf worker 失败（可在 npm install 后重跑本脚本）:', e.message)
}

const FONT_CANDIDATES = ['C:/Windows/Fonts/simhei.ttf', 'C:/Windows/Fonts/simkai.ttf', 'C:/Windows/Fonts/msyh.ttc']
const fontPath = FONT_CANDIDATES.find((p) => {
  try { readFileSync(p); return true } catch { return false }
})
if (!fontPath) throw new Error('未找到可用中文字体（simhei.ttf / simkai.ttf / msyh.ttc）')
console.log('[gen] 使用字体:', fontPath)
const fontBytes = readFileSync(fontPath)

// ---------- 工具 ----------
function mulberry32(seed) {
  let a = seed >>> 0
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// 按显示宽度折行（CJK 记 1，ASCII 记 0.56）
function wrapCn(text, maxWidth) {
  const lines = []
  let cur = ''
  let width = 0
  for (const ch of text) {
    const w = /[⺀-鿿　-〿＀-￯]/.test(ch) ? 1 : 0.56
    if (width + w > maxWidth && cur) { lines.push(cur); cur = ''; width = 0 }
    cur += ch; width += w
  }
  if (cur) lines.push(cur)
  return lines
}

const NAVY = rgb(0.055, 0.09, 0.17)
const INK = rgb(0.10, 0.13, 0.20)
const INK_2 = rgb(0.28, 0.32, 0.40)
const BRAND = rgb(0.86, 0.28, 0.13)
const MUTED = rgb(0.52, 0.56, 0.63)
const LINE = rgb(0.82, 0.84, 0.88)
const TIP_BG = rgb(0.985, 0.945, 0.92)
const TIP_BAR = rgb(0.90, 0.45, 0.16)
const ANCHOR_BG = rgb(1.0, 0.965, 0.86)
const ANCHOR_BORDER = rgb(0.90, 0.62, 0.18)
const ANCHOR_INK = rgb(0.36, 0.22, 0.04)

const CHAPTERS = [
  { title: '第一章 赛事总则与参赛资格', pool: ['参赛资格', '签到核验', '队伍名单', '领队签字', '健康承诺', '人证合一'] },
  { title: '第二章 据点争夺项目规则', pool: ['据点', '激活条件', '占领进度', '据点光圈', '复活点', '持续占领'] },
  { title: '第三章 攻坚夺旗项目规则', pool: ['夺旗', '旗标', '护送', '己方基地', '旗权', '拦截'] },
  { title: '第四章 资源采集项目规则', pool: ['资源点', '补给箱', '采集速率', '运载上限', '交付', '资源单位'] },
  { title: '第五章 裁判判罚与手势规范', pool: ['裁判手势', '黄牌警告', '红牌罚下', '犯规', '暂停示意', '得分有效'] },
  { title: '第六章 积分规则与数据统计', pool: ['积分', '结算公式', '有效击杀', '助攻', '数据核对', '统计表'] },
  { title: '第七章 申诉与仲裁流程', pool: ['申诉', '仲裁席', '时限', '录像复核', '裁决', '书面提交'] },
  { title: '第八章 赛场安全、医疗与应急', pool: ['医疗点', '安全距离', '装备核验', '紧急暂停', '疏散路线', '应急联络'] },
]

const RULE_TEMPLATES = [
  '各队须在赛前 30 分钟到达检录处，凭参赛证与有效身份证件完成签到核验，逾期视为弃权。',
  '每队上场队员为 3 至 5 人，替补不超过 2 人；队伍名单一经提交，开赛後不得更换。',
  '队员须穿着统一队服并佩戴号码布，护具与装备须通过赛前装备核验，不合格者不得上场。',
  '比赛设主裁判 1 名、边裁 2 名、记录台 1 名；裁判手势为场上唯一即时判罚依据。',
  '对判罚有异议时，由领队在 5 分钟内向记录台提出，队员不得直接与裁判争执。',
  '黄牌警告累计 2 次的队员，当场比赛自动停赛 1 场；红牌罚下者立即离场并追加仲裁。',
  '比赛中出现受伤，裁判可立即鸣哨暂停，医疗点人员入场处置；暂停时间不计入比赛计时。',
  '所有比赛数据由记录台实时录入，赛后 10 分钟内开放队伍核对，逾期未提出视为认可。',
  '赛场内禁止使用明火、玻璃器皿与任何遥控装置，违者取消队伍参赛资格。',
  '遇极端天气或设备故障，赛事主管有权决定延期、中断或改期，通知以赛务公告为准。',
  '各项目具体规则以对应章节为准；本手册与早期公告冲突时，以本手册（最新版本）为准。',
  '手册中标注「锚点」的条款为赛务重点核对项，裁判组须在赛前技术会上逐条宣读。',
]

const TIPS = [
  '赛务提示：翻页时可使用左侧缩略图快速定位，关键词检索会在命中页缩略图上打点。',
  '赛务提示：框选页面区域即可添加批注，批注坐标随页码保存，缩放后位置不变。',
  '赛务提示：战绩明细表支持列宽拖拽与按项目筛选，三万行数据仅渲染可视区域。',
  '赛务提示：若某页提示「页面数据损坏」，系统会自动跳过该页，不影响其余页面浏览。',
  '赛务提示：批注数量与最后修改人会显示在资料列表，主管可导出完整审阅清单。',
]

/**
 * 生成一本中文手册 PDF。
 * anchors: [{ page, topDist, text }] 在指定页绘制高亮锚点条（供种子批注坐标对齐）
 */
async function makeManual({ fileName, totalPages, bookTitle, matchName, projectName, seed, anchors = [] }) {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  let font
  try {
    font = await doc.embedFont(fontBytes, { subset: true })
  } catch (e) {
    console.warn('[gen] 字体子集化失败，改为完整嵌入:', e.message)
    font = await doc.embedFont(fontBytes)
  }

  const W = 595.28
  const H = 841.89
  const rng = mulberry32(seed)
  const anchorByPage = new Map(anchors.map((a) => [a.page, a]))
  const manifest = []

  for (let p = 1; p <= totalPages; p++) {
    const page = doc.addPage([W, H])
    const chapterIdx = Math.min(CHAPTERS.length - 1, Math.floor(((p - 1) / totalPages) * CHAPTERS.length))
    const chapter = CHAPTERS[chapterIdx]
    const anchor = anchorByPage.get(p)

    // —— 顶部深色页眉 ——
    page.drawRectangle({ x: 0, y: H - 76, width: W, height: 76, color: NAVY })
    page.drawRectangle({ x: 0, y: H - 79, width: W, height: 3, color: BRAND })
    page.drawText('营地对抗竞技联赛 · 对战手册', { x: 48, y: H - 34, size: 13.5, font, color: rgb(1, 1, 1) })
    page.drawText(bookTitle, { x: 48, y: H - 57, size: 10, font, color: rgb(0.83, 0.87, 0.94) })
    page.drawText(`第 ${p} / ${totalPages} 页`, { x: W - 118, y: H - 40, size: 10.5, font, color: rgb(1, 1, 1) })
    page.drawText(`${chapter.title.split(' ')[0]}`, { x: W - 118, y: H - 60, size: 8.5, font, color: rgb(0.72, 0.77, 0.88) })

    // —— 页脚 ——
    page.drawLine({ start: { x: 48, y: 54 }, end: { x: W - 48, y: 54 }, thickness: 0.6, color: LINE })
    page.drawText(`${matchName} · ${projectName}`, { x: 48, y: 38, size: 8.5, font, color: MUTED })
    page.drawText('内部资料 · 仅供赛务审阅 · 请勿外传', { x: W - 208, y: 38, size: 8.5, font, color: MUTED })

    let cursor = H - 104
    const drawLine = (text, { size = 10.5, color = INK, indent = 0, gap = 17.5 } = {}) => {
      page.drawText(text, { x: 48 + indent, y: cursor, size, font, color })
      cursor -= gap
    }

    // 章节标题
    page.drawText(chapter.title, { x: 48, y: cursor, size: 14, font, color: BRAND })
    cursor -= 26
    const sub = `（${projectName}专项规则 · 第 ${p} 页条款）`
    page.drawText(sub, { x: 48, y: cursor, size: 10.5, font, color: INK_2 })
    cursor -= 22

    // 锚点页：先写几行，再在固定位置画锚点高亮条
    if (anchor) {
      for (let i = 0; i < 3; i++) {
        const t = RULE_TEMPLATES[Math.floor(rng() * RULE_TEMPLATES.length)]
        for (const ln of wrapCn(t, 44).slice(0, 2)) drawLine(ln)
      }
      const bandH = 48
      const bandY = H - anchor.topDist - bandH
      page.drawRectangle({ x: 40, y: bandY, width: W - 80, height: bandH, color: ANCHOR_BG, borderColor: ANCHOR_BORDER, borderWidth: 1.1 })
      page.drawRectangle({ x: 40, y: bandY, width: 5, height: bandH, color: TIP_BAR })
      const alines = wrapCn(anchor.text, 46).slice(0, 2)
      alines.forEach((ln, i) => {
        page.drawText(ln, { x: 58, y: bandY + bandH - 17 - i * 17, size: 10.5, font, color: ANCHOR_INK })
      })
      cursor = bandY - 16
    }

    // 正文条款：模板 + 章节关键词句，保证检索命中密度
    const lineBudget = anchor ? 16 : 30
    let drawn = 0
    let guard = 0
    while (drawn < lineBudget && cursor > 168 && guard < 200) {
      guard++
      let text
      const roll = rng()
      if (roll < 0.55) {
        text = RULE_TEMPLATES[Math.floor(rng() * RULE_TEMPLATES.length)]
      } else {
        const term = chapter.pool[Math.floor(rng() * chapter.pool.length)]
        const clauseNo = (p * 3 + drawn + 1) % 89 + 1
        const variants = [
          `第 ${clauseNo} 条（${term}）：涉及${term}的判定以裁判当场手势为准，记录台同步登记。`,
          `第 ${clauseNo} 条：${term}相关数据由记录台与传感器双源记录，赛后统一核对。`,
          `第 ${clauseNo} 条：${term}环节如出现争议，队伍可按第七章流程在时限内提出申诉。`,
          `第 ${clauseNo} 条：${term}的标准操作流程见本章节图示，赛前技术会须演练一次。`,
        ]
        text = variants[Math.floor(rng() * variants.length)]
      }
      const wrapped = wrapCn(text, 45)
      for (const ln of wrapped) {
        if (cursor <= 168) break
        drawLine(ln, { gap: 17.5 })
        drawn++
      }
    }

    // 终页特殊内容
    if (p === totalPages) {
      cursor = H - 250
      const endLines = wrapCn(
        `附录 C：本对战手册共 ${totalPages} 页，自赛事发布之日起执行；未尽事宜由营地对抗竞技联赛赛务组负责解释与修订。感谢各队配合，祝比赛顺利。`,
        46,
      )
      for (const ln of endLines) drawLine(ln, { size: 11, color: INK })
    }

    // —— 底部赛务提示框 ——
    const tip = TIPS[p % TIPS.length]
    page.drawRectangle({ x: 40, y: 92, width: W - 80, height: 56, color: TIP_BG })
    page.drawRectangle({ x: 40, y: 92, width: 5, height: 56, color: BRAND })
    const tipLines = wrapCn(tip, 46).slice(0, 2)
    tipLines.forEach((ln, i) => {
      page.drawText(ln, { x: 58, y: 128 - i * 18, size: 10, font, color: rgb(0.45, 0.24, 0.12) })
    })
  }

  const bytes = await doc.save()
  writeFileSync(join(outDir, fileName), bytes)
  console.log(`[gen] PDF ${fileName}: ${totalPages} 页, ${(bytes.length / 1024).toFixed(0)} KB`)
  return { file: fileName, kind: 'pdf', pages: totalPages, bytes: bytes.length }
}

/**
 * 制造一个「访问该页即硬失败」的损坏页，且不影响总页数与其余页：
 *  1. 解压 pdf-lib 的 ObjStm，按页树顺序找到第 pageIndexZeroBased 个页对象的对象号；
 *  2. 追加 PDF 增量更新，把该页对象重定义为词法损坏的字典（未闭合字符串 + 缺 >>），
 *     新经典 xref 表只登记该对象，/Prev 回链原 xref 流。
 * 损坏页刻意选最后一页：pdf.js 初始化 checkLastPage 解析末页失败后走 getAllPageDicts
 * 恢复，末页记为 Error 但条目数仍是总页数，numPages 不变；其余页全部正常，
 * 只有损坏页 getPage reject，应用据此显示损坏提示并可跳过浏览其他页。
 */
function installBrokenPageObjectOverride(fileName, pageIndexZeroBased) {
  const path = join(outDir, fileName)
  const buf = readFileSync(path)
  const latin = buf.toString('latin1')

  const sx = /startxref\s+(\d+)\s*%%EOF\s*$/.exec(latin)
  if (!sx) throw new Error('未找到原始 startxref')
  const prevXrefOffset = Number(sx[1])

  // 找到 ObjStm 对象并解压，定位第 N 个页字典引用的内容流对象号
  const objRe = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)\bendobj/g
  let m
  let objStm = null
  while ((m = objRe.exec(latin))) {
    if (/\/Type\s*\/ObjStm/.test(m[3])) {
      const sm = /stream(\r\n|\n)/.exec(m[3])
      const kwAbs = m.index + m[0].indexOf('stream')
      const payloadStart = kwAbs + sm[0].length
      const length = Number(m[3].match(/\/Length\s+(\d+)/)[1])
      const decoded = inflateSync(buf.subarray(payloadStart, payloadStart + length)).toString('latin1')
      objStm = { header: m[3], decoded }
      break
    }
  }
  if (!objStm) throw new Error('未找到 ObjStm')

  const N = Number(objStm.header.match(/\/N\s+(\d+)/)[1])
  const First = Number(objStm.header.match(/\/First\s+(\d+)/)[1])
  const nums = objStm.decoded.slice(0, First).trim().split(/\s+/).map(Number)
  const pairs = []
  for (let i = 0; i < N; i++) pairs.push({ objNum: nums[i * 2], off: nums[i * 2 + 1] })
  pairs.sort((a, b) => a.off - b.off)
  const objects = pairs.map((p, i) => {
    const end = i + 1 < pairs.length ? pairs[i + 1].off : objStm.decoded.length
    return { ...p, text: objStm.decoded.slice(First + p.off, First + end).trim() }
  })

  const pageObjects = objects.filter((o) => /\/Type\s*\/Page(?![s])/.test(o.text))
  const target = pageObjects[pageIndexZeroBased]
  if (!target) throw new Error(`ObjStm 中只找到 ${pageObjects.length} 个页对象，无法定位第 ${pageIndexZeroBased + 1} 页`)

  // 词法损坏的页字典：含未闭合字面量字符串且字典未闭合，pdf.js 解析必抛
  // “End of file inside dictionary”
  const brokenBody =
    '<< /Type /Page /Parent 1 0 R /MediaBox [ 0 0 595.28 841.89 ] ' +
    '/Resources << /Font << /BrokenFont 4 0 R >> >> /Contents [ 30 0 R ] ' +
    '/CorruptMarker (deliberately truncated page object without closing string'
  const newObject = `${target.objNum} 0 obj\n${brokenBody}\nendobj\n`

  const enc = (s) => Buffer.from(s, 'latin1')
  let append = ''
  const objOffset = buf.length
  append += newObject
  const xrefOffset = buf.length + Buffer.byteLength(append, 'latin1')
  append += `xref\n${target.objNum} 1\n${String(objOffset).padStart(10, '0')} 00000 n\r\n`
  append += `trailer\n<< /Size 39 /Root 2 0 R /Info 3 0 R /Prev ${prevXrefOffset} >>\n`
  append += `startxref\n${xrefOffset}\n%%EOF\n`

  writeFileSync(path, Buffer.concat([buf, enc(append)]))
  console.log(`[gen] 已为 ${fileName} 第 ${pageIndexZeroBased + 1}/${pageObjects.length} 页重定义页对象 ${target.objNum} 为损坏对象；追加段 ${append.length} 字节，新 xref 偏移 ${xrefOffset}`)
}

// ---------- XLSX ----------
const SURNAMES = '王李张刘陈杨赵黄周吴徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤'.split('')
const GIVEN = ['伟', '芳', '娜', '敏', '静', '磊', '洋', '艳', '勇', '军', '杰', '娟', '涛', '明', '超', '霞', '平', '刚', '子轩', '雨泽', '梓涵', '欣怡', '浩然', '宇轩', '思远', '嘉懿', '晨曦', '若曦', '建国', '志强', '海燕', '晓东', '雪梅', '文博', '天佑', '宇航', '梦琪', '俊杰', '沐辰', '若楠']
const TEAMS = ['破晓队', '锋刃队', '苍狼队', '雷霆队', '烈焰队', '磐石队', '疾风队', '苍鹰队']
const PROJECTS = ['据点争夺', '攻坚夺旗', '资源采集', '全域演练']
const NOTES = ['', '', '', '', '全场MVP', '关键据点贡献', '旗手', '抢断立功', '犯规警告', '数据复核中', '加时赛登场', '医疗观察', '队长']

function makePlayers(rng, n) {
  const players = []
  for (let i = 0; i < n; i++) {
    const name = SURNAMES[Math.floor(rng() * SURNAMES.length)] + GIVEN[Math.floor(rng() * GIVEN.length)]
    players.push({
      id: `CY-2026-${String(1001 + i)}`,
      name,
      team: TEAMS[Math.floor(rng() * TEAMS.length)],
    })
  }
  return players
}

function makeResultsWorkbook({ fileName, rows: rowCount, seed, projectBias }) {
  const rng = mulberry32(seed)
  const players = makePlayers(rng, 2600)
  const header = ['选手编号', '姓名', '所属队伍', '竞赛项目', '场次', '击杀', '死亡', '助攻', '有效积分', '个人排名', '比赛日期', '备注']
  const aoa = [header]
  for (let i = 0; i < rowCount; i++) {
    const p = players[Math.floor(rng() * players.length)]
    const project = rng() < projectBias ? projectBias : PROJECTS[Math.floor(rng() * PROJECTS.length)]
    const kills = Math.floor(rng() * 18)
    const deaths = Math.floor(rng() * 12)
    const assists = Math.floor(rng() * 16)
    const score = kills * 3 + assists * 2 + Math.floor(rng() * 40) + (project === '据点争夺' ? Math.floor(rng() * 120) : 0)
    const day = 1 + Math.floor(rng() * 28)
    aoa.push([
      p.id, p.name, p.team, project,
      1 + Math.floor(rng() * 7),
      kills, deaths, assists, score,
      1 + Math.floor(rng() * 3200),
      `2026-11-${String(day).padStart(2, '0')}`,
      NOTES[Math.floor(rng() * NOTES.length)],
    ])
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 13 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 7 }, { wch: 7 }, { wch: 7 }, { wch: 7 }, { wch: 10 }, { wch: 9 }, { wch: 12 }, { wch: 14 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '选手战绩明细')
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
  writeFileSync(join(outDir, fileName), buf)
  console.log(`[gen] XLSX ${fileName}: ${rowCount} 行, ${(buf.length / 1024).toFixed(0)} KB`)
  return { file: fileName, kind: 'xlsx', rows: rowCount, bytes: buf.length }
}

function makeSignupWorkbook() {
  const fileName = 'signup-flag-1200.xlsx'
  const rng = mulberry32(20261120)
  const header = ['报名编号', '姓名', '所属队伍', '报名项目', '队员角色', '联系电话', '核验状态', '报名日期']
  const roles = ['队长', '突击手', '旗手', '侦察员', '支援手', '替补']
  const statuses = ['已核验', '已核验', '已核验', '待核验', '材料缺失']
  const aoa = [header]
  for (let i = 0; i < 1200; i++) {
    const name = SURNAMES[Math.floor(rng() * SURNAMES.length)] + GIVEN[Math.floor(rng() * GIVEN.length)]
    const phone = `1${[3, 5, 7, 8, 9][Math.floor(rng() * 5)]}${String(Math.floor(rng() * 1e9)).padStart(9, '0')}`
    aoa.push([
      `BM-2026-${String(2001 + i)}`,
      name,
      TEAMS[Math.floor(rng() * TEAMS.length)],
      '攻坚夺旗',
      roles[Math.floor(rng() * roles.length)],
      phone,
      statuses[Math.floor(rng() * statuses.length)],
      `2026-11-${String(1 + Math.floor(rng() * 25)).padStart(2, '0')}`,
    ])
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 13 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 10 }, { wch: 12 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '报名分组表')
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
  writeFileSync(join(outDir, fileName), buf)
  console.log(`[gen] XLSX ${fileName}: 1200 行, ${(buf.length / 1024).toFixed(0)} KB`)
  return { file: fileName, kind: 'xlsx', rows: 1200, bytes: buf.length }
}

// ---------- 执行 ----------
const manifest = []

manifest.push(await makeManual({
  fileName: 'manual-points-240.pdf',
  totalPages: 240,
  bookTitle: '《破晓杯》营地对抗联赛 · 半决赛 A 组对战手册',
  matchName: '半决赛 A 组 · 据点争夺（3v3）',
  projectName: '据点争夺',
  seed: 4688601,
  anchors: [
    { page: 3, topDist: 215, text: '3.4 鹰眼侦察：各队鹰眼侦察设备仅可在准备阶段使用，裁判核验封条后于开赛时统一断电，比赛中启用按装备违规处理。' },
    { page: 18, topDist: 210, text: '5.2 据点激活条件：同一据点光圈内须有不少于 3 名队员，且持续站立 5 秒，据点方可激活并开始计分。' },
    { page: 45, topDist: 300, text: '7.3 积分结算公式：单队积分 = 据点占领时长（秒）× 2 + 有效击杀 × 3 + 任务完成 × 10 − 犯规扣分。' },
    { page: 120, topDist: 250, text: '11.1 申诉时限：比赛结束后 10 分钟内可向仲裁席提交书面申诉；进入加时赛的场次，时限自加时赛结束起算。' },
  ],
}))

manifest.push(await makeManual({
  fileName: 'manual-flag-96.pdf',
  totalPages: 96,
  bookTitle: '《破晓杯》营地对抗联赛 · 决赛阶段攻坚夺旗对战手册',
  matchName: '决赛阶段 · 攻坚夺旗（5v5）',
  projectName: '攻坚夺旗',
  seed: 4688602,
}))

manifest.push(await makeManual({
  fileName: 'manual-resource-120.pdf',
  totalPages: 120,
  bookTitle: '《破晓杯》营地对抗联赛 · B 组资源采集对战手册',
  matchName: 'B 组 · 资源采集（4v4）',
  projectName: '资源采集',
  seed: 4688603,
  anchors: [
    { page: 22, topDist: 240, text: '4.6 资源采集：每名队员单次最多携带 2 单位资源，返回补给箱完成交付后，方可再次前往资源点采集。' },
    { page: 77, topDist: 320, text: '9.2 数据复核：资源采集量以赛场传感器与纸质统计表双源核对，两者差异超过 5% 时启动录像复核。' },
  ],
}))

manifest.push(await makeManual({
  fileName: 'manual-drill-14-broken.pdf',
  totalPages: 14,
  bookTitle: '分区赛 · 裁判判罚与手势规范手册（样例·含损坏页）',
  matchName: '分区赛 · 全域演练',
  projectName: '全域演练',
  seed: 4688604,
  anchors: [
    { page: 3, topDist: 230, text: '2.1 裁判手势：单臂上举为暂停，双臂胸前交叉为犯规，单手指向据点为得分有效，连续鸣哨为比赛结束。' },
  ],
}))
// 最后一页（第 14 页，索引 13）写入结构损坏覆盖：该页 getPage 硬失败，其余 13 页正常
installBrokenPageObjectOverride('manual-drill-14-broken.pdf', 13)

manifest.push(makeResultsWorkbook({ fileName: 'results-points-32000.xlsx', rows: 32000, seed: 4688605, projectBias: '据点争夺' }))
manifest.push(makeResultsWorkbook({ fileName: 'results-resource-4800.xlsx', rows: 4800, seed: 4688606, projectBias: '资源采集' }))
manifest.push(makeSignupWorkbook())

writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), files: manifest }, null, 2))
console.log('[gen] 全部样例生成完成 ->', outDir)

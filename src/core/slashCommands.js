// 斜杠命令定义 + 拼音首字母 / 全拼 / 中文过滤
// 不引入第三方拼音库：命令与物种目录自带 pinyin / initials 字段

export const SLASH_COMMANDS = [
  {
    id: 'paragraph',
    title: '正文段落',
    desc: '普通文字段落，支持加粗、斜体、链接',
    keywords: 'zwdl zhengwenduanluo zhengwen duanluo paragraph text 正文 段落',
    initials: 'zwdl',
    pinyin: 'zhengwenduanluo',
    icon: 'paragraph',
    group: 'basic',
  },
  {
    id: 'heading',
    title: '小节标题',
    desc: '二级标题，用于划分考察小节',
    keywords: 'xjbt xiaojiebiaoti biaoti heading title 标题',
    initials: 'xjbt',
    pinyin: 'xiaojiebiaoti',
    icon: 'heading',
    group: 'basic',
  },
  {
    id: 'bulletList',
    title: '无序列表',
    desc: '记录观察要点、装备清单',
    keywords: 'wxll wuxuliebiao liebiao list ul 列表 无序',
    initials: 'wxll',
    pinyin: 'wuxuliebiao',
    icon: 'list',
    group: 'basic',
  },
  {
    id: 'orderedList',
    title: '有序列表',
    desc: '按顺序记录考察流程',
    keywords: 'yxll youxuliebiao liebiao order ol 列表 有序',
    initials: 'yxll',
    pinyin: 'youxuliebiao',
    icon: 'ordered',
    group: 'basic',
  },
  {
    id: 'speciesCard',
    title: '物种卡片',
    desc: '选择物种，自动带学名与数量',
    keywords: 'wzkp wuzhongkapian wuzhong species 物种 卡片 生物',
    initials: 'wzkp',
    pinyin: 'wuzhongkapian',
    icon: 'species',
    group: 'field',
  },
  {
    id: 'coordBlock',
    title: '坐标点位',
    desc: '录入经纬度、海拔，地图缩略标记',
    keywords: 'zbdw zuobiaodianwei zuobiao jingweidu jingdu weidu haiba map gps 坐标 点位 经纬度 海拔 地图',
    initials: 'zbdw',
    pinyin: 'zuobiaodianwei',
    icon: 'coord',
    group: 'field',
  },
  {
    id: 'photoGroup',
    title: '照片组',
    desc: '上传/粘贴照片，自动转本地附件并排序',
    keywords: 'zpzhaopianzu zhaopian tp tupian photo image 照片 图片 相册',
    initials: 'zpz',
    pinyin: 'zhaopianzu',
    icon: 'photo',
    group: 'field',
  },
  {
    id: 'quadratTable',
    title: '样方统计表格',
    desc: '样方调查统计表，自动汇总个体数与盖度',
    keywords: 'yftjbg yangfangtongjibiaoge yangfang tongji biao table quadrat 样方 统计 表格',
    initials: 'yftjb',
    pinyin: 'yangfangtongjibiaoge',
    icon: 'table',
    group: 'field',
  },
  {
    id: 'gridTable',
    title: '通用表格',
    desc: '插入空白表格；粘贴 Word/网页表格会自动还原',
    keywords: 'tybg tongyongbiaoge biaoge table grid 表格',
    initials: 'tybg',
    pinyin: 'tongyongbiaoge',
    icon: 'grid',
    group: 'basic',
  },
]

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s·,，.。、/\\_-]+/g, '')
}

// 匹配：中文包含、拼音首字母（如 wzkp）、全拼子串（如 wuzhong）、关键词
export function commandMatches(cmd, query) {
  const q = normalize(query)
  if (!q) return true
  if (normalize(cmd.title).includes(q)) return true
  if (normalize(cmd.initials).includes(q)) return true
  if (normalize(cmd.pinyin).includes(q)) return true
  const kw = normalize(cmd.keywords)
  if (kw.includes(q)) return true
  // 首字母逐字命中（输入 w z k p 带空格等已被 normalize 去掉空格）
  const initials = normalize(cmd.initials)
  if (initials.startsWith(q) || q.startsWith(initials)) return true
  // 任意关键词的首字母组合
  return false
}

export function filterCommands(query) {
  const list = SLASH_COMMANDS.filter((c) => commandMatches(c, query))
  // 无查询时按定义顺序；有查询时标题/首字母前缀优先
  if (!query || !query.trim()) return list
  const q = normalize(query)
  return list.sort((a, b) => {
    const score = (c) => {
      const t = normalize(c.title)
      const ini = normalize(c.initials)
      if (ini.startsWith(q)) return 0
      if (t.startsWith(q)) return 1
      if (ini.includes(q)) return 2
      if (t.includes(q)) return 3
      return 4
    }
    return score(a) - score(b)
  })
}

// 物种过滤：中文名 / 学名 / 拼音全拼 / 首字母 / 类别
export function speciesMatches(sp, query) {
  const q = normalize(query)
  if (!q) return true
  return (
    normalize(sp.nameCn).includes(q) ||
    normalize(sp.nameLatin).includes(q) ||
    normalize(sp.pinyin).includes(q) ||
    normalize(sp.initials).includes(q) ||
    normalize(sp.category).includes(q) ||
    normalize(sp.family).includes(q)
  )
}

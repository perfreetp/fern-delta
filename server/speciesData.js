// 野外考察常见物种目录（含学名、拼音全拼与首字母，供拼音过滤与物种卡片选择）
// 字段：id, nameCn, nameLatin, pinyin（无声调全拼连写）, initials（首字母）, category, family, unit

export const SPECIES = [
  // —— 鸟类 ——
  { id: 'sp-b01', nameCn: '麻雀', nameLatin: 'Passer montanus', pinyin: 'maque', initials: 'mq', category: '鸟类', family: '雀科', unit: '只' },
  { id: 'sp-b02', nameCn: '白头鹎', nameLatin: 'Pycnonotus sinensis', pinyin: 'baitoubei', initials: 'btb', category: '鸟类', family: '鹎科', unit: '只' },
  { id: 'sp-b03', nameCn: '珠颈斑鸠', nameLatin: 'Spilopelia chinensis', pinyin: 'zhujingbanjiu', initials: 'zjbj', category: '鸟类', family: '鸠鸽科', unit: '只' },
  { id: 'sp-b04', nameCn: '白鹭', nameLatin: 'Egretta garzetta', pinyin: 'bailu', initials: 'bl', category: '鸟类', family: '鹭科', unit: '只' },
  { id: 'sp-b05', nameCn: '夜鹭', nameLatin: 'Nycticorax nycticorax', pinyin: 'yelu', initials: 'yl', category: '鸟类', family: '鹭科', unit: '只' },
  { id: 'sp-b06', nameCn: '黑水鸡', nameLatin: 'Gallinula chloropus', pinyin: 'heishuiji', initials: 'hsj', category: '鸟类', family: '秧鸡科', unit: '只' },
  { id: 'sp-b07', nameCn: '小䴙䴘', nameLatin: 'Tachybaptus ruficollis', pinyin: 'xiaopiti', initials: 'xpt', category: '鸟类', family: '䴙䴘科', unit: '只' },
  { id: 'sp-b08', nameCn: '普通翠鸟', nameLatin: 'Alcedo atthis', pinyin: 'putongcuiniao', initials: 'ptcn', category: '鸟类', family: '翠鸟科', unit: '只' },
  { id: 'sp-b09', nameCn: '棕背伯劳', nameLatin: 'Lanius schach', pinyin: 'zongbeibolao', initials: 'zbbl', category: '鸟类', family: '伯劳科', unit: '只' },
  { id: 'sp-b10', nameCn: '乌鸫', nameLatin: 'Turdus mandarinus', pinyin: 'wudong', initials: 'wd', category: '鸟类', family: '鸫科', unit: '只' },
  { id: 'sp-b11', nameCn: '喜鹊', nameLatin: 'Pica pica', pinyin: 'xique', initials: 'xq', category: '鸟类', family: '鸦科', unit: '只' },
  { id: 'sp-b12', nameCn: '灰喜鹊', nameLatin: 'Cyanopica cyanus', pinyin: 'huixique', initials: 'hxq', category: '鸟类', family: '鸦科', unit: '只' },
  { id: 'sp-b13', nameCn: '家燕', nameLatin: 'Hirundo rustica', pinyin: 'jiayan', initials: 'jy', category: '鸟类', family: '燕科', unit: '只' },
  { id: 'sp-b14', nameCn: '金腰燕', nameLatin: 'Cecropis daurica', pinyin: 'jinyaoyan', initials: 'jyy', category: '鸟类', family: '燕科', unit: '只' },
  { id: 'sp-b15', nameCn: '四声杜鹃', nameLatin: 'Cuculus micropterus', pinyin: 'sishengdujuan', initials: 'ssdj', category: '鸟类', family: '杜鹃科', unit: '只' },
  { id: 'sp-b16', nameCn: '戴胜', nameLatin: 'Upupa epops', pinyin: 'daisheng', initials: 'ds', category: '鸟类', family: '戴胜科', unit: '只' },
  { id: 'sp-b17', nameCn: '红嘴蓝鹊', nameLatin: 'Urocissa erythroryncha', pinyin: 'hongzuilanque', initials: 'hzlq', category: '鸟类', family: '鸦科', unit: '只' },
  { id: 'sp-b18', nameCn: '斑嘴鸭', nameLatin: 'Anas zonorhyncha', pinyin: 'banzuiya', initials: 'bzy', category: '鸟类', family: '鸭科', unit: '只' },
  { id: 'sp-b19', nameCn: '绿头鸭', nameLatin: 'Anas platyrhynchos', pinyin: 'lvtouya', initials: 'lty', category: '鸟类', family: '鸭科', unit: '只' },
  { id: 'sp-b20', nameCn: '池鹭', nameLatin: 'Ardeola bacchus', pinyin: 'chilu', initials: 'cl', category: '鸟类', family: '鹭科', unit: '只' },
  // —— 植物 ——
  { id: 'sp-p01', nameCn: '樟树', nameLatin: 'Cinnamomum camphora', pinyin: 'zhangshu', initials: 'zs', category: '植物', family: '樟科', unit: '株' },
  { id: 'sp-p02', nameCn: '枫香树', nameLatin: 'Liquidambar formosana', pinyin: 'fengxiangshu', initials: 'fxs', category: '植物', family: '蕈树科', unit: '株' },
  { id: 'sp-p03', nameCn: '马尾松', nameLatin: 'Pinus massoniana', pinyin: 'maweisong', initials: 'mws', category: '植物', family: '松科', unit: '株' },
  { id: 'sp-p04', nameCn: '毛竹', nameLatin: 'Phyllostachys edulis', pinyin: 'maozhu', initials: 'mz', category: '植物', family: '禾本科', unit: '株' },
  { id: 'sp-p05', nameCn: '茶树', nameLatin: 'Camellia sinensis', pinyin: 'chashu', initials: 'cs', category: '植物', family: '山茶科', unit: '株' },
  { id: 'sp-p06', nameCn: '构树', nameLatin: 'Broussonetia papyrifera', pinyin: 'goushu', initials: 'gs', category: '植物', family: '桑科', unit: '株' },
  { id: 'sp-p07', nameCn: '芒草', nameLatin: 'Miscanthus sinensis', pinyin: 'mangcao', initials: 'mc', category: '植物', family: '禾本科', unit: '丛' },
  { id: 'sp-p08', nameCn: '狗尾草', nameLatin: 'Setaria viridis', pinyin: 'gouweicao', initials: 'gwc', category: '植物', family: '禾本科', unit: '株' },
  { id: 'sp-p09', nameCn: '蒲公英', nameLatin: 'Taraxacum mongolicum', pinyin: 'pugongying', initials: 'pgy', category: '植物', family: '菊科', unit: '株' },
  { id: 'sp-p10', nameCn: '车前', nameLatin: 'Plantago asiatica', pinyin: 'cheqian', initials: 'cq', category: '植物', family: '车前科', unit: '株' },
  { id: 'sp-p11', nameCn: '野菊花', nameLatin: 'Chrysanthemum indicum', pinyin: 'yejuhua', initials: 'yjh', category: '植物', family: '菊科', unit: '株' },
  { id: 'sp-p12', nameCn: '水杉', nameLatin: 'Metasequoia glyptostroboides', pinyin: 'shuishan', initials: 'ss', category: '植物', family: '柏科', unit: '株' },
  { id: 'sp-p13', nameCn: '银杏', nameLatin: 'Ginkgo biloba', pinyin: 'yinxing', initials: 'yx', category: '植物', family: '银杏科', unit: '株' },
  { id: 'sp-p14', nameCn: '杜鹃', nameLatin: 'Rhododendron simsii', pinyin: 'dujuan', initials: 'dj', category: '植物', family: '杜鹃花科', unit: '丛' },
  { id: 'sp-p15', nameCn: '蕨', nameLatin: 'Pteridium aquilinum var. latiusculum', pinyin: 'jue', initials: 'j', category: '植物', family: '蕨科', unit: '株' },
  // —— 昆虫 ——
  { id: 'sp-i01', nameCn: '菜粉蝶', nameLatin: 'Pieris rapae', pinyin: 'caifendie', initials: 'cfd', category: '昆虫', family: '粉蝶科', unit: '只' },
  { id: 'sp-i02', nameCn: '中华蜜蜂', nameLatin: 'Apis cerana', pinyin: 'zhonghuamifeng', initials: 'zhmf', category: '昆虫', family: '蜜蜂科', unit: '只' },
  { id: 'sp-i03', nameCn: '七星瓢虫', nameLatin: 'Coccinella septempunctata', pinyin: 'qixingpiaochong', initials: 'qxpc', category: '昆虫', family: '瓢虫科', unit: '只' },
  { id: 'sp-i04', nameCn: '黄蜻蜓', nameLatin: 'Pantala flavescens', pinyin: 'huangqingting', initials: 'hqt', category: '昆虫', family: '蜻科', unit: '只' },
  // —— 两栖爬行 ——
  { id: 'sp-a01', nameCn: '中华大蟾蜍', nameLatin: 'Bufo gargarizans', pinyin: 'zhonghuadachanchu', initials: 'zhdcc', category: '两栖爬行', family: '蟾蜍科', unit: '只' },
  { id: 'sp-a02', nameCn: '黑斑蛙', nameLatin: 'Pelophylax nigromaculatus', pinyin: 'heibanwa', initials: 'hbw', category: '两栖爬行', family: '蛙科', unit: '只' },
  { id: 'sp-a03', nameCn: '铜蜓蜥', nameLatin: 'Sphenomorphus indicus', pinyin: 'tongtingxi', initials: 'ttx', category: '两栖爬行', family: '石龙子科', unit: '只' },
  // —— 兽类 ——
  { id: 'sp-m01', nameCn: '华南兔', nameLatin: 'Lepus sinensis', pinyin: 'huanantu', initials: 'hnt', category: '兽类', family: '兔科', unit: '只' },
  { id: 'sp-m02', nameCn: '赤腹松鼠', nameLatin: 'Callosciurus erythraeus', pinyin: 'chifusongshu', initials: 'cfss', category: '兽类', family: '松鼠科', unit: '只' },
  { id: 'sp-m03', nameCn: '黑线姬鼠', nameLatin: 'Apodemus agrarius', pinyin: 'heixianjishu', initials: 'hxjs', category: '兽类', family: '鼠科', unit: '只' },
]

export const USERS = [
  {
    id: 'u_member',
    name: '林野',
    role: 'member',
    title: '考察队员 · 生命科学学院 2023 级',
    color: '#2f9e6e',
  },
  {
    id: 'u_teacher',
    name: '陈砚',
    role: 'teacher',
    title: '带队老师 · 生态学系',
    color: '#3b6fd4',
  },
]

/**
 * 确定性种子数据生成器：10 万行切片台账。
 * 使用固定种子的 mulberry32，保证每次重置/导入演示数据一致，
 * 也让公式与筛选结果可预测。生成过程分块 yield，避免阻塞首屏。
 */
import { toISODate } from './format.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SURNAMES = ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林', '何', '郭', '马', '罗'];
const GIVEN = ['伟', '芳', '娜', '敏', '静', '磊', '军', '洋', '勇', '艳', '杰', '娟', '涛', '明', '超', '秀英', '霞', '平', '刚', '桂英', '志强', '雅婷', '建国', '晓东', '丽华'];
const DEPTS = ['普外科', '胸外科', '消化内科', '呼吸与危重症科', '妇科', '泌尿外科', '骨科', '甲状腺乳腺外科', '神经内科', '皮肤科', '耳鼻喉科', '肿瘤科', '心血管内科', '肾内科', '血液科'];
const SPECIMENS = ['手术切除标本', '穿刺活检标本', '内镜活检标本', '冰冻切片', '细胞学涂片', '术中冰冻', '咬检组织', '切除息肉', '淋巴结清扫标本'];
const DIAGNOSES = [
  '（胃）中分化腺癌，浸润至浆膜层',
  '（结肠）绒毛状管状腺瘤伴高级别上皮内瘤变',
  '（甲状腺）乳头状癌，经典型',
  '（乳腺）浸润性导管癌，Ⅱ级',
  '（肺）鳞状细胞癌，中分化',
  '（宫颈）高级别鳞状上皮内病变（CIN Ⅲ）',
  '（肝）肝细胞癌，粗梁型',
  '（前列腺）腺癌，Gleason 3+4',
  '（食管）鳞状细胞癌，低分化',
  '（直肠）溃疡型中分化腺癌',
  '（淋巴结）转移性低分化癌',
  '（皮肤）基底细胞癌',
  '（卵巢）浆液性囊腺癌',
  '（子宫内膜）内膜样腺癌',
  '（肾）透明细胞癌，Ⅱ级',
  '（膀胱）尿路上皮癌，高级别',
  '慢性炎症伴肉芽组织形成',
  '（阑尾）急性蜂窝织炎性阑尾炎',
  '（胆囊）慢性胆囊炎伴胆固醇沉积',
  '（扁桃体）慢性扁桃体炎',
  '（乳腺）纤维腺瘤',
  '（甲状腺）结节性甲状腺肿',
  '（胃）慢性萎缩性胃炎伴肠化',
  '（结肠）增生性息肉',
  '（鼻息肉）炎性息肉'
];
const REMARKS = ['', '', '', '会诊已借阅', '需复阅免疫组化', '外院会诊带回', '切片完整', '蜡块已归档', '加急处理', '患者要求复印报告', ''];
const EXPERT_NAMES = ['周明远（会诊专家）', '林慧如（会诊专家）', '陈守仁（会诊专家）', '赵岚（会诊专家）'];
const COMMENT_TEXTS = [
  '切片染色质量良好，HE 结构清晰，建议补充免疫组化 CK7/TTF-1 进一步鉴别。',
  '本例形态学符合典型表现，诊断无异议；注意与反应性增生鉴别。',
  '建议加做 Ki-67 评估增殖活性，并核对原始蜡块编号。',
  '部分区域切片偏厚，建议重新切片后复阅。',
  '会诊意见：恶性证据充分，可按现有诊断出具报告。',
  '细胞核异型性明显，建议多学科会诊（MDT）讨论治疗方案。',
  '切片中可见可疑脉管侵犯，建议深切确认。',
  '标本固定尚可，个别区域自溶，不影响主要诊断。',
  '建议结合临床影像与肿瘤标志物综合判断。',
  '批注：借阅登记信息与蜡块标签一致，已核对。'
];
const HISTORY_ACTIONS = ['借出', '归还', '续借', '调阅'];
const OPERATORS = ['资料室-小周', '资料室-小吴', '资料室-郑老师', '资料室-冯姐'];

function pad(n, w) {
  return String(n).padStart(w, '0');
}

function dateAt(rng, base, spreadDays) {
  const d = new Date(base.getTime() + Math.floor(rng() * spreadDays) * 86400000);
  return toISODate(d);
}

/**
 * 生成 count 行。onProgress(done, total) 每块回调；返回行数组。
 */
export async function generateRows(count = 100000, onProgress) {
  const rng = mulberry32(20261203);
  const rows = new Array(count);
  const base = new Date(2023, 0, 1);
  const now = new Date(2026, 11, 3); // 与演示日期基准一致
  const CHUNK = 4000;

  for (let start = 0; start < count; start += CHUNK) {
    const end = Math.min(count, start + CHUNK);
    for (let i = start; i < end; i++) {
      const idx = i + 1;
      const year = 2023 + Math.floor(rng() * 4); // 2023..2026
      const seqInYear = pad(1 + Math.floor(rng() * 99999), 5);
      const slideNo = `QP${year}-${pad(idx, 6)}`; // 唯一切片号（按全局序号）
      const pathologyNo = `BL${year}-${seqInYear}`;
      const name = SURNAMES[Math.floor(rng() * SURNAMES.length)] + GIVEN[Math.floor(rng() * GIVEN.length)];
      const sex = rng() < 0.52 ? '女' : '男';
      const age = 2 + Math.floor(rng() * 88);
      const department = DEPTS[Math.floor(rng() * DEPTS.length)];
      const specimenType = SPECIMENS[Math.floor(rng() * SPECIMENS.length)];
      const diagnosis = DIAGNOSES[Math.floor(rng() * DIAGNOSES.length)];
      const stainCount = 1 + Math.floor(rng() * 12); // 染色片数 1..12
      const unitPrice = [12, 15, 18, 20, 25, 30, 35, 40, 50][Math.floor(rng() * 9)];

      // 借出日期分布在 2023-01 ~ 2026-11
      const borrowDate = dateAt(rng, base, Math.floor((now - base) / 86400000) - 20);
      const borrowDt = new Date(borrowDate + 'T00:00:00');
      const loanSpan = 3 + Math.floor(rng() * 120); // 单次借阅 3..122 天
      const dueDt = new Date(borrowDt.getTime() + loanSpan * 86400000);
      const dueDate = toISODate(dueDt);

      const returned = rng() < 0.78;
      let returnDate = null;
      if (returned) {
        // 归还通常在借期内或略超
        const retSpan = Math.max(1, loanSpan + Math.floor(rng() * 30) - 10);
        const retDt = new Date(borrowDt.getTime() + retSpan * 86400000);
        if (retDt <= now) returnDate = toISODate(retDt);
      }

      // 借阅历史：0..3 条，含本次
      const history = [];
      const histCount = 1 + Math.floor(rng() * 3);
      let cursor = new Date(borrowDt.getTime() - Math.floor(rng() * 400) * 86400000);
      for (let h = 0; h < histCount; h++) {
        const hStart = new Date(cursor.getTime() + (h === 0 ? 0 : Math.floor(rng() * 120) * 86400000));
        const hDays = 2 + Math.floor(rng() * 60);
        const hEnd = new Date(hStart.getTime() + hDays * 86400000);
        const isLast = h === histCount - 1;
        const action = isLast ? '借出' : HISTORY_ACTIONS[Math.floor(rng() * HISTORY_ACTIONS.length)];
        const rec = {
          id: `H${idx}-${h + 1}`,
          action,
          borrowDate: toISODate(hStart),
          returnDate: isLast && returnDate ? returnDate : (hEnd <= now ? toISODate(hEnd) : null),
          operator: OPERATORS[Math.floor(rng() * OPERATORS.length)],
          note: action === '续借' ? '会诊需要，办理续借' : action === '调阅' ? '专家调阅复阅' : ''
        };
        history.push(rec);
        cursor = hEnd;
      }
      // 保证最后一条历史与当前借出信息一致
      const lastH = history[history.length - 1];
      lastH.borrowDate = borrowDate;
      lastH.returnDate = returnDate;
      lastH.action = returnDate ? '借出' : '借出';

      // 专家批注：约 12% 的行有 1..2 条
      const comments = [];
      if (rng() < 0.12) {
        const cCount = 1 + Math.floor(rng() * 2);
        for (let c = 0; c < cCount; c++) {
          const daysAgo = Math.floor(rng() * 500);
          const at = new Date(now.getTime() - daysAgo * 86400000 - Math.floor(rng() * 8 * 3600000));
          comments.push({
            id: `C${idx}-${c + 1}`,
            author: EXPERT_NAMES[Math.floor(rng() * EXPERT_NAMES.length)],
            text: COMMENT_TEXTS[Math.floor(rng() * COMMENT_TEXTS.length)],
            at: at.toISOString()
          });
        }
      }

      // 少量行标记为“归档锁定”（只读行示例，粘贴时跳过）
      const locked = rng() < 0.004;

      rows[i] = {
        id: `R${pad(idx, 7)}`,
        slideNo,
        pathologyNo,
        patientName: name,
        sex,
        age,
        department,
        specimenType,
        diagnosis,
        stainCount,
        unitPrice,
        borrowDate,
        dueDate,
        returnDate,
        remark: REMARKS[Math.floor(rng() * REMARKS.length)],
        locked,
        history,
        comments
      };
    }
    if (onProgress) onProgress(end, count);
    // 让出主线程，保持加载动画可响应
    await new Promise((r) => setTimeout(r, 0));
  }
  return rows;
}

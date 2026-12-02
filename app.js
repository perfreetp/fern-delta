'use strict';
/*
 * 社区接种点分布模拟器
 * - Two.js 渲染:区块 / 商业办公区 / 步行覆盖圈 / 接种点
 * - 每个区块细分为等面积采样格:覆盖人数 = 格内人口 × 距离衰减权重
 * - 采样格只归属最近接种点(Voronoi),天然避免重复累计
 * - 接种点用人口加权 Lloyd(k-means)重排布
 * - 时间轴模拟住宅→商业办公区通勤,人群移动后重算覆盖
 */
(function () {
  if (typeof Two === 'undefined') {
    document.getElementById('canvas-wrap').innerHTML =
      '<div style="padding:40px;text-align:center;color:#b00">Two.js 库加载失败,请检查网络后刷新。</div>';
    return;
  }

  /* ---------------- 常量与状态 ---------------- */
  const W = 1120, H = 700;                 // 固定场景坐标
  const PX_PER_M = 1 / 6;                  // 1px = 6m
  const R_PX = 115;                        // 覆盖圈半径(px)
  const R_M = Math.round(R_PX / PX_PER_M); // 覆盖半径(米)
  const SAMPLE_STEP = 11, SAMPLE_INSET = 6;
  const LLOYD_ITERS = 26;

  const OLD = { x: 24, y: 96, w: 540, h: 560, key: 'old', name: '老城区', baseD: 0.012 };
  const NEW = { x: 560, y: 96, w: 536, h: 560, key: 'new', name: '新区', baseD: 0.0042 };

  // 固定种子随机:保证每次打开布局一致(拖动滑块时对比才稳定)
  let seed = 20261203;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const fmt = n => Math.round(n).toLocaleString('zh-CN');
  const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const decay = d => clamp01(1 - d / R_PX);          // 步行距离线性衰减

  const state = {
    density: 1.0, nPoints: 10, time: 9.0, playing: false,
    blocks: [], samples: [], points: [], selectedId: null,
    prevK: { old: 0, new: 0 },
  };

  /* ---------------- Two.js 场景 ---------------- */
  const wrap = document.getElementById('canvas-wrap');
  const two = new Two({ width: W, height: H, type: Two.Types.svg }).appendTo(wrap);
  const G = {
    base: two.makeGroup(),      // 城区底图与路网
    block: two.makeGroup(),     // 区块
    label: two.makeGroup(),     // 区块文字
    cover: two.makeGroup(),     // 覆盖圈
    link: two.makeGroup(),      // 选中点的抢人连线
    point: two.makeGroup(),     // 接种点
  };
  two.update();

  /* ---------------- 区块生成(固定人数) ---------------- */
  function buildBlocks() {
    const blocks = [];
    let id = 0;
    const make = (region, cols, rows, gap, popRange, isNew) => {
      const bw = (region.w - gap * (cols + 1)) / cols;
      const bh = (region.h - gap * (rows + 1)) / rows;
      const list = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = region.x + gap + c * (bw + gap);
          const y = region.y + gap + r * (bh + gap);
          const base = Math.round(popRange[0] + rand() * (popRange[1] - popRange[0]));
          const b = {
            id: id++, region: region.key, x, y, w: bw, h: bh,
            basePop: base, pop: base, commercial: false, jobs: 0,
          };
          blocks.push(b); list.push(b);
        }
      }
      // 每个城区指定固定数量的商业办公区(通勤目的地)
      const nCom = isNew ? 1 : 2;
      const idx = isNew ? [2] : [4, 11];
      idx.forEach((k, i) => {
        const b = list[k];
        b.commercial = true;
        b.jobs = isNew ? 18500 : 3500;   // 岗位集中在新区 CBD,老城区居民跨区通勤
      });
      return list;
    };
    make(OLD, 5, 6, 12, [580, 850], false);    // 30 个小街区,高密度、人口总量大
    make(NEW, 2, 3, 22, [2400, 3300], true);   // 6 个大街区,低密度
    state.blocks = blocks;
  }

  function applyDensity() {
    state.blocks.forEach(b => { b.pop = Math.round(b.basePop * state.density); });
  }
  function blockHome(b) { return b.commercial ? 0 : b.pop; }

  /* ---------------- 采样格(等面积;每格记录所在区块与人口份额) ---------------- */
  function buildSamples() {
    const samples = [];
    state.blocks.forEach(b => {
      const x0 = b.x + SAMPLE_INSET, x1 = b.x + b.w - SAMPLE_INSET;
      const y0 = b.y + SAMPLE_INSET, y1 = b.y + b.h - SAMPLE_INSET;
      const grid = [];
      for (let y = y0; y <= y1; y += SAMPLE_STEP) {
        for (let x = x0; x <= x1; x += SAMPLE_STEP) {
          grid.push({ x, y });
        }
      }
      b.nSamples = grid.length;
      grid.forEach(g => {
        samples.push({
          x: g.x, y: g.y, block: b, region: b.region, commercial: b.commercial,
          share: 1 / grid.length,        // 等面积格 → 均分区块人口,密度变化自动跟随
          wp: 0,                         // 当前时刻权重人口
          idx: -1, w: 0,                 // 归属点与衰减权重
        });
      });
    });
    state.samples = samples;
  }

  // 某采样格对应的居住人口(随密度滑块实时变化)
  const sampleHome = s => blockHome(s.block) * s.share;
  const residentialSamples = () => state.samples.filter(s => !s.commercial);
  const totalHome = () => residentialSamples().reduce((s, x) => s + sampleHome(x), 0);
  const totalJobs = () => state.blocks.filter(b => b.commercial).reduce((s, b) => s + b.jobs, 0);

  /* ---------------- 时间轴:人群在住宅与商业区间流动 ---------------- */
  function commuteFraction(t) {
    const smooth = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
    if (t <= 7 || t >= 19.5) return 0;
    if (t < 9) return smooth(7, 9, t);              // 早高峰出门
    if (t < 11.5) return 0.75;
    if (t < 13.5) return 0.45 + 0.2 * Math.cos(((t - 13.5) / 2) * Math.PI); // 午餐回流
    if (t < 17) return 0.6;
    if (t < 19.5) return 0.6 * (1 - smooth(17, 19.5, t)); // 傍晚回家
    return 0;
  }

  function recomputeWeights() {
    const f = commuteFraction(state.time);
    const jobs = totalJobs();
    const home = totalHome();
    state.samples.forEach(s => {
      let wp = 0;
      if (!s.commercial) wp = sampleHome(s) * (1 - f);
      else if (jobs > 0) wp = home * f * (s.block.jobs / jobs) * s.share;
      s.wp = wp;
    });
  }

  /* ---------------- 加权 Lloyd 松弛:按人口重新排布接种点 ---------------- */
  function homeWeight(s) {
    // 轻度纳入就业地,使点也兼顾白天人流;主体仍是居住人口
    return sampleHome(s) + (s.commercial ? s.block.jobs * 0.15 * s.share : 0);
  }
  function weightedPick(list) {
    let total = 0;
    list.forEach(s => { total += homeWeight(s); });
    let r = rand() * total;
    for (const s of list) { r -= homeWeight(s); if (r <= 0) return s; }
    return list[list.length - 1];
  }
  function kmeansPlus(list, k, centers) {
    const first = weightedPick(list);
    centers.push({ x: first.x, y: first.y });
    while (centers.length < k) {
      let total = 0;
      const d2 = list.map(s => {
        let m = Infinity;
        centers.forEach(c => { const d = dist(s, c); if (d < m) m = d; });
        const w = m * m * (homeWeight(s) + 1e-6);
        total += w; return w;
      });
      let r = rand() * total;
      for (let i = 0; i < list.length; i++) { r -= d2[i]; if (r <= 0) { centers.push({ x: list[i].x, y: list[i].y }); break; } }
    }
  }
  function lloyd(regionKey, k) {
    const list = state.samples.filter(s => s.region === regionKey && homeWeight(s) > 0);
    let centers = [];
    if (state.prevK[regionKey] === k) {
      // 数量不变:热启动,只随密度微调,避免点跳动
      centers = state.points.filter(p => p.region === regionKey).map(p => ({ x: p.x, y: p.y }));
    } else {
      kmeansPlus(list, k, centers);
      state.prevK[regionKey] = k;
    }
    for (let it = 0; it < LLOYD_ITERS; it++) {
      const acc = centers.map(() => ({ x: 0, y: 0, w: 0 }));
      list.forEach(s => {
        let best = 0, bd = Infinity;
        centers.forEach((c, i) => { const d = dist(s, c); if (d < bd) { bd = d; best = i; } });
        const w = homeWeight(s);
        acc[best].x += s.x * w; acc[best].y += s.y * w; acc[best].w += w;
      });
      acc.forEach((a, i) => {
        if (a.w > 0) { centers[i].x = a.x / a.w; centers[i].y = a.y / a.w; }
        else { const p = weightedPick(list); centers[i].x = p.x; centers[i].y = p.y; } // 空簇重播种
      });
    }
    return centers;
  }

  function placePoints() {
    const regs = [
      { key: 'old', meta: OLD }, { key: 'new', meta: NEW },
    ];
    const homeBy = {};
    regs.forEach(r => {
      homeBy[r.key] = state.samples.filter(s => s.region === r.key && !s.commercial)
        .reduce((a, s) => a + sampleHome(s), 0);
    });
    const grand = homeBy.old + homeBy.new;
    let kOld = Math.max(1, Math.round(state.nPoints * homeBy.old / grand));
    let kNew = state.nPoints - kOld;
    if (kNew < 1) { kNew = 1; kOld = state.nPoints - 1; }
    const centersOld = lloyd('old', kOld);
    const centersNew = lloyd('new', kNew);
    // 老城区编号在前,点号稳定易读
    state.points = [...centersOld, ...centersNew].map((c, i) => ({
      id: i, region: i < kOld ? 'old' : 'new', x: c.x, y: c.y,
      actual: 0, solo: 0, stolen: 0, stealBy: [], far: 0,
    }));
    if (state.selectedId !== null && state.selectedId >= state.points.length) state.selectedId = null;
  }

  /* ---------------- 覆盖计算:最近点归属 + 距离衰减,绝不重复 ---------------- */
  function aggregate() {
    recomputeWeights();
    const pts = state.points;
    pts.forEach(p => { p.actual = 0; p.solo = 0; p.stolen = 0; p.stealBy = []; p.far = 0; });
    const stealMap = pts.map(() => ({}));
    let hereTotal = 0;

    state.samples.forEach(s => {
      const wp = s.wp;
      if (wp <= 0) { s.idx = -1; s.w = 0; return; }
      hereTotal += wp;
      let best = -1, bd = Infinity;
      pts.forEach((p, i) => { const d = dist(s, p); if (d < bd) { bd = d; best = i; } });
      if (bd >= R_PX) { s.idx = -1; s.w = 0; return; }     // 超出步行距离,不覆盖
      const w = decay(bd);
      s.idx = best; s.w = w;
      pts[best].actual += wp * w;
      if (bd > pts[best].far) pts[best].far = bd;
      // 理论上每个点单独存在时都能覆盖此格 → 重复覆盖部分即被相邻点"抢走"
      pts.forEach((p, i) => {
        const d = dist(s, p);
        if (d < R_PX) {
          const share = wp * decay(d);
          p.solo += share;
          if (i !== best) stealMap[i][best] = (stealMap[i][best] || 0) + share;
        }
      });
    });

    pts.forEach((p, i) => {
      p.stolen = Math.max(0, p.solo - p.actual);
      p.stealBy = Object.entries(stealMap[i])
        .map(([k, v]) => ({ id: +k, n: v }))
        .sort((a, b) => b.n - a.n).slice(0, 3);
      p.far = Math.round(p.far / PX_PER_M);
      p.actual = Math.round(p.actual);
      p.solo = Math.round(p.solo);
      p.stolen = Math.round(p.stolen);
    });
    state.hereTotal = Math.round(hereTotal);
  }

  /* ---------------- 渲染 ---------------- */
  function clearGroup(grp) { while (grp.children.length) grp.remove(grp.children[0]); }

  function drawBase() {
    clearGroup(G.base); clearGroup(G.block); clearGroup(G.label);
    // 城区底色
    [OLD, NEW].forEach((m, i) => {
      const fill = i === 0 ? '#f3ead9' : '#e7f0f6';
      const rect = new Two.RoundedRectangle(m.x + m.w / 2, m.y + m.h / 2, m.w, m.h, 14);
      rect.fill = fill; rect.stroke = i === 0 ? '#d8c39e' : '#a9c6d8'; rect.linewidth = 2;
      G.base.add(rect);
      const t = new Two.Text(m.name, m.x + m.w / 2, m.y + 20, {
        size: 17, weight: 800, fill: i === 0 ? '#7a4e22' : '#2a5d7c', alignment: 'center',
      });
      G.label.add(t);
      const t2 = new Two.Text(
        i === 0 ? '高密度 · 小街区密路网 · 点密集、重叠多' : '低密度 · 大街区疏路网 · 点稀疏、单点覆盖大',
        m.x + m.w / 2, m.y + 40, { size: 11.5, fill: '#8a99a5', alignment: 'center' });
      G.label.add(t2);
    });
    // 中间分界(河流/快速路)
    const line = new Two.Line(552, 86, 552, 668);
    line.stroke = '#9fb4c2'; line.linewidth = 3; line.dashes = [8, 7];
    G.base.add(line);
  }

  function drawBlocks() {
    state.blocks.forEach(b => {
      const fill = b.commercial ? '#c7b6e0' : (b.region === 'old' ? '#e8c9a0' : '#b9d4e6');
      const rect = new Two.RoundedRectangle(b.x + b.w / 2, b.y + b.h / 2, b.w, b.h, 6);
      rect.fill = fill; rect.stroke = 'rgba(90,70,50,.35)'; rect.linewidth = 1.2;
      rect.opacity = b.commercial ? 0.92 : 0.85;
      G.block.add(rect);
      const label = b.commercial
        ? `商务区\n${fmt(b.jobs)}岗位`
        : `${fmt(b.pop)}人`;
      const t = new Two.Text(label, b.x + b.w / 2, b.y + b.h / 2, {
        size: b.region === 'old' ? 10 : 12, weight: 700,
        fill: b.commercial ? '#4c3a72' : '#4a3b28', alignment: 'center',
      });
      G.label.add(t);
    });
  }

  function drawCoverage() {
    clearGroup(G.cover);
    state.points.forEach(p => {
      // 三层同心半透明圈:中心最深,模拟距离衰减;重叠处叠加加深
      const layers = [
        { r: R_PX * 0.33, o: 0.30 },
        { r: R_PX * 0.66, o: 0.20 },
        { r: R_PX, o: 0.12 },
      ];
      layers.forEach(L => {
        const c = two.makeCircle(p.x, p.y, L.r);
        c.fill = 'rgba(47,143,232,' + L.o + ')';
        c.noStroke();
        G.cover.add(c);
      });
      const ring = two.makeCircle(p.x, p.y, R_PX);
      ring.noFill(); ring.stroke = 'rgba(29,95,184,.55)'; ring.linewidth = 1.3;
      G.cover.add(ring);
    });
  }

  function drawPoints() {
    clearGroup(G.point);
    state.points.forEach(p => {
      const sel = p.id === state.selectedId;
      const c = two.makeCircle(p.x, p.y, sel ? 11 : 9);
      c.fill = sel ? '#f59e0b' : '#1d5fb8';
      c.stroke = '#ffffff'; c.linewidth = 2;
      G.point.add(c);
      const t = new Two.Text(String(p.id + 1), p.x, p.y + 0.5, {
        size: 11, weight: 800, fill: '#ffffff', alignment: 'center',
      });
      G.point.add(t);
    });
  }

  function drawLinks() {
    clearGroup(G.link);
    const p = state.points[state.selectedId];
    if (!p) return;
    // 选中点高亮环
    const halo = two.makeCircle(p.x, p.y, 16);
    halo.noFill(); halo.stroke = '#f59e0b'; halo.linewidth = 2.5;
    G.link.add(halo);
    p.stealBy.forEach(s => {
      const q = state.points[s.id];
      if (!q) return;
      const ln = new Two.Line(p.x, p.y, q.x, q.y);
      ln.stroke = 'rgba(217,119,6,.75)'; ln.linewidth = 1.6; ln.dashes = [5, 4];
      G.link.add(ln);
      const t = new Two.Text('被' + (s.id + 1) + '抢走 ' + fmt(s.n), (p.x + q.x) / 2, (p.y + q.y) / 2 - 6, {
        size: 11, weight: 700, fill: '#b45309', alignment: 'center',
      });
      G.link.add(t);
    });
    two.update();
  }

  /* ---------------- 文本面板 ---------------- */
  const $ = id => document.getElementById(id);
  function districtStats(key) {
    const pts = state.points.filter(p => p.region === key);
    const cov = pts.reduce((a, p) => a + p.actual, 0);
    const solo = pts.reduce((a, p) => a + p.solo, 0);
    const here = state.samples.filter(s => s.region === key).reduce((a, s) => a + s.wp, 0);
    return {
      k: pts.length, here: Math.round(here), cov,
      rate: here > 0 ? cov / here : 0,
      per: pts.length ? cov / pts.length : 0,
      overlap: Math.max(0, Math.round(solo - cov)),
    };
  }
  function updateStats() {
    const o = districtStats('old'), n = districtStats('new');
    $('oldPts').textContent = o.k; $('oldPop').textContent = fmt(o.here);
    $('oldCov').textContent = fmt(o.cov); $('oldRate').textContent = (o.rate * 100).toFixed(1) + '%';
    $('oldPer').textContent = fmt(o.per); $('oldOver').textContent = fmt(o.overlap);
    $('newPts').textContent = n.k; $('newPop').textContent = fmt(n.here);
    $('newCov').textContent = fmt(n.cov); $('newRate').textContent = (n.rate * 100).toFixed(1) + '%';
    $('newPer').textContent = fmt(n.per); $('newOver').textContent = fmt(n.overlap);

    const gCov = state.points.reduce((a, p) => a + p.actual, 0);
    $('gPop').textContent = fmt(totalHome()) + ' 人';
    $('gHere').textContent = fmt(state.hereTotal) + ' 人';
    $('gCov').textContent = fmt(gCov) + ' 人';
    $('gRate').textContent = (state.hereTotal > 0 ? (gCov / state.hereTotal * 100).toFixed(1) : '0.0') + '%';
    $('gRadius').textContent = R_M + ' m';

    updateSelectedCard();
  }
  function updateSelectedCard() {
    const box = $('selCard');
    const p = state.points[state.selectedId];
    if (!p) {
      box.innerHTML = '<div class="empty">点击地图上的接种点(蓝点),查看它的覆盖人数、最远覆盖距离和被相邻点抢走的人数。</div>';
      return;
    }
    const reg = p.region === 'old' ? '<span class="tag tag-old">老城</span>' : '<span class="tag tag-new">新区</span>';
    let stealHtml;
    if (p.stealBy.length === 0 || p.stolen < 1) {
      stealHtml = '<div class="row"><span>被相邻点抢走</span><b>0 人(无相邻覆盖)</b></div>';
    } else {
      stealHtml = '<div class="row"><span>被相邻点抢走(合计)</span><b class="stolen">' + fmt(p.stolen) + ' 人</b></div>' +
        p.stealBy.map(s => '<div class="row"><span class="muted">└ 被点 ' + (s.id + 1) + ' 抢走</span><b class="stolen">' + fmt(s.n) + ' 人</b></div>').join('');
    }
    box.innerHTML =
      '<div class="row"><span>接种点 #' + (p.id + 1) + ' ' + reg + '</span><b>坐标 ' + Math.round(p.x) + ',' + Math.round(p.y) + '</b></div>' +
      '<div class="row"><span>实际覆盖人数(不重复)</span><b class="big">' + fmt(p.actual) + ' 人</b></div>' +
      '<div class="row"><span>最远覆盖距离</span><b>' + p.far + ' m / ' + R_M + ' m</b></div>' +
      stealHtml +
      '<div class="foot">理论独立覆盖 ' + fmt(p.solo) + ' 人 − 实际 ' + fmt(p.actual) + ' 人 = 被抢 ' + fmt(p.stolen) + ' 人。</div>';
  }

  /* ---------------- 刷新流程 ---------------- */
  function fullRebuild(redrawBlocks) {
    if (redrawBlocks) { applyDensity(); drawBlocks(); }
    placePoints();
    aggregate();
    drawCoverage(); drawPoints(); drawLinks(); updateStats();
    two.update();
  }
  function timeOnlyRefresh() {
    aggregate();                 // 点不动,只随人群移动重算
    drawCoverage(); drawPoints(); drawLinks(); updateStats();
    two.update();
  }

  /* ---------------- 交互 ---------------- */
  function svgPoint(ev) {
    const svg = wrap.querySelector('svg');
    const rect = svg.getBoundingClientRect();
    return {
      x: (ev.clientX - rect.left) * W / rect.width,
      y: (ev.clientY - rect.top) * H / rect.height,
    };
  }
  wrap.addEventListener('click', ev => {
    if (ev.target.closest('.card') || ev.target.closest('#controls')) return;
    const m = svgPoint(ev);
    let hit = null, bd = 16;
    state.points.forEach(p => { const d = dist(m, p); if (d < bd) { bd = d; hit = p; } });
    state.selectedId = hit ? hit.id : null;
    drawPoints(); drawLinks(); updateSelectedCard();
  });
  wrap.addEventListener('mousemove', ev => {
    const m = svgPoint(ev);
    const over = state.points.some(p => dist(m, p) < 16);
    wrap.style.cursor = over ? 'pointer' : 'default';
  });

  $('slDensity').addEventListener('input', e => {
    state.density = parseFloat(e.target.value);
    $('vDensity').textContent = state.density.toFixed(2) + '×';
    fullRebuild(true);
  });
  $('slPoints').addEventListener('input', e => {
    state.nPoints = parseInt(e.target.value, 10);
    $('vPoints').textContent = state.nPoints + ' 个';
    fullRebuild(false);
  });

  function periodLabel(t) {
    const h = Math.floor(t), mm = Math.round((t - h) * 60);
    const hh = String(h).padStart(2, '0'), mmm = String(mm).padStart(2, '0');
    const ap = t < 12 ? '上午' : (t < 13 ? '中午' : (t < 18 ? '下午' : '傍晚'));
    return hh + ':' + mmm + ' ' + ap;
  }
  $('slTime').addEventListener('input', e => {
    state.time = parseFloat(e.target.value);
    $('vTime').textContent = periodLabel(state.time);
    timeOnlyRefresh();
  });

  let timer = null;
  $('btnPlay').addEventListener('click', () => {
    state.playing = !state.playing;
    $('btnPlay').textContent = state.playing ? '⏸ 暂停' : '▶ 播放';
    if (state.playing) {
      timer = setInterval(() => {
        let t = state.time + 0.25;
        if (t > 20) t = 6;
        state.time = t;
        $('slTime').value = t;
        $('vTime').textContent = periodLabel(t);
        timeOnlyRefresh();
      }, 350);
    } else {
      clearInterval(timer);
    }
  });

  /* ---------------- 启动 ---------------- */
  buildBlocks();
  buildSamples();
  drawBase();
  drawBlocks();
  fullRebuild(false);
})();

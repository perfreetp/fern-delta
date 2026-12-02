/*
 * AVUI — DOM/HUD controller for the binding model.
 * Pure DOM; receives a per-frame `frame` state from AVScene and pushes
 * user actions back through the callbacks passed to AVUI.create().
 */
(function (global) {
  'use strict';
  const AVModel = global.AVModel;

  function el(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function create(opts) {
    opts = opts || {};
    const $ = (id) => document.getElementById(id);

    const cardsRoot = $('ep-cards');
    const labelsRoot = $('ep-labels');
    const forceLabel = $('force-label');
    const flNum = $('fl-num');
    const flBar = $('fl-bar');
    const flEp = $('fl-ep');
    const flDot = $('fl-dot');
    const flArea = $('fl-area');
    const flShape = $('fl-shape');
    const selCard = $('sel-card');
    const selBody = $('sel-body');
    const toastEl = $('toast');
    const liftInput = $('lift');
    const liftState = $('lift-state');

    const cardRefs = {};
    const chipRefs = {};
    let toastTimer = null;
    let lastTextUpdate = 0;
    let latestFrame = null;

    /* ---------- build epitope cards + 3D chips ---------- */
    AVModel.EPITOPES.forEach((def) => {
      const card = el('div', 'ep-card');
      card.style.setProperty('--ep-color', def.color);
      card.dataset.ep = def.id;

      const head = el('div', 'ep-card-head');
      const dot = el('span', 'ep-dot');
      const titleWrap = el('div');
      titleWrap.appendChild(el('div', 'ep-name', def.name));
      titleWrap.appendChild(el('div', 'ep-tag', def.tag));
      const badge = el('span', 'ep-mut-badge', '');
      badge.hidden = true;
      head.append(dot, titleWrap, badge);

      const live = el('div', 'ep-live');
      const num = el('div', 'ep-live-num', '<span class="lv">0.0</span><small>结合力</small>');
      const best = el('div', 'ep-best', '最佳 <b class="bst">—</b>');
      live.append(num, best);

      const bar = el('div', 'ep-bar');
      const barFill = el('i');
      bar.appendChild(barFill);

      const foot = el('div', 'ep-card-foot');
      const mutLabel = el('span', 'ep-mut-label', '原始构型');
      const btnMut = el('button', 'btn btn-mut', '突变');
      btnMut.type = 'button';
      btnMut.addEventListener('click', () => opts.onMutate && opts.onMutate(def.id));
      foot.append(mutLabel, btnMut);

      card.append(head, live, bar, foot);
      cardsRoot.appendChild(card);

      cardRefs[def.id] = {
        card,
        num: num.querySelector('.lv'),
        best: best.querySelector('.bst'),
        bar: barFill,
        badge,
        mutLabel,
        btnMut,
      };

      const chip = el('div', 'ep-chip');
      chip.style.setProperty('--ep-color', def.color);
      chip.innerHTML = `<span class="ep-dot" style="background:${def.color};box-shadow:0 0 8px ${def.color}"></span>${def.name}`;
      chip.hidden = true;
      labelsRoot.appendChild(chip);
      chipRefs[def.id] = chip;
    });

    /* ---------- selection card static skeleton ---------- */
    selBody.innerHTML = `
      <div class="sel-ep-line"><span class="ep-dot" id="sel-dot"></span><b id="sel-ep-name">—</b></div>
      <div class="sel-force-row">
        <span class="v" id="sel-force">0.0</span><span class="u">结合力指数</span>
      </div>
      <div class="sel-meter"><i id="sel-bar"></i></div>
      <div class="arm-row">
        <div class="arm-label"><span>左臂 CDR → 主干</span><span id="sel-bend-l">弯曲 0°</span></div>
        <div class="arm-track"><i id="sel-arm-l"></i></div>
      </div>
      <div class="arm-row right">
        <div class="arm-label"><span>右臂 CDR → 主干</span><span id="sel-bend-r">弯曲 0°</span></div>
        <div class="arm-track"><i id="sel-arm-r"></i></div>
      </div>
      <div class="sel-kv">
        <span>接触面积</span><b id="sel-area">0%</b>
        <span>形状匹配</span><b id="sel-shape">0%</b>
        <span>对齐偏差</span><b id="sel-dev">0%</b>
        <span>主要接触</span><b id="sel-contact">—</b>
      </div>
      <div class="sel-note">金色光脉冲沿骨架从两个 CDR 顶端流向 Y 形分叉与主干；臂的弯曲度随该臂承受的结合力增大。</div>
    `;
    const selRefs = {
      dot: $('sel-dot'), epName: $('sel-ep-name'), force: $('sel-force'), bar: $('sel-bar'),
      bendL: $('sel-bend-l'), bendR: $('sel-bend-r'), armL: $('sel-arm-l'), armR: $('sel-arm-r'),
      area: $('sel-area'), shape: $('sel-shape'), dev: $('sel-dev'), contact: $('sel-contact'),
    };
    $('sel-close').addEventListener('click', () => opts.onCloseSel && opts.onCloseSel());

    /* ---------- top buttons ---------- */
    $('btn-reset').addEventListener('click', () => opts.onReset && opts.onReset());
    $('btn-view').addEventListener('click', () => opts.onResetView && opts.onResetView());

    /* ---------- lift slider / buttons ---------- */
    function setLift(v) {
      v = Math.max(0, Math.min(100, Math.round(v)));
      liftInput.value = String(v);
      liftState.textContent = v <= 2 ? '接触' : v < 28 ? '贴近' : v < 62 ? '拉开中' : '已远离';
      liftState.style.color = v <= 2 ? 'var(--emerald)' : v < 62 ? 'var(--amber)' : 'var(--danger)';
      opts.onLift && opts.onLift(v / 100);
    }
    liftInput.addEventListener('input', () => setLift(parseInt(liftInput.value, 10)));
    $('lift-plus').addEventListener('click', () => setLift(parseInt(liftInput.value, 10) - 12));
    $('lift-minus').addEventListener('click', () => setLift(parseInt(liftInput.value, 10) + 12));
    setLift(0);

    /* ---------- toast ---------- */
    function toast(msg, ms) {
      toastEl.innerHTML = msg;
      toastEl.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms || 2600);
    }

    function setLoadingDone() {
      const l = $('loading');
      l.classList.add('done');
      setTimeout(() => { l.style.display = 'none'; }, 600);
    }
    function showError(msg) {
      const b = $('error-box');
      b.hidden = false;
      b.textContent = '初始化失败：\n' + msg;
      $('loading').style.display = 'none';
    }

    /* ---------- per-frame render ---------- */
    function render(frame) {
      latestFrame = frame;

      // epitope chips: position every frame
      for (const def of AVModel.EPITOPES) {
        const chip = chipRefs[def.id];
        const p = frame.chips[def.id];
        if (p && p.visible) {
          chip.hidden = false;
          chip.style.left = p.x + 'px';
          chip.style.top = p.y + 'px';
          chip.style.opacity = p.opacity != null ? p.opacity : 1;
        } else {
          chip.hidden = true;
        }
      }

      // force label position every frame
      const lb = frame.label;
      if (lb && lb.visible) {
        forceLabel.hidden = false;
        forceLabel.style.left = lb.x + 'px';
        forceLabel.style.top = lb.y + 'px';
        forceLabel.classList.toggle('hot', lb.force >= 70);
        forceLabel.classList.toggle('warm', lb.force >= 30 && lb.force < 70);
        if (lb.flip) forceLabel.style.transform = 'translate(-50%, 22px)';
        else forceLabel.style.transform = 'translate(-50%, calc(-100% - 16px))';
      } else {
        forceLabel.hidden = true;
      }

      // text readouts throttled to ~12 Hz
      const now = performance.now();
      if (now - lastTextUpdate < 80) return;
      lastTextUpdate = now;

      if (lb && lb.visible) {
        flNum.textContent = lb.force.toFixed(1);
        flBar.style.width = Math.max(0, Math.min(100, lb.force)) + '%';
        flEp.textContent = lb.epName || '未对齐';
        flArea.textContent = Math.round(lb.area) + '%';
        flShape.textContent = Math.round(lb.shape) + '%';
        flDot.style.background = lb.color || '#6b7ca8';
        flDot.style.boxShadow = lb.force > 5 ? `0 0 8px ${lb.color || '#6b7ca8'}` : 'none';
      }

      // cards
      for (const def of AVModel.EPITOPES) {
        const ref = cardRefs[def.id];
        const c = frame.cards[def.id] || {};
        ref.num.textContent = (c.force || 0).toFixed(1);
        ref.bar.style.width = Math.max(0, Math.min(100, c.force || 0)) + '%';
        ref.best.textContent = c.best != null ? c.best.toFixed(1) : '—';
        ref.card.classList.toggle('active', !!c.active);
        ref.card.classList.toggle('mutated', (c.mut || 0) > 0);
        if ((c.mut || 0) > 0) {
          ref.badge.hidden = false;
          ref.badge.textContent = c.mutLabel || '突变';
          ref.mutLabel.textContent = c.mutLabel || '突变构型';
          ref.btnMut.textContent = c.mut >= 3 ? '还原' : '再突变';
        } else {
          ref.badge.hidden = true;
          ref.mutLabel.textContent = '原始构型';
          ref.btnMut.textContent = '突变';
        }
      }

      // selection card
      const s = frame.sel;
      if (s && s.open) {
        selCard.hidden = false;
        selRefs.dot.style.background = s.color;
        selRefs.dot.style.boxShadow = `0 0 10px ${s.color}`;
        selRefs.epName.textContent = s.epName;
        selRefs.force.textContent = s.force.toFixed(1);
        selRefs.bar.style.width = Math.min(100, s.force) + '%';
        selRefs.armL.style.width = Math.round(s.bendL * 100) + '%';
        selRefs.armR.style.width = Math.round(s.bendR * 100) + '%';
        selRefs.bendL.textContent = `弯曲 ${Math.round(s.bendL * 34)}°`;
        selRefs.bendR.textContent = `弯曲 ${Math.round(s.bendR * 34)}°`;
        selRefs.area.textContent = Math.round(s.area) + '%';
        selRefs.shape.textContent = Math.round(s.shape) + '%';
        selRefs.dev.textContent = Math.round(s.dev) + '%';
        selRefs.contact.textContent = s.contact || '—';
      } else {
        selCard.hidden = true;
      }
    }

    return { render, toast, setLoadingDone, showError, setLift, cardRefs, chipRefs };
  }

  global.AVUI = { create };
})(window);

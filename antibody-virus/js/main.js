/* Bootstrap: wire UI callbacks to the scene and start the app. */
(function () {
  'use strict';

  function boot() {
    const canvas = document.getElementById('renderCanvas');
    if (!canvas) throw new Error('找不到 #renderCanvas');
    if (!window.BABYLON) throw new Error('Babylon.js 未加载（vendor/babylon.min.js）');
    if (!window.AVModel) throw new Error('模型核心 js/model.js 未加载');

    let app = null;
    const ui = window.AVUI.create({
      onMutate: (id) => app && app.mutate(id),
      onReset: () => app && app.resetAll(),
      onResetView: () => app && app.resetView(),
      onLift: (v) => app && app.setLift(v),
      onCloseSel: () => app && app.setSelected(false),
    });

    try {
      app = new window.AVScene(canvas, ui);
      window.__app = app;
      // hide loading once the first frames are scheduled
      requestAnimationFrame(() => setTimeout(() => ui.setLoadingDone(), 250));
    } catch (err) {
      console.error('[AV] scene init failed', err);
      ui.showError(err && err.stack ? err.stack : String(err));
    }
  }

  window.addEventListener('error', (e) => {
    const box = document.getElementById('error-box');
    if (box && box.hidden && window.AVUI) {
      // best-effort: surface runtime errors
      const loading = document.getElementById('loading');
      if (loading && loading.style.display !== 'none') return;
    }
    console.error('[AV] window error', e.message);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

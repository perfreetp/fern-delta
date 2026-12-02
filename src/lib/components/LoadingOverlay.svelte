<script>
  /** 首屏生成/写入与导入/重置时的全屏进度遮罩 */
  let { phase = '', progress = 0, indeterminate = false } = $props();
</script>

<div class="loading-overlay" role="status" aria-live="polite">
  <div class="loading-card">
    <div class="spinner"></div>
    <div class="loading-title">病理科切片借阅台账</div>
    <div class="loading-phase">{phase || '正在准备…'}</div>
    {#if indeterminate}
      <div class="progress-track"><div class="progress-bar indeterminate"></div></div>
    {:else}
      <div class="progress-track">
        <div class="progress-bar" style="width:{Math.round(Math.min(1, Math.max(0, progress)) * 100)}%"></div>
      </div>
      <div class="progress-pct tnum">{Math.round(progress * 100)}%</div>
    {/if}
    <div class="loading-note">数据仅保存在本浏览器（IndexedDB），不会上传</div>
  </div>
</div>

<style>
  .loading-overlay {
    position: fixed;
    inset: 0;
    z-index: 300;
    display: flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--bg) 92%, transparent);
    backdrop-filter: blur(3px);
  }
  .loading-card {
    width: min(420px, calc(100vw - 40px));
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 34px 30px 28px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 16px;
    box-shadow: var(--shadow-pop);
    text-align: center;
  }
  .loading-title {
    font-size: 18px;
    font-weight: 800;
  }
  .loading-phase {
    font-size: 13px;
    color: var(--text-2);
    min-height: 20px;
  }
  .progress-track {
    width: 100%;
    height: 8px;
    border-radius: 999px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    overflow: hidden;
  }
  .progress-bar {
    height: 100%;
    border-radius: 999px;
    background: linear-gradient(90deg, var(--accent), #0e9488);
    transition: width 0.2s ease;
  }
  .progress-bar.indeterminate {
    width: 40% !important;
    animation: indeterminate-slide 1.1s ease-in-out infinite;
  }
  @keyframes indeterminate-slide {
    0% { transform: translateX(-120%); }
    100% { transform: translateX(320%); }
  }
  .progress-pct {
    font-size: 12px;
    font-weight: 700;
    color: var(--accent);
  }
  .loading-note {
    font-size: 11.5px;
    color: var(--muted);
  }
</style>

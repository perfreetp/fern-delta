<script>
  import { ui } from '$lib/ledger/ui.svelte.js';
</script>

{#if ui.confirmState}
  <div class="confirm-overlay" onclick={() => ui.resolveConfirm(false)}>
    <div class="confirm-card" role="alertdialog" aria-modal="true" aria-label={ui.confirmState.title} onclick={(e) => e.stopPropagation()}>
      <div class="confirm-icon" class:danger={ui.confirmState.danger}>
        <svg viewBox="0 0 24 24" width="22" height="22">
          <path d="M12 3 2.5 20h19L12 3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
          <path d="M12 10v4.5M12 17.5v.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
      </div>
      <h2>{ui.confirmState.title}</h2>
      <p>{ui.confirmState.message}</p>
      <div class="confirm-actions">
        <button class="btn" onclick={() => ui.resolveConfirm(false)}>{ui.confirmState.cancelText}</button>
        <button class="btn {ui.confirmState.danger ? 'danger solid' : 'primary'}" onclick={() => ui.resolveConfirm(true)}>
          {ui.confirmState.confirmText}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .confirm-overlay {
    position: fixed;
    inset: 0;
    z-index: 150;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: rgba(10, 18, 34, 0.45);
    backdrop-filter: blur(2px);
    animation: fade-in 0.12s ease;
  }
  .confirm-card {
    width: min(440px, 100%);
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 14px;
    box-shadow: var(--shadow-pop);
    padding: 22px 22px 18px;
    animation: toast-in 0.16s ease;
  }
  .confirm-icon {
    width: 42px;
    height: 42px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--warning-soft);
    color: var(--warning);
    margin-bottom: 12px;
  }
  .confirm-icon.danger {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .confirm-card h2 {
    margin: 0 0 8px;
    font-size: 16.5px;
  }
  .confirm-card p {
    margin: 0 0 18px;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--text-2);
  }
  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
  .btn.danger.solid {
    background: var(--danger);
    border-color: var(--danger);
    color: #fff;
  }
  .btn.danger.solid:hover:not(:disabled) {
    filter: brightness(1.08);
    color: #fff;
    background: var(--danger);
    border-color: var(--danger);
  }
</style>

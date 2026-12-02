<script>
  import { ui } from '$lib/ledger/ui.svelte.js';
</script>

<div class="toast-stack" aria-live="polite">
  {#each ui.toasts as t (t.id)}
    <div class={`toast ${t.type}`} role="status">
      <span class="toast-ico">
        {#if t.type === 'success'}
          <svg viewBox="0 0 16 16" width="15" height="15"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
        {:else if t.type === 'error'}
          <svg viewBox="0 0 16 16" width="15" height="15"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 4.5v4M8 11v.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        {:else if t.type === 'warning'}
          <svg viewBox="0 0 16 16" width="15" height="15"><path d="M8 2 15 13.5H1L8 2z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 6.5v3M8 11.2v.3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
        {:else}
          <svg viewBox="0 0 16 16" width="15" height="15"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 7v4M8 4.8v.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
        {/if}
      </span>
      <span class="toast-msg">{t.message}</span>
      <button class="toast-close" onclick={() => ui.dismissToast(t.id)} aria-label="关闭提示">
        <svg viewBox="0 0 16 16" width="12" height="12"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      </button>
    </div>
  {/each}
</div>

<style>
  .toast-stack {
    position: fixed;
    right: 16px;
    bottom: 42px;
    z-index: 120;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: min(420px, calc(100vw - 32px));
    pointer-events: none;
  }
  .toast {
    pointer-events: auto;
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 10px 10px 10px 12px;
    background: var(--panel);
    border: 1px solid var(--border);
    border-left: 3px solid var(--accent);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-pop);
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text);
    animation: toast-in 0.18s ease;
  }
  .toast.success {
    border-left-color: var(--success);
  }
  .toast.error {
    border-left-color: var(--danger);
  }
  .toast.warning {
    border-left-color: var(--warning);
  }
  .toast-ico {
    flex: none;
    display: inline-flex;
    margin-top: 1px;
    color: var(--accent);
  }
  .toast.success .toast-ico {
    color: var(--success);
  }
  .toast.error .toast-ico {
    color: var(--danger);
  }
  .toast.warning .toast-ico {
    color: var(--warning);
  }
  .toast-msg {
    flex: 1 1 auto;
    min-width: 0;
    word-break: break-word;
  }
  .toast-close {
    flex: none;
    width: 22px;
    height: 22px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--muted);
    padding: 0;
  }
  .toast-close:hover {
    background: var(--panel-2);
    color: var(--text);
  }
</style>

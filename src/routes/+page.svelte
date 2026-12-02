<script>
  import { onMount } from 'svelte';
  import { store } from '$lib/ledger/store.svelte.js';
  import { history } from '$lib/ledger/history.svelte.js';
  import { ui } from '$lib/ledger/ui.svelte.js';
  import Toolbar from '$lib/components/Toolbar.svelte';
  import Grid from '$lib/components/Grid.svelte';
  import StatusBar from '$lib/components/StatusBar.svelte';
  import DetailDrawer from '$lib/components/DetailDrawer.svelte';
  import Toasts from '$lib/components/Toasts.svelte';
  import ConfirmDialog from '$lib/components/ConfirmDialog.svelte';
  import LoadingOverlay from '$lib/components/LoadingOverlay.svelte';

  onMount(() => {
    store.init();
  });

  /** 全局快捷键：撤销/重做在非输入焦点下生效；Esc 关闭侧栏 */
  function onGlobalKey(e) {
    const t = e.target;
    const typing =
      t &&
      (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if ((e.ctrlKey || e.metaKey) && !typing) {
      const k = e.key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) history.redo();
        else history.undo();
      } else if (k === 'y') {
        e.preventDefault();
        history.redo();
      }
    }
    if (e.key === 'Escape' && ui.drawerRowId) {
      ui.closeDrawer();
    }
  }
</script>

<svelte:window onkeydown={onGlobalKey} />

<div class="app-shell">
  <Toolbar />
  <main class="workspace">
    <Grid />
    {#if ui.drawerRowId}
      <DetailDrawer />
    {/if}
  </main>
  <StatusBar />
  <Toasts />
  <ConfirmDialog />
  {#if store.loading || store.busy}
    <LoadingOverlay phase={store.loading ? store.loadPhase : store.busyLabel} progress={store.loadProgress} indeterminate={!store.loading} />
  {/if}
</div>

<style>
  .app-shell {
    height: 100dvh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .workspace {
    flex: 1 1 auto;
    min-height: 0;
    position: relative;
    display: flex;
  }
</style>

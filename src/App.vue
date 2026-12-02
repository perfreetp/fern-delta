<template>
  <router-view />
  <div class="toast-host" aria-live="polite">
    <TransitionGroup name="toast-list">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.type">
        <Icon :name="iconFor(t.type)" :size="17" style="flex:none;margin-top:2px" />
        <span>{{ t.message }}</span>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup>
import { toasts } from './core/toast.js'
import Icon from './components/Icon.vue'

function iconFor(type) {
  return { success: 'check-circle', error: 'alert', warn: 'alert-triangle', info: 'info' }[type] || 'info'
}
</script>

<style>
.toast-list-enter-active, .toast-list-leave-active { transition: all .22s ease; }
.toast-list-enter-from { opacity: 0; transform: translateX(24px); }
.toast-list-leave-to { opacity: 0; transform: translateX(24px); }
</style>

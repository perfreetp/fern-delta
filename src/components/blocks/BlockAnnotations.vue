<template>
  <div class="ann-thread" v-if="annotations.length || canAnnotate">
    <div v-for="a in annotations" :key="a.id" class="ann-item" :class="a.authorRole">
      <span class="avatar avatar-sm" :style="{ background: a.authorColor || '#3b6fd4' }">{{ (a.authorName || '?').slice(0, 1) }}</span>
      <div class="ann-body">
        <div class="ann-head">
          <b>{{ a.authorName }}</b>
          <span class="ann-role-tag" v-if="a.authorRole === 'teacher'">带队老师</span>
          <span class="ann-role-tag" v-else style="background:#2f7d5b">队员</span>
          <span class="ann-time">{{ formatTime(a.createdAt) }}</span>
        </div>
        <div class="ann-text">{{ a.text }}</div>
      </div>
    </div>
    <div class="ann-composer" v-if="canAnnotate">
      <textarea
        ref="taRef"
        v-model="draft"
        class="fl-textarea"
        rows="2"
        :placeholder="`针对这个块写批注…（将锚定到 ${blockLabel}）`"
        @keydown.enter.meta.prevent="submit"
      ></textarea>
      <div class="row">
        <span style="font-size:11.5px;color:var(--ink-faint);margin-right:auto;align-self:center">Ctrl/⌘ + Enter 发送</span>
        <button class="btn btn-teacher btn-sm" :disabled="!draft.trim() || sending" @click="submit">
          <Icon name="comment" :size="14" /> 发表批注
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, nextTick } from 'vue'
import Icon from '../Icon.vue'

const props = defineProps({
  annotations: { type: Array, default: () => [] },
  canAnnotate: { type: Boolean, default: false },
  blockId: { type: String, default: '' },
  blockLabel: { type: String, default: '该块' },
})
const emit = defineEmits(['add'])
const draft = ref('')
const sending = ref(false)
const taRef = ref(null)

function formatTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

async function submit() {
  const text = draft.value.trim()
  if (!text || sending.value) return
  sending.value = true
  try {
    await emit('add', text)
    draft.value = ''
    await nextTick()
    taRef.value?.focus()
  } finally {
    sending.value = false
  }
}

defineExpose({ focusComposer: () => taRef.value?.focus() })
</script>

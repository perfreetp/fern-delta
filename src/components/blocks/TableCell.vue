<template>
  <input
    ref="inputRef"
    :value="local"
    :disabled="disabled"
    :placeholder="placeholder"
    @input="local = $event.target.value"
    @change="commit"
    @keydown.enter.prevent="inputRef?.blur()"
    @keydown.esc="cancel"
  />
</template>

<script setup>
import { ref, watch } from 'vue'

const props = defineProps({
  value: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  placeholder: { type: String, default: '' },
})
const emit = defineEmits(['commit'])

const local = ref(props.value || '')
const inputRef = ref(null)

watch(() => props.value, (v) => {
  if (document.activeElement !== inputRef.value) local.value = v || ''
})

function commit() {
  if (local.value !== (props.value || '')) emit('commit', local.value)
}
function cancel() {
  local.value = props.value || ''
  inputRef.value?.blur()
}
</script>

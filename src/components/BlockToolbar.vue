<template>
  <div
    v-if="tools.visible && tools.blockId"
    class="block-tools"
    :style="{ top: tools.top + 'px', left: tools.left + 'px' }"
    @mousedown.prevent
  >
    <button v-if="mode === 'edit'" title="上移整块（↑ 当块选中时 / Alt+↑）" @click="core.moveBlock(tools.blockId, -1)">
      <Icon name="arrow-up" :size="16" />
    </button>
    <button v-if="mode === 'edit'" title="下移整块（↓ / Alt+↓）" @click="core.moveBlock(tools.blockId, 1)">
      <Icon name="arrow-down" :size="16" />
    </button>
    <span v-if="mode === 'edit'" class="bt-sep"></span>
    <button v-if="mode === 'edit'" title="复制整块（Ctrl/⌘+D）" @click="core.duplicateBlock(tools.blockId)">
      <Icon name="duplicate" :size="16" />
    </button>
    <button v-if="mode === 'edit'" class="danger" title="删除整块（Delete）" @click="core.deleteBlock(tools.blockId)">
      <Icon name="trash" :size="16" />
    </button>
    <span v-if="mode === 'edit'" class="bt-sep"></span>
    <button class="bt-ann" title="批注" @click="core.openAnnotationPopover(tools.blockId, $event.currentTarget)">
      <Icon name="comment" :size="16" />
      <span v-if="count" class="ann-count-badge">{{ count }}</span>
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  tools: { type: Object, required: true },
  annMap: { type: Object, default: () => ({}) },
  mode: { type: String, default: 'edit' },
  core: { type: Object, required: true },
})

const count = computed(() => (props.annMap[props.tools.blockId] || []).length)
</script>

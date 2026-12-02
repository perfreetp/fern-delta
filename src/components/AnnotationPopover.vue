<template>
  <template v-if="state.open">
    <div class="ann-popover-overlay" @mousedown="core.closePopover()"></div>
    <div class="ann-popover" :style="{ top: state.top + 'px', left: state.left + 'px' }" @mousedown.stop>
      <div class="ann-popover-head">
        <Icon name="comment" :size="17" />
        <b>块批注</b>
        <span style="font-size:12px;color:var(--ink-faint)">{{ annotations.length }} 条</span>
        <button class="btn-icon btn-ghost" style="width:28px;height:28px" @click="core.closePopover()">
          <Icon name="close" :size="16" />
        </button>
      </div>
      <div class="ann-popover-body">
        <BlockAnnotations
          :annotations="annotations"
          :can-annotate="canAnnotate"
          :block-id="state.blockId"
          block-label="该块"
          @add="onAdd"
        />
        <div v-if="!annotations.length && !canAnnotate" style="color:var(--ink-faint);font-size:13px;text-align:center;padding:14px 0">
          该块暂无批注
        </div>
      </div>
      <div class="ann-popover-foot" v-if="!canAnnotate">
        <span style="font-size:12px;color:var(--ink-faint)">批注由带队老师发表，队员仅可查看</span>
      </div>
    </div>
  </template>
</template>

<script setup>
import Icon from './Icon.vue'
import BlockAnnotations from './blocks/BlockAnnotations.vue'

const props = defineProps({
  state: { type: Object, required: true },
  annotations: { type: Array, default: () => [] },
  canAnnotate: { type: Boolean, default: false },
  core: { type: Object, required: true },
})

function onAdd(text) {
  return props.core.controller.addAnnotation(props.state.blockId, text)
}
</script>

<style scoped>
.ann-popover-overlay { position: fixed; inset: 0; z-index: 94; }
.ann-popover { z-index: 96; }
</style>

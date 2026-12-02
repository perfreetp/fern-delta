<template>
  <div class="fl-block-card" :class="`card-${type}`">
    <div class="fl-block-head">
      <button
        v-if="mode === 'edit'"
        class="fl-block-grip"
        title="选中整块（选中后可用 ↑/↓ 移动、Ctrl+D 复制）"
        @click="controller.selectBlock(blockId)"
      >
        <Icon name="grip" :size="16" />
      </button>
      <span class="fl-block-type" :style="{ color: meta.color }">
        <Icon :name="meta.icon" :size="16" />
        {{ meta.label }}
      </span>
      <span class="fl-block-spacer"></span>
      <span class="fl-block-actions" :style="{ opacity: mode === 'edit' ? undefined : 1 }">
        <button v-if="mode === 'edit'" title="上移整块（Alt+↑）" @click="controller.moveBlock(blockId, -1)">
          <Icon name="arrow-up" :size="15" />
        </button>
        <button v-if="mode === 'edit'" title="下移整块（Alt+↓）" @click="controller.moveBlock(blockId, 1)">
          <Icon name="arrow-down" :size="15" />
        </button>
        <button v-if="mode === 'edit'" title="复制整块（Ctrl/⌘+D）" @click="controller.duplicateBlock(blockId)">
          <Icon name="duplicate" :size="15" />
        </button>
        <button v-if="mode === 'edit'" class="danger" title="删除整块（Delete）" @click="controller.deleteBlock(blockId)">
          <Icon name="trash" :size="15" />
        </button>
        <button
          class="ann-header-btn"
          :class="{ active: annotations.length }"
          :title="canAnnotate ? '添加/查看该块批注' : '查看老师批注'"
          @click="focusAnnotations"
        >
          <Icon name="comment" :size="15" />
          <span v-if="annotations.length" class="ann-mini-count">{{ annotations.length }}</span>
        </button>
      </span>
    </div>
    <div class="fl-block-body">
      <component :is="blockComponent" :block-attrs="blockAttrs" :readonly="readonly" :block-id="blockId" :controller="controller" />
    </div>
    <div class="fl-block-footer-ann" v-if="annotations.length || canAnnotate">
      <BlockAnnotations ref="annRef" :annotations="annotations" :can-annotate="canAnnotate" :block-id="blockId" :block-label="meta.label" @add="onAdd" />
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import BlockAnnotations from './blocks/BlockAnnotations.vue'
import SpeciesCardBlock from './blocks/SpeciesCardBlock.vue'
import CoordBlock from './blocks/CoordBlock.vue'
import PhotoGroupBlock from './blocks/PhotoGroupBlock.vue'
import QuadratTableBlock from './blocks/QuadratTableBlock.vue'
import GridTableBlock from './blocks/GridTableBlock.vue'

const props = defineProps({
  type: { type: String, required: true },
  blockAttrs: { type: Object, required: true },
  blockId: { type: String, required: true },
  mode: { type: String, default: 'edit' }, // edit | locked | review
  annMap: { type: Object, default: () => ({}) },
  controller: { type: Object, required: true },
})

const annRef = ref(null)

const TYPE_META = {
  speciesCard: { label: '物种卡片', icon: 'species', color: '#2f7d5b', comp: SpeciesCardBlock },
  coordBlock: { label: '坐标点位', icon: 'coord', color: '#3b6fd4', comp: CoordBlock },
  photoGroup: { label: '照片组', icon: 'photo', color: '#d08a2c', comp: PhotoGroupBlock },
  quadratTable: { label: '样方统计表', icon: 'table', color: '#7a5af0', comp: QuadratTableBlock },
  gridTable: { label: '表格', icon: 'grid', color: '#0e8a8a', comp: GridTableBlock },
}

const meta = computed(() => TYPE_META[props.type] || { label: '块', icon: 'grid', color: 'var(--ink-soft)', comp: GridTableBlock })
const blockComponent = computed(() => meta.value.comp)
const readonly = computed(() => props.mode !== 'edit')
const canAnnotate = computed(() => props.mode === 'review')
const annotations = computed(() => props.annMap[props.blockId] || [])

function focusAnnotations() {
  if (canAnnotate.value) annRef.value?.focusComposer()
  else if (annotations.value.length) {
    // 队员/锁定态：滚动到批注区并轻微高亮
    const el = document.querySelector(`[data-block-id="${CSS.escape(props.blockId)}"] .ann-thread`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

async function onAdd(text) {
  await props.controller.addAnnotation(props.blockId, text)
}
</script>

<style scoped>
.fl-block-grip {
  border: none; background: transparent; color: var(--ink-faint); width: 26px; height: 26px;
  border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; cursor: grab;
}
.fl-block-grip:hover { background: rgba(34, 48, 42, .08); color: var(--ink); }
.ann-header-btn { position: relative; border: none; background: transparent; color: var(--ink-faint); width: 28px; height: 28px; border-radius: 7px; display: inline-flex; align-items: center; justify-content: center; }
.ann-header-btn:hover { background: var(--blue-soft); color: var(--blue-deep); }
.ann-header-btn.active { color: var(--blue-deep); }
.ann-mini-count {
  position: absolute; top: -3px; right: -4px; background: var(--blue); color: #fff; font-size: 10px;
  font-weight: 800; min-width: 15px; height: 15px; border-radius: 999px; display: flex; align-items: center; justify-content: center; padding: 0 4px;
  border: 2px solid #fbfaf4;
}
</style>

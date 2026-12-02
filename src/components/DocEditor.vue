<template>
  <div class="doc-editor-wrap">
    <div ref="hostRef" class="doc-host"></div>

    <template v-if="core">
      <SlashMenu :state="core.ui.slash" :core="core" />
      <BlockToolbar :tools="core.ui.tools" :ann-map="annMap" :mode="mode" :core="core" />
      <AnnotationPopover
        :state="core.ui.popover"
        :annotations="popoverAnnotations"
        :can-annotate="mode === 'review'"
        :core="core"
      />
      <PasteReportModal v-if="report" :report="report" @close="report = null" />
    </template>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch, shallowRef } from 'vue'
import { EditorCore } from '../editor/EditorCore.js'
import SlashMenu from './SlashMenu.vue'
import BlockToolbar from './BlockToolbar.vue'
import AnnotationPopover from './AnnotationPopover.vue'
import PasteReportModal from './PasteReportModal.vue'
import { toast } from '../core/toast.js'

const props = defineProps({
  doc: { type: Object, required: true },
  mode: { type: String, default: 'edit' }, // edit | locked | review
  annotations: { type: Array, default: () => [] },
  addAnnotationHandler: { type: Function, default: null },
})
const emit = defineEmits(['doc-change'])

const hostRef = ref(null)
const core = shallowRef(null)
const report = ref(null)
const lastReport = ref(null)
const annMap = reactive({})

const popoverAnnotations = computed(() => {
  const id = core.value?.ui.popover.blockId
  return id ? annMap[id] || [] : []
})

// 批注数组 -> 按 blockId 的响应式映射（供块内线程 / 工具条 / 弹层使用）
watch(
  () => props.annotations,
  (list) => {
    for (const k of Object.keys(annMap)) delete annMap[k]
    for (const a of list || []) {
      if (!a.blockId) continue
      if (!annMap[a.blockId]) annMap[a.blockId] = []
      annMap[a.blockId].push(a)
    }
  },
  { immediate: true, deep: false },
)

// 占位符插件内置在 EditorCore 中

function handlePasteReport(r) {
  lastReport.value = r
  const hasError = r.warnings.some((w) => w.level === 'error')
  const hasWarn = r.warnings.some((w) => w.level === 'warn')
  if (hasError) {
    report.value = r
    toast('粘贴内容存在清洗失败项，已打开报告', 'error', 5000)
  } else {
    const s = r.stats
    toast(
      `粘贴清洗完成：清除样式 ${s.stylesStripped + s.attrsStripped} 处、空段落 ${s.emptyParasRemoved} 个` +
      `，还原表格 ${s.tablesRestored} 个，图片本地化 ${s.imagesLocalized}/${s.imagesTotal}`,
      hasWarn ? 'warn' : 'success',
      5200,
    )
  }
}

onMounted(() => {
  core.value = new EditorCore(hostRef.value, {
    mode: props.mode,
    doc: props.doc,
    annMap,
    addAnnotation: (blockId, text) =>
      props.addAnnotationHandler ? props.addAnnotationHandler(blockId, text) : emit('add-annotation', blockId, text),
    onDocChange: () => emit('doc-change'),
    onPasteReport: handlePasteReport,
  })
  // 调试 / 自动化探针句柄
  if (typeof window !== 'undefined') window.__fieldCore = core.value
})

onBeforeUnmount(() => {
  core.value?.destroy()
  core.value = null
  if (typeof window !== 'undefined' && window.__fieldCore) delete window.__fieldCore
})

defineExpose({
  getJSON: () => core.value?.getJSON(),
  undo: () => core.value?.undo(),
  redo: () => core.value?.redo(),
  showLastReport: () => { if (lastReport.value) report.value = lastReport.value },
  scrollToBlock: (id) => core.value?.scrollToBlock(id),
  openPopover: (id) => core.value?.openAnnotationPopover(id),
})
</script>

<style scoped>
.doc-host :deep(.ProseMirror) { min-height: 420px; }
</style>

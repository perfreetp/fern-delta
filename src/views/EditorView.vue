<template>
  <div class="editor-page" v-if="log">
    <header class="editor-topbar">
      <button class="btn btn-ghost btn-sm" @click="back" title="返回工作台">
        <Icon name="back" :size="16" /> <span class="tb-label">返回</span>
      </button>
      <input
        v-model="title"
        class="editor-title-input"
        :disabled="mode !== 'edit'"
        placeholder="未命名考察日志"
        maxlength="200"
      />
      <span class="pill" :class="log.status === 'submitted' ? 'pill-submitted' : 'pill-draft'">
        {{ log.status === 'submitted' ? '已提交 · 审阅中' : '草稿' }}
      </span>
      <span class="save-state" :class="saveState">
        <span class="dot"></span><span class="save-text">{{ saveText }}</span>
      </span>

      <span class="topbar-spacer"></span>

      <button class="btn btn-icon btn-ghost" title="撤销（Ctrl/⌘+Z）" @click="docRef?.undo()"><Icon name="undo" :size="17" /></button>
      <button class="btn btn-icon btn-ghost" title="重做（Ctrl/⌘+Shift+Z）" @click="docRef?.redo()"><Icon name="redo" :size="17" /></button>
      <button class="btn btn-sm" title="查看最近一次粘贴清洗报告" @click="docRef?.showLastReport()">
        <Icon name="file" :size="15" /><span class="tb-label">清洗报告</span>
      </button>
      <button class="btn btn-sm" :class="{ 'btn-teacher': showAnn }" @click="showAnn = !showAnn">
        <Icon name="comment" :size="15" /><span class="tb-label">批注 {{ annotations.length }}</span>
      </button>
      <button class="btn btn-sm" @click="exportMarkdown">
        <Icon name="download" :size="15" /><span class="tb-label">导出 Markdown</span>
      </button>
      <button v-if="log.status === 'draft'" class="btn btn-primary btn-sm" :disabled="submitting" :aria-busy="submitting" @click="submit">
        <Icon name="send" :size="15" /> 提交审阅
      </button>
      <button v-else class="btn btn-amber btn-sm" :disabled="withdrawing" :aria-busy="withdrawing" @click="withdraw">
        <Icon name="edit" :size="15" /> 撤回为草稿
      </button>
    </header>

    <div class="editor-body" :class="{ 'with-annotations': showAnn }">
      <div class="editor-scroll">
        <div v-if="log.status === 'submitted'" class="lock-banner">
          <Icon name="check-circle" :size="18" />
          <span>
            日志已于 {{ formatFull(log.submittedAt) }} 提交，正文已锁定；带队老师正在审阅并逐块批注。
            如需修改可点击右上角「撤回为草稿」。
          </span>
        </div>
        <div class="editor-paper" :class="{ readonly: mode === 'locked' }">
          <DocEditor
            :key="editorKey"
            ref="docRef"
            :doc="log.content"
            :mode="mode"
            :annotations="annotations"
            :add-annotation-handler="addAnnotation"
            @doc-change="onDocChange"
          />
        </div>
        <div style="max-width:860px;margin:16px auto 0;text-align:center">
          <span style="font-size:12.5px;color:var(--ink-faint)">
            提示：空行输入 <kbd class="kbd">/</kbd> 唤起块菜单（支持拼音首字母）；点击块左侧手柄选中后，
            <kbd class="kbd">↑</kbd><kbd class="kbd">↓</kbd> 移动整块，<kbd class="kbd">Ctrl+D</kbd> 复制；
            粘贴 Word / 网页内容会自动清洗
          </span>
        </div>
      </div>

      <AnnotationPanel
        v-if="showAnn"
        :annotations="annotations"
        :doc="liveDoc"
        :can-annotate="false"
        :current-user-id="user.id"
        :flash-id="flashAnnId"
        @locate="locateAnnotation"
      />
    </div>
  </div>

  <div v-else class="page">
    <div class="empty-state">
      <div class="ico"><Icon name="file" :size="34" /></div>
      <h3>{{ loadError || '正在加载日志…' }}</h3>
      <button class="btn btn-primary" style="margin-top:16px" @click="router.push({ name: 'logs' })">返回工作台</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import DocEditor from '../components/DocEditor.vue'
import AnnotationPanel from '../components/AnnotationPanel.vue'
import { api } from '../core/api.js'
import { auth } from '../core/auth.js'
import { toast } from '../core/toast.js'
import { docToMarkdown, downloadMarkdown } from '../core/markdown.js'

const route = useRoute()
const router = useRouter()
const user = auth.user

const id = route.params.id
const log = ref(null)
const title = ref('')
const annotations = ref([])
const liveDoc = ref(null)
const docRef = ref(null)

const saveState = ref('idle') // idle | saving | saved | error
const saveText = ref('尚未保存')
const showAnn = ref(false)
const flashAnnId = ref('')
const submitting = ref(false)
const withdrawing = ref(false)

let saveTimer = null
let dirty = false

const mode = computed(() => (log.value?.status === 'draft' ? 'edit' : 'locked'))
const editorKey = computed(() => `${log.value?.id}:${log.value?.status}`)

function formatTimeShort() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
function formatFull(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

async function load() {
  try {
    const data = await api.getLog(id)
    log.value = data
    title.value = data.title
    annotations.value = data.annotations || []
    liveDoc.value = data.content
    showAnn.value = (data.annotations || []).length > 0
    saveText.value = '已加载，编辑后自动保存'
  } catch (e) {
    log.value = null
    loadError.value = e.message || '日志加载失败'
  }
}
const loadError = ref('')

function onDocChange() {
  dirty = true
  liveDoc.value = docRef.value?.getJSON() || liveDoc.value
  scheduleSave()
}

// 标题改动也触发保存
watch(title, () => {
  if (log.value && title.value !== log.value.title) scheduleSave()
})

function scheduleSave() {
  saveState.value = 'saving'
  saveText.value = '保存中…'
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => doSave(), 900)
}

async function doSave() {
  if (!log.value) return
  clearTimeout(saveTimer)
  saveState.value = 'saving'
  try {
    const content = docRef.value?.getJSON() || liveDoc.value
    const updated = await api.saveLog(id, { title: title.value.trim() || '未命名考察日志', content })
    log.value.title = updated.title
    dirty = false
    saveState.value = 'saved'
    saveText.value = `已自动保存 ${formatTimeShort()}`
  } catch (e) {
    saveState.value = 'error'
    saveText.value = '保存失败，请重试'
    toast(`自动保存失败：${e.message}`, 'error', 5000)
  }
}

async function saveNow() {
  clearTimeout(saveTimer)
  await doSave()
}

async function submit() {
  submitting.value = true
  try {
    await saveNow()
    const updated = await api.submitLog(id)
    log.value = updated
    annotations.value = updated.annotations || []
    liveDoc.value = updated.content
    toast('日志已提交，老师将收到审阅任务', 'success', 4200)
  } catch (e) {
    toast(`提交失败：${e.message}`, 'error', 5000)
  } finally {
    submitting.value = false
  }
}

async function withdraw() {
  withdrawing.value = true
  try {
    const updated = await api.reopenLog(id)
    log.value = updated
    annotations.value = updated.annotations || []
    liveDoc.value = updated.content
    toast('已撤回为草稿，可以继续编辑', 'success')
  } catch (e) {
    toast(`撤回失败：${e.message}`, 'error', 5000)
  } finally {
    withdrawing.value = false
  }
}

function exportMarkdown() {
  const doc = docRef.value?.getJSON() || liveDoc.value
  const md = docToMarkdown({
    title: title.value || log.value.title,
    doc,
    annotations: annotations.value,
    authorName: log.value.authorName,
    statusLabel: log.value.status === 'submitted' ? '已提交' : '草稿',
  })
  downloadMarkdown(title.value || log.value.title || '考察日志', md)
  toast('Markdown 已导出（物种卡片 / 坐标为专用语法片段，批注随块导出）', 'success', 4600)
}

async function addAnnotation(blockId, text) {
  const a = await api.addAnnotation(id, { blockId, text })
  annotations.value = [...annotations.value, a]
  return a
}

function locateAnnotation(a) {
  docRef.value?.scrollToBlock(a.blockId)
  flashAnnId.value = a.id
  setTimeout(() => { if (flashAnnId.value === a.id) flashAnnId.value = '' }, 1900)
}

function back() {
  router.push({ name: 'logs' })
}

function onBeforeUnload(e) {
  if (dirty) { e.preventDefault(); e.returnValue = '' }
}

onMounted(() => {
  load()
  window.addEventListener('beforeunload', onBeforeUnload)
})
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  clearTimeout(saveTimer)
  if (dirty) doSave()
})
</script>

<style scoped>
.tb-label { display: inline; }
@media (max-width: 900px) {
  .tb-label { display: none; }
}
</style>

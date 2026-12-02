<template>
  <div class="editor-page" v-if="log">
    <header class="editor-topbar">
      <button class="btn btn-ghost btn-sm" @click="back" title="返回工作台">
        <Icon name="back" :size="16" /> <span class="tb-label">返回</span>
      </button>
      <span class="review-title">{{ log.title }}</span>
      <span class="pill pill-submitted" v-if="log.status === 'submitted'">已提交</span>
      <span class="pill pill-draft" v-else>草稿（队员未提交）</span>
      <span class="user-chip" style="padding:2px 10px 2px 4px">
        <span class="avatar avatar-sm" :style="{ background: log.authorColor || '#2f7d5b' }">{{ (log.authorName || '?').slice(0, 1) }}</span>
        <span class="meta"><b style="font-size:12.5px">{{ log.authorName }}</b><span>记录人</span></span>
      </span>

      <span class="topbar-spacer"></span>

      <span class="review-hint"><Icon name="comment" :size="15" /> 审阅模式：正文只读，批注锚定到块</span>
      <button class="btn btn-sm" @click="exportMarkdown">
        <Icon name="download" :size="15" /><span class="tb-label">导出 Markdown</span>
      </button>
      <div class="user-chip" style="padding:2px 10px 2px 4px">
        <span class="avatar avatar-sm" :style="{ background: user.color }">{{ user.name.slice(0, 1) }}</span>
        <span class="meta"><b style="font-size:12.5px">{{ user.name }}</b><span>带队老师</span></span>
      </div>
      <button class="btn btn-ghost btn-sm" @click="logoutAndBack"><Icon name="logout" :size="15" /></button>
    </header>

    <div class="editor-body with-annotations">
      <div class="editor-scroll">
        <div class="lock-banner" style="background:var(--blue-soft);border-color:var(--blue-line);color:var(--blue-deep)">
          <Icon name="comment" :size="18" />
          <span>
            您可以审阅全部内容并在任意块上发表批注（点击块卡片底部输入框，或块工具条的 💬）。
            批注会显示批注人与时间，并实时出现在右侧列表；您不能修改正文。
          </span>
        </div>
        <div class="editor-paper readonly">
          <DocEditor
            :key="log.id"
            ref="docRef"
            :doc="log.content"
            mode="review"
            :annotations="annotations"
            :add-annotation-handler="addAnnotation"
          />
        </div>
      </div>

      <AnnotationPanel
        :annotations="annotations"
        :doc="log.content"
        can-annotate
        can-delete
        :current-user-id="user.id"
        :flash-id="flashAnnId"
        @locate="locateAnnotation"
        @delete="deleteAnnotation"
      />
    </div>
  </div>

  <div v-else class="page">
    <div class="empty-state">
      <div class="ico"><Icon name="file" :size="34" /></div>
      <h3>{{ loadError || '正在加载日志…' }}</h3>
      <button class="btn btn-teacher" style="margin-top:16px" @click="router.push({ name: 'logs' })">返回工作台</button>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import DocEditor from '../components/DocEditor.vue'
import AnnotationPanel from '../components/AnnotationPanel.vue'
import { api } from '../core/api.js'
import { auth, logout } from '../core/auth.js'
import { toast } from '../core/toast.js'
import { docToMarkdown, downloadMarkdown } from '../core/markdown.js'

const route = useRoute()
const router = useRouter()
const user = auth.user
const id = route.params.id

const log = ref(null)
const annotations = ref([])
const docRef = ref(null)
const flashAnnId = ref('')
const loadError = ref('')

async function load() {
  try {
    const data = await api.getLog(id)
    log.value = data
    annotations.value = data.annotations || []
  } catch (e) {
    loadError.value = e.message || '日志加载失败'
  }
}

async function addAnnotation(blockId, text) {
  const a = await api.addAnnotation(id, { blockId, text })
  annotations.value = [...annotations.value, a]
  toast('批注已发表并锚定到对应块', 'success', 2600)
  return a
}

async function deleteAnnotation(annId) {
  if (!window.confirm('确定删除这条批注吗？')) return
  try {
    await api.deleteAnnotation(annId)
    annotations.value = annotations.value.filter((a) => a.id !== annId)
    toast('批注已删除', 'info', 2200)
  } catch (e) {
    toast(`删除失败：${e.message}`, 'error')
  }
}

function locateAnnotation(a) {
  docRef.value?.scrollToBlock(a.blockId)
  docRef.value?.openPopover(a.blockId)
  flashAnnId.value = a.id
  setTimeout(() => { if (flashAnnId.value === a.id) flashAnnId.value = '' }, 1900)
}

function exportMarkdown() {
  const doc = docRef.value?.getJSON() || log.value.content
  const md = docToMarkdown({
    title: log.value.title,
    doc,
    annotations: annotations.value,
    authorName: log.value.authorName,
    statusLabel: log.value.status === 'submitted' ? '已提交' : '草稿',
  })
  downloadMarkdown(log.value.title || '考察日志', md)
  toast('Markdown 已导出（含各块语法片段与批注）', 'success', 4200)
}

function back() {
  router.push({ name: 'logs' })
}
function logoutAndBack() {
  logout()
  router.push({ name: 'login' })
}

onMounted(load)
</script>

<style scoped>
.review-title {
  font-size: 16.5px; font-weight: 800; max-width: 360px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.review-hint { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--blue-deep); background: var(--blue-soft); border: 1px solid var(--blue-line); padding: 5px 12px; border-radius: 999px; white-space: nowrap; }
.tb-label { display: inline; }
@media (max-width: 1100px) {
  .review-hint { display: none; }
}
@media (max-width: 900px) {
  .tb-label { display: none; }
  .review-title { max-width: 160px; }
}
</style>

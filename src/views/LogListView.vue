<template>
  <div>
    <header class="topbar">
      <router-link to="/logs" class="brand">
        <span class="brand-mark"><Icon name="leaf" :size="21" /></span>
        <span>野考日志<small>FIELD LOG · 野外考察日志</small></span>
      </router-link>
      <span class="topbar-spacer"></span>
      <div class="user-chip">
        <span class="avatar" :style="{ background: user.color }">{{ user.name.slice(0, 1) }}</span>
        <span class="meta">
          <b>{{ user.name }}</b>
          <span>{{ user.role === 'teacher' ? '带队老师' : '考察队员' }}</span>
        </span>
      </div>
      <button class="btn btn-ghost btn-sm" @click="onLogout"><Icon name="logout" :size="15" /> 退出</button>
    </header>

    <main class="page">
      <div class="page-head">
        <div>
          <h1>考察日志工作台</h1>
          <div class="desc">{{ user.role === 'teacher' ? '审阅队员提交的日志，逐块发表批注（正文不可修改）' : '撰写野外考察日志，支持物种卡片、坐标、照片与样方表格' }}</div>
        </div>
        <div class="stat-row">
          <div class="stat-chip"><div class="n">{{ logs.length }}</div><div class="l">全部日志</div></div>
          <div class="stat-chip amber"><div class="n">{{ counts.draft }}</div><div class="l">草稿</div></div>
          <div class="stat-chip green"><div class="n">{{ counts.submitted }}</div><div class="l">已提交</div></div>
          <div class="stat-chip blue"><div class="n">{{ totalAnnotations }}</div><div class="l">批注总数</div></div>
        </div>
        <button v-if="isMember" class="btn btn-primary" style="margin-left:6px" :disabled="creating" @click="createLog">
          <Icon name="plus" :size="17" /> {{ creating ? '创建中…' : '新建日志' }}
        </button>
      </div>

      <div class="filter-bar">
        <div class="tabs">
          <button v-for="t in tabs" :key="t.key" class="tab" :class="{ active: filter === t.key }" @click="filter = t.key">
            {{ t.label }} <span style="opacity:.65">{{ t.count }}</span>
          </button>
        </div>
        <div class="search-box">
          <Icon name="search" :size="16" />
          <input v-model="keyword" class="fl-input" placeholder="搜索标题 / 记录人…" />
        </div>
        <button class="btn btn-ghost btn-sm" @click="load"><Icon name="redo" :size="14" /> 刷新</button>
      </div>

      <div v-if="loading" class="empty-state"><p>加载日志中…</p></div>
      <div v-else-if="!filtered.length" class="empty-state">
        <div class="ico"><Icon name="file" :size="34" /></div>
        <h3>{{ keyword || filter !== 'all' ? '没有符合条件的日志' : '还没有考察日志' }}</h3>
        <p>{{ isMember ? '点击右上角「新建日志」开始第一次野外记录' : '队员提交日志后会出现在这里' }}</p>
        <button v-if="isMember && !keyword && filter === 'all'" class="btn btn-primary" style="margin-top:16px" @click="createLog">
          <Icon name="plus" :size="16" /> 新建日志
        </button>
      </div>

      <div v-else class="log-grid">
        <article v-for="log in filtered" :key="log.id" class="log-card" @click="openLog(log)">
          <div class="lc-top">
            <span class="pill" :class="log.status === 'submitted' ? 'pill-submitted' : 'pill-draft'">
              {{ log.status === 'submitted' ? '已提交' : '草稿' }}
            </span>
            <span v-if="log.annotationCount" class="block-tag has-ann">
              <Icon name="comment" :size="13" /> {{ log.annotationCount }} 条批注
            </span>
            <span style="flex:1"></span>
            <button
              v-if="isMember"
              class="btn-icon btn-ghost"
              title="删除日志"
              @click.stop="removeLog(log)"
            ><Icon name="trash" :size="16" /></button>
          </div>

          <h3>{{ log.title }}</h3>

          <div class="lc-blocks">
            <span v-for="tag in blockTags(log)" :key="tag.key" class="block-tag">
              <Icon :name="tag.icon" :size="13" /> {{ tag.label }} ×{{ tag.n }}
            </span>
            <span v-if="!blockTags(log).length" class="block-tag"><Icon name="paragraph" :size="13" /> 正文</span>
          </div>

          <div class="lc-meta">
            <span class="avatar avatar-sm" :style="{ background: log.authorColor || '#2f7d5b' }">{{ (log.authorName || '?').slice(0, 1) }}</span>
            {{ log.authorName }} · 更新于 {{ formatTime(log.updatedAt) }}
          </div>

          <div class="lc-actions">
            <button v-if="isMember" class="btn" :class="log.status === 'submitted' ? 'btn-teacher' : 'btn-primary'" @click.stop="openLog(log)">
              <Icon :name="log.status === 'submitted' ? 'comment' : 'edit'" :size="15" />
              {{ log.status === 'submitted' ? '查看 / 撤回' : '继续编辑' }}
            </button>
            <button v-else class="btn btn-teacher" @click.stop="openLog(log)">
              <Icon name="comment" :size="15" /> 审阅批注{{ log.annotationCount ? `（${log.annotationCount}）` : '' }}
            </button>
          </div>
        </article>
      </div>
    </main>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import { api } from '../core/api.js'
import { auth, logout, isMember } from '../core/auth.js'
import { toast } from '../core/toast.js'

const router = useRouter()
const user = auth.user
const logs = ref([])
const loading = ref(true)
const creating = ref(false)
const filter = ref('all')
const keyword = ref('')

const BLOCK_META = [
  { key: 'speciesCard', label: '物种卡片', icon: 'species' },
  { key: 'coordBlock', label: '坐标点位', icon: 'coord' },
  { key: 'photoGroup', label: '照片组', icon: 'photo' },
  { key: 'quadratTable', label: '样方表', icon: 'table' },
  { key: 'gridTable', label: '表格', icon: 'grid' },
]

const counts = computed(() => ({
  draft: logs.value.filter((l) => l.status === 'draft').length,
  submitted: logs.value.filter((l) => l.status === 'submitted').length,
}))
const totalAnnotations = computed(() => logs.value.reduce((s, l) => s + (l.annotationCount || 0), 0))
const tabs = computed(() => [
  { key: 'all', label: '全部', count: logs.value.length },
  { key: 'draft', label: '草稿', count: counts.value.draft },
  { key: 'submitted', label: '已提交', count: counts.value.submitted },
])
const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return logs.value.filter((l) => {
    if (filter.value !== 'all' && l.status !== filter.value) return false
    if (kw && !(`${l.title} ${l.authorName}`.toLowerCase().includes(kw))) return false
    return true
  })
})

function blockTags(log) {
  const s = log.summary
  if (!s) return []
  return BLOCK_META.filter((m) => s[m.key] > 0).map((m) => ({ ...m, n: s[m.key] }))
}

function formatTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

async function load() {
  loading.value = true
  try {
    logs.value = await api.listLogs()
  } catch (e) {
    toast(`加载日志失败：${e.message}`, 'error', 5000)
  } finally {
    loading.value = false
  }
}

async function createLog() {
  creating.value = true
  try {
    const log = await api.createLog('未命名考察日志')
    toast('已创建草稿，开始记录吧', 'success')
    router.push({ name: 'editor', params: { id: log.id } })
  } catch (e) {
    toast(`创建失败：${e.message}`, 'error', 5000)
    creating.value = false
  }
}

function openLog(log) {
  router.push({ name: user.role === 'teacher' ? 'review' : 'editor', params: { id: log.id } })
}

async function removeLog(log) {
  if (!window.confirm(`确定删除日志《${log.title}》吗？其批注与正文将一并删除，且不可恢复。`)) return
  try {
    await api.deleteLog(log.id)
    logs.value = logs.value.filter((l) => l.id !== log.id)
    toast('日志已删除', 'success')
  } catch (e) {
    toast(`删除失败：${e.message}`, 'error', 5000)
  }
}

function onLogout() {
  logout()
  router.push({ name: 'login' })
}

onMounted(load)
</script>

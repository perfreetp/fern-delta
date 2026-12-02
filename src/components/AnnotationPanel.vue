<template>
  <aside class="ann-panel">
    <div class="ann-panel-head">
      <h3><Icon name="comment" :size="18" style="color:var(--blue)" /> 批注列表
        <span class="pill pill-teacher" style="margin-left:2px">{{ annotations.length }}</span>
      </h3>
      <p>{{ canAnnotate ? '点击任意批注可定位到对应块；批注锚定具体块并记录批注人与时间' : '老师的审阅批注，点击可定位到对应块' }}</p>
    </div>
    <div class="ann-panel-list">
      <div v-if="!annotations.length" class="empty-state" style="padding:48px 16px">
        <div class="ico"><Icon name="comment" :size="30" /></div>
        <h3 style="font-size:15px">暂无批注</h3>
        <p style="font-size:13px;margin:6px 0 0">{{ canAnnotate ? '在任意块的工具条或卡片底部发表批注' : '老师审阅后批注会出现在这里' }}</p>
      </div>
      <div
        v-for="a in sorted"
        :key="a.id"
        class="ann-card"
        :class="{ flash: flashId === a.id }"
        @click="$emit('locate', a)"
      >
        <button
          v-if="canDelete && a.authorId === currentUserId"
          class="btn-icon btn-ghost ann-del"
          title="删除批注"
          @click.stop="$emit('delete', a.id)"
        ><Icon name="trash" :size="14" /></button>
        <span class="ann-loc">{{ blockLabel(a.blockId) }}</span>
        <div style="display:flex;gap:8px;align-items:flex-start">
          <span class="avatar avatar-sm" :style="{ background: a.authorColor || '#3b6fd4' }">{{ (a.authorName || '?').slice(0, 1) }}</span>
          <div style="min-width:0;flex:1">
            <div class="ann-head" style="margin-bottom:2px">
              <b style="font-size:13px;color:var(--blue-deep)">{{ a.authorName }}</b>
              <span class="ann-role-tag">{{ a.authorRole === 'teacher' ? '带队老师' : '队员' }}</span>
              <span class="ann-time">{{ formatTime(a.createdAt) }}</span>
            </div>
            <div class="ann-text" style="font-size:13.5px">{{ a.text }}</div>
          </div>
        </div>
        <div v-if="excerpt(a.blockId)" class="ann-excerpt">{{ excerpt(a.blockId) }}</div>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { computed } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  annotations: { type: Array, default: () => [] },
  doc: { type: Object, default: null },
  canAnnotate: { type: Boolean, default: false },
  canDelete: { type: Boolean, default: false },
  currentUserId: { type: String, default: '' },
  flashId: { type: String, default: '' },
})
defineEmits(['locate', 'delete'])

const sorted = computed(() => [...props.annotations].sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0)))

const TYPE_LABEL = {
  speciesCard: '物种卡片', coordBlock: '坐标点位', photoGroup: '照片组',
  quadratTable: '样方统计表', gridTable: '表格', paragraph: '正文段落',
  heading: '标题', bulletList: '无序列表', orderedList: '有序列表',
}

function findBlock(blockId) {
  return props.doc?.content?.find((n) => n.attrs?.blockId === blockId) || null
}

function blockLabel(blockId) {
  const n = findBlock(blockId)
  if (!n) return '未知块（可能已删除）'
  const label = TYPE_LABEL[n.type] || n.type
  if (n.type === 'speciesCard' && n.attrs?.nameCn) return `物种卡片 · ${n.attrs.nameCn}`
  if (n.type === 'coordBlock') return '坐标点位'
  if (n.type === 'quadratTable' && n.attrs?.title) return `样方统计表 · ${n.attrs.title}`
  if (n.type === 'heading' && textOf(n)) return `标题 · ${textOf(n).slice(0, 18)}`
  if ((n.type === 'paragraph') && textOf(n)) return `正文 · ${textOf(n).slice(0, 18)}`
  return label
}

function excerpt(blockId) {
  const n = findBlock(blockId)
  if (!n) return ''
  if (n.type === 'speciesCard') return `${n.attrs.nameCn || '未选择物种'} ${n.attrs.nameLatin || ''} × ${n.attrs.count ?? 0}${n.attrs.unit || ''}`
  if (n.type === 'coordBlock') return n.attrs.lat != null ? `(${n.attrs.lat}, ${n.attrs.lng}) 海拔 ${n.attrs.altitude ?? '—'}m` : '坐标未填写'
  if (n.type === 'photoGroup') return `${(n.attrs.photos || []).length} 张照片`
  if (n.type === 'quadratTable' || n.type === 'gridTable') return `${(n.attrs.rows || []).length} 行表格`
  return textOf(n).slice(0, 60)
}

function textOf(node) {
  if (!node) return ''
  if (node.type === 'listItem') return (node.content || []).map(textOf).join(' ')
  if (Array.isArray(node.content)) {
    return node.content.map((c) => (c.type === 'text' ? c.text : textOf(c))).join('')
  }
  return ''
}

function formatTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
</script>

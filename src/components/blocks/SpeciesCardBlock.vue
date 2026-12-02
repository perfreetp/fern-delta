<template>
  <div class="species-card-block">
    <div class="sp-main">
      <div class="sp-icon-tile" :style="{ background: categoryColor + '1a', color: categoryColor }">
        <Icon name="species" :size="26" />
      </div>
      <div class="sp-info">
        <div class="species-picker">
          <button type="button" class="sp-select-btn" :disabled="readonly" @click="toggleDropdown">
            <template v-if="blockAttrs.nameCn">
              <span style="min-width:0;flex:1">
                <span class="sp-selected-cn">
                  {{ blockAttrs.nameCn }}
                  <span class="sp-cat-chip" v-if="blockAttrs.category">{{ blockAttrs.category }}</span>
                </span>
                <span class="sp-selected-latin" v-if="blockAttrs.nameLatin">{{ blockAttrs.nameLatin }}</span>
              </span>
            </template>
            <span v-else style="flex:1;color:var(--ink-faint)">选择物种（支持拼音首字母，如 wzk? 试试 mq / btb）…</span>
            <Icon name="chevron-down" :size="16" style="color:var(--ink-faint);flex:none" />
          </button>

          <div v-if="dropdownOpen && !readonly" class="sp-search-dropdown" @mousedown.stop>
            <div style="position:relative;margin-bottom:6px">
              <Icon name="search" :size="15" style="position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--ink-faint)" />
              <input
                ref="searchRef"
                v-model="query"
                class="fl-input"
                style="padding-left:32px"
                placeholder="输入中文名 / 学名 / 拼音首字母（mq、btb）"
                @keydown.down.prevent="moveActive(1)"
                @keydown.up.prevent="moveActive(-1)"
                @keydown.enter.prevent="chooseActive"
                @keydown.esc="dropdownOpen = false"
              />
            </div>
            <div class="sp-option-list">
              <button
                v-for="(sp, i) in filtered"
                :key="sp.id"
                type="button"
                class="sp-option"
                :class="{ active: i === activeIndex }"
                @mouseenter="activeIndex = i"
                @click="choose(sp)"
              >
                <span style="min-width:0">
                  <span class="sp-cn">{{ sp.nameCn }}</span>
                  <span class="sp-latin">　{{ sp.nameLatin }}</span>
                </span>
                <span class="sp-cat">{{ sp.category }} · {{ sp.initials }}</span>
              </button>
              <div v-if="!filtered.length" class="sp-empty">没有匹配物种，可直接在下方填写自定义名称</div>
            </div>
          </div>
        </div>

        <div class="sp-fields">
          <label class="sp-field">
            <span>中文名</span>
            <input v-model="cnLocal" class="fl-input" :disabled="readonly" placeholder="如：白头鹎" @change="commitText('nameCn', cnLocal)" />
          </label>
          <label class="sp-field sp-field-latin">
            <span>学名（拉丁名）</span>
            <input v-model="latinLocal" class="fl-input sp-latin-input" :disabled="readonly" placeholder="如：Pycnonotus sinensis" @change="commitText('nameLatin', latinLocal)" />
          </label>
        </div>
      </div>
    </div>

    <div class="sp-count-row">
      <div class="count-stepper">
        <button type="button" :disabled="readonly" @click="bump(-1)" title="减少">−</button>
        <input
          ref="countRef"
          v-model="countLocal"
          type="text"
          inputmode="numeric"
          :disabled="readonly"
          @input="onCountInput"
          @blur="commitCount"
          @keydown.enter="commitCount"
        />
        <button type="button" :disabled="readonly" @click="bump(1)" title="增加">+</button>
      </div>
      <input v-model="unitLocal" class="fl-input sp-unit" :disabled="readonly" aria-label="数量单位" @change="commitText('unit', unitLocal)" />
      <span class="sp-count-hint">数量</span>
      <input
        v-model="remarkLocal"
        class="fl-input sp-remark"
        :disabled="readonly"
        placeholder="行为 / 生境 / 备注（可选）"
        @change="commitText('remark', remarkLocal)"
      />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import Icon from '../Icon.vue'
import { loadSpecies } from '../../core/speciesCatalog.js'
import { speciesMatches } from '../../core/slashCommands.js'

const props = defineProps({
  blockAttrs: { type: Object, required: true },
  readonly: { type: Boolean, default: false },
  blockId: { type: String, required: true },
  controller: { type: Object, required: true },
})

const catalog = ref([])
const dropdownOpen = ref(false)
const query = ref('')
const activeIndex = ref(0)
const searchRef = ref(null)
const countRef = ref(null)

const cnLocal = ref(props.blockAttrs.nameCn || '')
const latinLocal = ref(props.blockAttrs.nameLatin || '')
const unitLocal = ref(props.blockAttrs.unit || '只')
const remarkLocal = ref(props.blockAttrs.remark || '')
const countLocal = ref(String(props.blockAttrs.count ?? 1))

onMounted(async () => {
  try { catalog.value = await loadSpecies() } catch { catalog.value = [] }
  document.addEventListener('mousedown', onDocMouseDown, true)
})
onBeforeUnmount(() => document.removeEventListener('mousedown', onDocMouseDown, true))

function onDocMouseDown(e) {
  if (!dropdownOpen.value) return
  if (e.target.closest('.species-picker')) return
  dropdownOpen.value = false
}

watch(() => props.blockAttrs.nameCn, (v) => { if (document.activeElement !== cnLocal.value && cnLocal.value !== v) cnLocal.value = v || '' })
watch(() => props.blockAttrs.nameLatin, (v) => { latinLocal.value = v || '' })
watch(() => props.blockAttrs.unit, (v) => { unitLocal.value = v || '只' })
watch(() => props.blockAttrs.remark, (v) => { remarkLocal.value = v || '' })
watch(() => props.blockAttrs.count, (v) => {
  if (document.activeElement !== countRef.value) countLocal.value = String(v ?? 0)
})

const filtered = computed(() => {
  const q = query.value.trim()
  const list = q ? catalog.value.filter((s) => speciesMatches(s, q)).slice(0, 30) : catalog.value.slice(0, 30)
  return list
})
watch(query, () => { activeIndex.value = 0 })

const categoryColor = computed(() => {
  const map = { 鸟类: '#2f7d5b', 植物: '#3e8e41', 昆虫: '#d08a2c', 两栖爬行: '#0e8a8a', 兽类: '#8a5a3b' }
  return map[props.blockAttrs.category] || '#2f7d5b'
})

async function toggleDropdown() {
  if (props.readonly) return
  dropdownOpen.value = !dropdownOpen.value
  if (dropdownOpen.value) {
    query.value = ''
    activeIndex.value = 0
    if (!catalog.value.length) { try { catalog.value = await loadSpecies() } catch { /* ignore */ } }
    await nextTick()
    searchRef.value?.focus()
  }
}

function moveActive(d) {
  const n = filtered.value.length
  if (!n) return
  activeIndex.value = (activeIndex.value + d + n) % n
}
function chooseActive() {
  const sp = filtered.value[activeIndex.value]
  if (sp) choose(sp)
}

function patch(patchObj, discrete = false) {
  props.controller.patchAttrs(props.blockId, patchObj, { discrete })
}

function choose(sp) {
  cnLocal.value = sp.nameCn
  latinLocal.value = sp.nameLatin
  unitLocal.value = sp.unit || '只'
  patch({
    speciesId: sp.id, nameCn: sp.nameCn, nameLatin: sp.nameLatin,
    category: sp.category, unit: sp.unit || '只',
  }, true)
  dropdownOpen.value = false
}

function commitText(key, value) {
  patch({ [key]: value })
}

function bump(d) {
  const cur = parseInt(countLocal.value, 10)
  const next = Math.max(0, Math.min(9999, (isNaN(cur) ? props.blockAttrs.count || 0 : cur) + d))
  countLocal.value = String(next)
  patch({ count: next }, true)
}

function onCountInput(e) {
  const v = e.target.value.replace(/[^\d]/g, '')
  countLocal.value = v
  const n = v === '' ? 0 : Math.max(0, Math.min(9999, parseInt(v, 10)))
  patch({ count: n })
}
function commitCount() {
  const n = countLocal.value === '' ? 0 : Math.max(0, Math.min(9999, parseInt(countLocal.value, 10) || 0))
  countLocal.value = String(n)
  patch({ count: n })
}
</script>

<style scoped>
.species-card-block { display: flex; flex-direction: column; gap: 12px; }
.sp-main { display: flex; gap: 14px; }
.sp-icon-tile { width: 52px; height: 52px; border-radius: 13px; flex: none; display: flex; align-items: center; justify-content: center; border: 1px solid currentColor; }
.sp-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 9px; }
.sp-selected-cn { font-size: 17px; font-weight: 800; display: inline-flex; align-items: center; gap: 8px; }
.sp-cat-chip { font-size: 11px; font-weight: 700; color: var(--green-deep); background: var(--green-soft); border: 1px solid var(--green-line); border-radius: 5px; padding: 1px 7px; }
.sp-selected-latin { display: block; font-style: italic; font-size: 13px; color: var(--ink-faint); }
.sp-fields { display: grid; grid-template-columns: 150px 1fr; gap: 9px; }
.sp-field { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; font-weight: 700; color: var(--ink-faint); }
.sp-latin-input { font-style: italic; }
.sp-count-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.sp-unit { width: 76px; }
.sp-count-hint { font-size: 13px; font-weight: 700; color: var(--ink-soft); }
.sp-remark { flex: 1; min-width: 200px; }
.sp-option-list { max-height: 220px; overflow-y: auto; }
.sp-empty { padding: 18px 10px; text-align: center; color: var(--ink-faint); font-size: 13px; }
@media (max-width: 640px) {
  .sp-fields { grid-template-columns: 1fr; }
}
</style>

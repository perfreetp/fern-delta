<template>
  <div class="data-table-editor">
    <input
      v-if="kind === 'quadrat'"
      :value="blockAttrs.title"
      class="fl-input table-title-input"
      :disabled="readonly"
      placeholder="样方标题，如：芦苇荡样方 Q1 统计"
      @change="patch({ title: $event.target.value })"
    />
    <div class="data-table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th v-for="(col, c) in headColumns" :key="'h' + c" style="min-width:110px">
              <TableCell :value="col" :disabled="readonly" placeholder="列名" @commit="(v) => renameColumn(c, v)" />
              <button
                v-if="!readonly && headColumns.length > 1"
                class="col-del"
                title="删除此列"
                @click="deleteColumn(c)"
              ><Icon name="close" :size="11" /></button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, r) in bodyRows" :key="'r' + r">
            <td v-for="(header, c) in headColumns" :key="'c' + c">
              <TableCell
                :value="row[c] ?? ''"
                :disabled="readonly"
                :placeholder="c === 0 ? '编号' : ''"
                @commit="(v) => setBodyCell(r, c, v)"
              />
              <button
                v-if="!readonly && bodyRows.length > 1"
                class="row-del"
                title="删除此行"
                @click="deleteBodyRow(r)"
              ><Icon name="close" :size="11" /></button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="table-toolbar" v-if="!readonly">
      <button class="btn btn-sm" @click="addRow"><Icon name="plus" :size="14" /> 添加行</button>
      <button class="btn btn-sm" @click="addColumn"><Icon name="plus" :size="14" /> 添加列</button>
      <span style="font-size:12px;color:var(--ink-faint)">单元格编辑后点击别处或按 Enter 保存；表格随日志结构化存储</span>
    </div>

    <div class="stat-chips" v-if="kind === 'quadrat' && stats">
      <span class="stat-chip-mini">记录物种 {{ stats.speciesCount }} 种</span>
      <span class="stat-chip-mini">个体总数 {{ stats.total }}（{{ countHeader || '个体数' }}列求和）</span>
      <span class="stat-chip-mini" v-if="stats.coverAvg != null">平均盖度 {{ stats.coverAvg }}%</span>
      <span class="stat-chip-mini">样方行 {{ bodyRows.length }} 行 × {{ headColumns.length }} 列</span>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import Icon from '../Icon.vue'
import TableCell from './TableCell.vue'

const props = defineProps({
  blockAttrs: { type: Object, required: true },
  readonly: { type: Boolean, default: false },
  blockId: { type: String, required: true },
  controller: { type: Object, required: true },
  kind: { type: String, default: 'grid' }, // quadrat | grid
})

const allRows = computed(() => props.blockAttrs.rows || [])

// 样方表：columns 是独立表头数组，rows 全部是数据行
// 通用表：rows[0] 是表头，其余是数据行
const headColumns = computed(() => {
  if (props.kind === 'quadrat') return props.blockAttrs.columns || []
  return allRows.value[0] || []
})
const bodyRows = computed(() => {
  if (props.kind === 'quadrat') return allRows.value
  return allRows.value.slice(1)
})

function patch(p, discrete = false) {
  props.controller.patchAttrs(props.blockId, p, { discrete })
}

// 把“视图中的数据行号”映射回 attrs.rows 的真实下标
function rowIndexInAttrs(bodyR) {
  return props.kind === 'quadrat' ? bodyR : bodyR + 1
}

function setBodyCell(bodyR, c, v) {
  const ri = rowIndexInAttrs(bodyR)
  const next = allRows.value.map((row, i) => (i === ri ? row.map((cell, ci) => (ci === c ? v : cell)) : [...row]))
  patch({ rows: next })
}

function renameColumn(c, v) {
  if (props.kind === 'quadrat') {
    patch({ columns: headColumns.value.map((col, ci) => (ci === c ? v : col)) })
  } else {
    // 通用表：列名写回首行
    const next = allRows.value.map((row, i) => (i === 0 ? row.map((cell, ci) => (ci === c ? v : cell)) : [...row]))
    patch({ rows: next })
  }
}

function addRow() {
  const width = headColumns.value.length || 2
  const empty = Array.from({ length: width }, () => '')
  patch({ rows: [...allRows.value, empty] }, true)
}

function addColumn() {
  if (props.kind === 'quadrat') {
    patch({
      columns: [...headColumns.value, `列${headColumns.value.length + 1}`],
      rows: allRows.value.map((r) => [...r, '']),
    }, true)
  } else {
    patch({ rows: allRows.value.map((r) => [...r, '']) }, true)
  }
}

function deleteBodyRow(bodyR) {
  if (bodyRows.value.length <= 1) return
  const ri = rowIndexInAttrs(bodyR)
  patch({ rows: allRows.value.filter((_, i) => i !== ri) }, true)
}

function deleteColumn(c) {
  if (headColumns.value.length <= 1) return
  if (props.kind === 'quadrat') {
    patch({
      columns: headColumns.value.filter((_, ci) => ci !== c),
      rows: allRows.value.map((r) => r.filter((_, ci) => ci !== c)),
    }, true)
  } else {
    patch({ rows: allRows.value.map((r) => r.filter((_, ci) => ci !== c)) }, true)
  }
}

const countHeader = computed(() => headColumns.value.find((c) => /个体数|数量|计数/.test(c)))
const speciesHeader = computed(() => headColumns.value.find((c) => c.trim() === '物种') || headColumns.value.find((c) => c.includes('物种')))
const coverHeader = computed(() => headColumns.value.find((c) => c.includes('盖度')))

const stats = computed(() => {
  if (props.kind !== 'quadrat') return null
  const ci = headColumns.value.indexOf(countHeader.value)
  const si = headColumns.value.indexOf(speciesHeader.value)
  const ki = headColumns.value.indexOf(coverHeader.value)
  let total = 0
  const speciesSet = new Set()
  const covers = []
  for (const r of bodyRows.value) {
    if (ci >= 0) {
      const n = Number.parseFloat(String(r[ci] ?? '').replace(/[^\d.]/g, ''))
      if (Number.isFinite(n)) total += n
    }
    if (si >= 0) {
      const name = String(r[si] ?? '').trim()
      if (name) speciesSet.add(name)
    }
    if (ki >= 0) {
      const n = Number.parseFloat(String(r[ki] ?? '').replace(/[^\d.]/g, ''))
      if (Number.isFinite(n)) covers.push(n)
    }
  }
  return {
    total,
    speciesCount: speciesSet.size,
    coverAvg: covers.length ? Math.round((covers.reduce((a, b) => a + b, 0) / covers.length) * 10) / 10 : null,
  }
})
</script>

<style scoped>
.table-title-input { font-weight: 800; font-size: 14.5px; margin-bottom: 10px; border-style: dashed; }
</style>

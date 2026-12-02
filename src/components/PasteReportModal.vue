<template>
  <div class="modal-overlay" @mousedown.self="$emit('close')">
    <div class="modal" role="dialog" aria-label="粘贴清洗报告">
      <div class="modal-head">
        <span style="width:34px;height:34px;border-radius:9px;background:var(--green-soft);color:var(--green-deep);display:inline-flex;align-items:center;justify-content:center">
          <Icon name="check-circle" :size="20" />
        </span>
        <h3>粘贴内容清洗报告</h3>
        <button class="btn-icon btn-ghost" @click="$emit('close')"><Icon name="close" :size="18" /></button>
      </div>
      <div class="modal-body">
        <div class="report-stat-grid">
          <div class="report-stat"><b>{{ s.stylesStripped + s.attrsStripped }}</b><span>样式/属性清除</span></div>
          <div class="report-stat"><b>{{ s.fontTagsUnwrapped }}</b><span>字体标签解包</span></div>
          <div class="report-stat"><b>{{ s.emptyParasRemoved }}</b><span>空段落移除</span></div>
          <div class="report-stat"><b>{{ s.tablesRestored }}</b><span>表格还原</span></div>
          <div class="report-stat"><b>{{ s.listsRestored }}</b><span>列表还原</span></div>
          <div class="report-stat"><b>{{ s.imagesLocalized }}/{{ s.imagesTotal }}</b><span>图片本地化</span></div>
        </div>

        <div class="report-warnings" v-if="report.warnings.length">
          <div v-for="(w, i) in report.warnings" :key="i" class="report-warn-item" :class="w.level">
            <span class="rw-ico">
              <Icon v-if="w.level === 'error'" name="alert" :size="17" />
              <Icon v-else-if="w.level === 'warn'" name="alert-triangle" :size="17" />
              <Icon v-else name="info" :size="17" />
            </span>
            <span>{{ w.message }}</span>
          </div>
        </div>
        <div v-else style="color:var(--ink-faint);font-size:13.5px;text-align:center;padding:10px">
          未发现需要提示的问题，内容已按结构化块插入。
        </div>
        <p style="margin:14px 0 0;font-size:12.5px;color:var(--ink-faint);line-height:1.7">
          清洗规则：移除所有内联 style、class 与表现属性；解包 font/span 等残留字体标签；删除空段落与脚本；
          表格还原为可编辑表格块；图片按文档顺序上传为本地附件并归入照片组。任何无法处理的内容都会在上方明确提示，不会静默丢弃。
        </p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-primary" @click="$emit('close')">知道了</button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({ report: { type: Object, required: true } })
defineEmits(['close'])
const s = computed(() => props.report.stats || {})
</script>

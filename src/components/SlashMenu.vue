<template>
  <div v-if="state.open" class="slash-menu" :style="{ top: state.top + 'px', left: state.left + 'px' }" @mousedown.prevent>
    <div class="slash-head">
      <span>插入块</span>
      <span>拼音首字母过滤 · 如 wzkp / zbdw / zpz</span>
    </div>
    <div class="slash-list">
      <button
        v-for="(cmd, i) in state.items"
        :key="cmd.id"
        class="slash-item"
        :class="{ active: i === state.index }"
        @mouseenter="state.index = i"
        @click="core.chooseSlashCommand(cmd)"
      >
        <span class="si-icon"><Icon :name="cmd.icon" :size="19" /></span>
        <span class="si-text">
          <b>{{ cmd.title }}</b>
          <span>{{ cmd.desc }}</span>
        </span>
        <span class="si-key">{{ cmd.initials }}</span>
      </button>
      <div v-if="!state.items.length" class="slash-empty">
        没有匹配「{{ state.query }}」的块类型<br />试试中文名称或拼音首字母
      </div>
    </div>
    <div class="slash-foot">
      <kbd class="kbd">↑</kbd> <kbd class="kbd">↓</kbd> 选择　<kbd class="kbd">Enter</kbd> 插入　<kbd class="kbd">Esc</kbd> 关闭
    </div>
  </div>
</template>

<script setup>
import Icon from './Icon.vue'

defineProps({
  state: { type: Object, required: true },
  core: { type: Object, required: true },
})
</script>

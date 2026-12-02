<template>
  <svg
    :width="size" :height="size" viewBox="0 0 24 24"
    :fill="filled ? 'currentColor' : 'none'"
    :stroke="filled ? 'none' : 'currentColor'"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true"
  >
    <template v-for="(d, i) in paths" :key="i">
      <path v-if="d.type === 'path'" :d="d.d" :fill="d.fill ? 'currentColor' : undefined" :stroke="d.fill ? 'none' : undefined" />
      <circle v-else-if="d.type === 'circle'" :cx="d.cx" :cy="d.cy" :r="d.r" :fill="d.fill ? 'currentColor' : undefined" :stroke="d.fill ? 'none' : undefined" />
      <rect v-else-if="d.type === 'rect'" :x="d.x" :y="d.y" :width="d.w" :height="d.h" :rx="d.rx" />
      <line v-else-if="d.type === 'line'" :x1="d.x1" :y1="d.y1" :x2="d.x2" :y2="d.y2" />
      <polyline v-else-if="d.type === 'polyline'" :points="d.points" />
      <polygon v-else-if="d.type === 'polygon'" :points="d.points" />
    </template>
  </svg>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 18 },
  filled: { type: Boolean, default: false },
})

// 24x24 图标库（描边风格为主，部分填充）
const ICONS = {
  leaf: [{ type: 'path', d: 'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z' }, { type: 'path', d: 'M2 21c0-3 1.85-5.36 5.08-6' }],
  compass: [{ type: 'circle', cx: 12, cy: 12, r: 10 }, { type: 'polygon', points: '16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76' }],
  paragraph: [{ type: 'line', x1: 4, y1: 6, x2: 20, y2: 6 }, { type: 'line', x1: 4, y1: 12, x2: 20, y2: 12 }, { type: 'line', x1: 4, y1: 18, x2: 14, y2: 18 }],
  heading: [{ type: 'path', d: 'M6 4v16' }, { type: 'path', d: 'M18 4v16' }, { type: 'path', d: 'M6 12h12' }],
  list: [{ type: 'line', x1: 9, y1: 6, x2: 20, y2: 6 }, { type: 'line', x1: 9, y1: 12, x2: 20, y2: 12 }, { type: 'line', x1: 9, y1: 18, x2: 20, y2: 18 }, { type: 'circle', cx: 4.5, cy: 6, r: 1.2, fill: true }, { type: 'circle', cx: 4.5, cy: 12, r: 1.2, fill: true }, { type: 'circle', cx: 4.5, cy: 18, r: 1.2, fill: true }],
  ordered: [{ type: 'line', x1: 10, y1: 6, x2: 20, y2: 6 }, { type: 'line', x1: 10, y1: 12, x2: 20, y2: 12 }, { type: 'line', x1: 10, y1: 18, x2: 20, y2: 18 }, { type: 'path', d: 'M4 5h1.5v4' }, { type: 'path', d: 'M4 13c.8 0 1.5.6 1.5 1.4S4.8 16 4 16c.9 0 1.6.7 1.6 1.5S4.9 19 4 19' }],
  species: [
    { type: 'circle', cx: 6.5, cy: 10.5, r: 2.2 }, { type: 'circle', cx: 17.5, cy: 10.5, r: 2.2 },
    { type: 'circle', cx: 10.5, cy: 5.5, r: 2.2 }, { type: 'circle', cx: 13.5, cy: 5.5, r: 2.2 },
    { type: 'path', d: 'M12 12.5c-3.2 0-6 2.4-6 5 0 1.4 1.1 2.5 2.5 2.5h7c1.4 0 2.5-1.1 2.5-2.5 0-2.6-2.8-5-6-5Z', fill: true },
  ],
  coord: [{ type: 'path', d: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z' }, { type: 'circle', cx: 12, cy: 10, r: 2.6 }],
  photo: [{ type: 'rect', x: 3, y: 5, width: 18, height: 14, rx: 2 }, { type: 'circle', cx: 8.5, cy: 10, r: 1.6 }, { type: 'path', d: 'm21 15-5-5L5 19' }],
  table: [{ type: 'rect', x: 3, y: 4, width: 18, height: 16, rx: 2 }, { type: 'line', x1: 3, y1: 9.5, x2: 21, y2: 9.5 }, { type: 'line', x1: 3, y1: 15, x2: 21, y2: 15 }, { type: 'line', x1: 10, y1: 4, x2: 10, y2: 20 }, { type: 'line', x1: 16, y1: 4, x2: 16, y2: 20 }],
  grid: [{ type: 'rect', x: 3, y: 3, width: 7, height: 7, rx: 1.5 }, { type: 'rect', x: 14, y: 3, width: 7, height: 7, rx: 1.5 }, { type: 'rect', x: 3, y: 14, width: 7, height: 7, rx: 1.5 }, { type: 'rect', x: 14, y: 14, width: 7, height: 7, rx: 1.5 }],
  'arrow-up': [{ type: 'line', x1: 12, y1: 19, x2: 12, y2: 5 }, { type: 'polyline', points: '6 11 12 5 18 11' }],
  'arrow-down': [{ type: 'line', x1: 12, y1: 5, x2: 12, y2: 19 }, { type: 'polyline', points: '6 13 12 19 18 13' }],
  copy: [{ type: 'rect', x: 9, y: 9, width: 12, height: 12, rx: 2 }, { type: 'path', d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }],
  duplicate: [{ type: 'rect', x: 8, y: 8, width: 13, height: 13, rx: 2 }, { type: 'path', d: 'M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2' }],
  trash: [{ type: 'polyline', points: '3 6 5 6 21 6' }, { type: 'path', d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }, { type: 'line', x1: 10, y1: 11, x2: 10, y2: 17 }, { type: 'line', x1: 14, y1: 11, x2: 14, y2: 17 }],
  comment: [{ type: 'path', d: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z' }],
  close: [{ type: 'line', x1: 18, y1: 6, x2: 6, y2: 18 }, { type: 'line', x1: 6, y1: 6, x2: 18, y2: 18 }],
  search: [{ type: 'circle', cx: 11, cy: 11, r: 7 }, { type: 'line', x1: 21, y1: 21, x2: 16.65, y2: 16.65 }],
  plus: [{ type: 'line', x1: 12, y1: 5, x2: 12, y2: 19 }, { type: 'line', x1: 5, y1: 12, x2: 19, y2: 12 }],
  back: [{ type: 'line', x1: 19, y1: 12, x2: 5, y2: 12 }, { type: 'polyline', points: '12 19 5 12 12 5' }],
  download: [{ type: 'path', d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }, { type: 'polyline', points: '7 10 12 15 17 10' }, { type: 'line', x1: 12, y1: 15, x2: 12, y2: 3 }],
  send: [{ type: 'line', x1: 22, y1: 2, x2: 11, y2: 13 }, { type: 'polygon', points: '22 2 15 22 11 13 2 9 22 2' }],
  undo: [{ type: 'polyline', points: '9 14 4 9 9 4' }, { type: 'path', d: 'M20 20v-7a4 4 0 0 0-4-4H4' }],
  redo: [{ type: 'polyline', points: '15 14 20 9 15 4' }, { type: 'path', d: 'M4 20v-7a4 4 0 0 1 4-4h12' }],
  logout: [{ type: 'path', d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }, { type: 'polyline', points: '16 17 21 12 16 7' }, { type: 'line', x1: 21, y1: 12, x2: 9, y2: 12 }],
  edit: [{ type: 'path', d: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7' }, { type: 'path', d: 'M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z' }],
  check: [{ type: 'polyline', points: '20 6 9 17 4 12' }],
  'check-circle': [{ type: 'circle', cx: 12, cy: 12, r: 10 }, { type: 'polyline', points: '8 12 11 15 16 9' }],
  alert: [{ type: 'circle', cx: 12, cy: 12, r: 10 }, { type: 'line', x1: 12, y1: 8, x2: 12, y2: 12 }, { type: 'line', x1: 12, y1: 16, x2: 12.01, y2: 16 }],
  'alert-triangle': [{ type: 'path', d: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z' }, { type: 'line', x1: 12, y1: 9, x2: 12, y2: 13 }, { type: 'line', x1: 12, y1: 17, x2: 12.01, y2: 17 }],
  info: [{ type: 'circle', cx: 12, cy: 12, r: 10 }, { type: 'line', x1: 12, y1: 16, x2: 12, y2: 12 }, { type: 'line', x1: 12, y1: 8, x2: 12.01, y2: 8 }],
  upload: [{ type: 'path', d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }, { type: 'polyline', points: '17 8 12 3 7 8' }, { type: 'line', x1: 12, y1: 3, x2: 12, y2: 15 }],
  'chevron-left': [{ type: 'polyline', points: '15 18 9 12 15 6' }],
  'chevron-right': [{ type: 'polyline', points: '9 18 15 12 9 6' }],
  'chevron-up': [{ type: 'polyline', points: '18 15 12 9 6 15' }],
  'chevron-down': [{ type: 'polyline', points: '6 9 12 15 18 9' }],
  zoom: [{ type: 'circle', cx: 11, cy: 11, r: 7 }, { type: 'line', x1: 21, y1: 21, x2: 16.65, y2: 16.65 }, { type: 'line', x1: 11, y1: 8, x2: 11, y2: 14 }, { type: 'line', x1: 8, y1: 11, x2: 14, y2: 11 }],
  image: [{ type: 'rect', x: 3, y: 3, width: 18, height: 18, rx: 2 }, { type: 'circle', cx: 8.5, cy: 8.5, r: 1.5 }, { type: 'path', d: 'm21 15-5-5L5 21' }],
  map: [{ type: 'path', d: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z' }, { type: 'line', x1: 9, y1: 4, x2: 9, y2: 18 }, { type: 'line', x1: 15, y1: 6, x2: 15, y2: 20 }],
  'edit-2': [{ type: 'path', d: 'M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3Z' }],
  file: [{ type: 'path', d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z' }, { type: 'polyline', points: '14 2 14 8 20 8' }],
  layers: [{ type: 'polygon', points: '12 2 2 7 12 12 22 7 12 2' }, { type: 'polyline', points: '2 17 12 22 22 17' }, { type: 'polyline', points: '2 12 12 17 22 12' }],
  flag: [{ type: 'path', d: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1Z' }, { type: 'line', x1: 4, y1: 22, x2: 4, y2: 15 }],
  users: [{ type: 'path', d: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2' }, { type: 'circle', cx: 9, cy: 7, r: 4 }, { type: 'path', d: 'M23 21v-2a4 4 0 0 0-3-3.87' }, { type: 'path', d: 'M16 3.13a4 4 0 0 1 0 7.75' }],
  grip: [
    { type: 'circle', cx: 9, cy: 6, r: 1.6, fill: true }, { type: 'circle', cx: 15, cy: 6, r: 1.6, fill: true },
    { type: 'circle', cx: 9, cy: 12, r: 1.6, fill: true }, { type: 'circle', cx: 15, cy: 12, r: 1.6, fill: true },
    { type: 'circle', cx: 9, cy: 18, r: 1.6, fill: true }, { type: 'circle', cx: 15, cy: 18, r: 1.6, fill: true },
  ],
}

const paths = computed(() => ICONS[props.name] || ICONS.info)
</script>

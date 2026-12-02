<template>
  <div class="coord-block">
    <div class="coord-layout">
      <div class="map-thumb">
        <svg viewBox="0 0 400 220" role="img" :aria-label="`坐标地图缩略：${latText}, ${lngText}`">
          <defs>
            <linearGradient id="mapSea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#dceef7" /><stop offset="1" stop-color="#c4e0ef" />
            </linearGradient>
          </defs>
          <rect width="400" height="220" fill="url(#mapSea)" />
          <!-- 经纬网格 -->
          <g stroke="#ffffff" stroke-width="1" opacity="0.7">
            <line v-for="x in gridX" :key="'gx'+x" :x1="x" y1="0" :x2="x" y2="220" />
            <line v-for="y in gridY" :key="'gy'+y" x1="0" :y1="y" x2="400" :y2="y" />
          </g>
          <!-- 示意陆地（抽象轮廓） -->
          <g fill="#cfe3c2" stroke="#a9c99a" stroke-width="1.2">
            <path d="M40 60 Q70 30 120 42 Q160 50 150 90 Q140 120 100 118 Q60 116 48 92 Q38 74 40 60 Z" />
            <path d="M180 40 Q230 20 280 44 Q320 62 310 100 Q300 140 250 138 Q205 136 190 105 Q176 76 180 40 Z" />
            <path d="M300 140 Q340 128 372 146 Q392 158 380 184 Q360 206 322 196 Q292 188 292 164 Q292 148 300 140 Z" />
            <path d="M96 150 Q130 140 158 158 Q176 172 160 192 Q132 206 104 192 Q84 180 96 150 Z" />
          </g>
          <!-- 河流 -->
          <path d="M120 44 Q140 80 128 110 Q118 136 140 168" fill="none" stroke="#8fc3e0" stroke-width="3" stroke-linecap="round" opacity="0.8" />
          <!-- 坐标标记（等距圆柱投影） -->
          <g v-if="hasCoord" class="map-pin" :transform="`translate(${pin.x},${pin.y})`">
            <circle r="16" fill="#3b6fd4" opacity="0.18">
              <animate attributeName="r" values="10;20;10" dur="2s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.28;0.05;0.28" dur="2s" repeatCount="indefinite" />
            </circle>
            <path d="M0 2 C -9 -10 -12 -16 -12 -22 a12 12 0 1 1 24 0 C12 -16 9 -10 0 2 Z" fill="#3b6fd4" stroke="#fff" stroke-width="2" />
            <circle cy="-22" r="4.2" fill="#fff" />
          </g>
          <text x="8" y="212" font-size="10" fill="#5b7a8c" font-family="sans-serif">等距投影示意图 · 非比例地图</text>
        </svg>
        <div class="map-coord-readout" v-if="hasCoord">
          <Icon name="coord" :size="13" />
          {{ latText }}, {{ lngText }}<span v-if="blockAttrs.altitude != null && blockAttrs.altitude !== ''"> · {{ blockAttrs.altitude }}m</span>
        </div>
        <div class="map-coord-readout muted" v-else>
          <Icon name="map" :size="13" /> 填写经纬度后在此标记
        </div>
      </div>

      <div class="coord-fields">
        <div class="coord-grid">
          <label class="coord-field">
            <span>纬度 Latitude（-90 ~ 90）</span>
            <input
              ref="latRef"
              v-model="latLocal"
              class="fl-input"
              :class="{ invalid: latError }"
              :disabled="readonly"
              inputmode="decimal"
              placeholder="如 30.276543"
              @input="onLatInput"
              @blur="normalizeLat"
            />
            <small v-if="latError" class="field-err">{{ latError }}</small>
          </label>
          <label class="coord-field">
            <span>经度 Longitude（-180 ~ 180）</span>
            <input
              ref="lngRef"
              v-model="lngLocal"
              class="fl-input"
              :class="{ invalid: lngError }"
              :disabled="readonly"
              inputmode="decimal"
              placeholder="如 120.087654"
              @input="onLngInput"
              @blur="normalizeLng"
            />
            <small v-if="lngError" class="field-err">{{ lngError }}</small>
          </label>
          <label class="coord-field coord-alt">
            <span>海拔 Altitude（米）</span>
            <input
              v-model="altLocal"
              class="fl-input"
              :disabled="readonly"
              inputmode="decimal"
              placeholder="如 8"
              @input="onAltInput"
              @blur="normalizeAlt"
            />
          </label>
          <div class="coord-actions">
            <button type="button" class="btn btn-sm" :disabled="readonly || locating" @click="locate">
              <Icon name="coord" :size="14" /> {{ locating ? '定位中…' : '使用当前位置' }}
            </button>
            <a
              v-if="hasCoord"
              class="btn btn-sm"
              :href="osmUrl"
              target="_blank"
              rel="noopener"
            ><Icon name="map" :size="14" /> OpenStreetMap 查看</a>
          </div>
        </div>
        <input
          v-model="noteLocal"
          class="fl-input coord-note"
          :disabled="readonly"
          placeholder="点位说明：地名 / 定位设备 / 精度（可选）"
          @change="patch({ note: noteLocal })"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import Icon from '../Icon.vue'
import { toast } from '../../core/toast.js'

const props = defineProps({
  blockAttrs: { type: Object, required: true },
  readonly: { type: Boolean, default: false },
  blockId: { type: String, required: true },
  controller: { type: Object, required: true },
})

const W = 400, H = 220
const gridX = [50, 100, 150, 200, 250, 300, 350]
const gridY = [36, 73, 110, 147, 184]

const latLocal = ref(props.blockAttrs.lat == null ? '' : String(props.blockAttrs.lat))
const lngLocal = ref(props.blockAttrs.lng == null ? '' : String(props.blockAttrs.lng))
const altLocal = ref(props.blockAttrs.altitude == null ? '' : String(props.blockAttrs.altitude))
const noteLocal = ref(props.blockAttrs.note || '')
const locating = ref(false)
const latRef = ref(null)
const lngRef = ref(null)

watch(() => props.blockAttrs.lat, (v) => { if (document.activeElement !== latRef.value) latLocal.value = v == null ? '' : String(v) })
watch(() => props.blockAttrs.lng, (v) => { if (document.activeElement !== lngRef.value) lngLocal.value = v == null ? '' : String(v) })
watch(() => props.blockAttrs.altitude, (v) => { altLocal.value = v == null ? '' : String(v) })
watch(() => props.blockAttrs.note, (v) => { noteLocal.value = v || '' })

const latNum = computed(() => parseNum(latLocal.value))
const lngNum = computed(() => parseNum(lngLocal.value))
const altNum = computed(() => parseNum(altLocal.value))
const latError = computed(() => latLocal.value.trim() !== '' && latNum.value == null ? '请输入数字' : (latNum.value != null && (latNum.value < -90 || latNum.value > 90) ? '纬度应在 -90 ~ 90' : ''))
const lngError = computed(() => lngLocal.value.trim() !== '' && lngNum.value == null ? '请输入数字' : (lngNum.value != null && (lngNum.value < -180 || lngNum.value > 180) ? '经度应在 -180 ~ 180' : ''))
const hasCoord = computed(() => latNum.value != null && lngNum.value != null && !latError.value && !lngError.value)
const latText = computed(() => latNum.value != null ? latNum.value.toFixed(6) : '—')
const lngText = computed(() => lngNum.value != null ? lngNum.value.toFixed(6) : '—')
const pin = computed(() => ({
  x: ((lngNum.value + 180) / 360) * W,
  y: ((90 - latNum.value) / 180) * H,
}))
const osmUrl = computed(() => `https://www.openstreetmap.org/?mlat=${latNum.value}&mlon=${lngNum.value}#map=15/${latNum.value}/${lngNum.value}`)

function parseNum(s) {
  if (s == null) return null
  const t = String(s).trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN // NaN 表示非法
}

function patch(p) { props.controller.patchAttrs(props.blockId, p) }

function onLatInput() {
  const n = parseNum(latLocal.value)
  patch({ lat: Number.isNaN(n) ? null : n })
}
function onLngInput() {
  const n = parseNum(lngLocal.value)
  patch({ lng: Number.isNaN(n) ? null : n })
}
function onAltInput() {
  const n = parseNum(altLocal.value)
  patch({ altitude: Number.isNaN(n) ? null : n })
}
function normalizeLat() {
  if (latNum.value != null && !Number.isNaN(latNum.value)) latLocal.value = String(latNum.value)
}
function normalizeLng() {
  if (lngNum.value != null && !Number.isNaN(lngNum.value)) lngLocal.value = String(lngNum.value)
}
function normalizeAlt() {
  if (altNum.value != null && !Number.isNaN(altNum.value)) altLocal.value = String(altNum.value)
}

function locate() {
  if (!navigator.geolocation) {
    toast('当前浏览器不支持地理定位，请手动输入经纬度', 'warn')
    return
  }
  locating.value = true
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      locating.value = false
      const lat = Number(pos.coords.latitude.toFixed(6))
      const lng = Number(pos.coords.longitude.toFixed(6))
      const alt = pos.coords.altitude != null ? Math.round(pos.coords.altitude) : null
      latLocal.value = String(lat); lngLocal.value = String(lng); if (alt != null) altLocal.value = String(alt)
      patch({ lat, lng, altitude: alt }, true)
      toast('已获取当前位置坐标并标记到地图缩略图', 'success')
    },
    (err) => {
      locating.value = false
      toast(`定位失败：${err.message || '用户拒绝或不可用'}，请手动录入`, 'error', 5000)
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
  )
}
</script>

<style scoped>
.coord-layout { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.map-thumb { position: relative; }
.map-coord-readout {
  position: absolute; left: 8px; bottom: 8px; display: inline-flex; align-items: center; gap: 5px;
  background: rgba(255,255,255,.92); border: 1px solid var(--line); border-radius: 7px;
  padding: 3px 9px; font-size: 11.5px; font-weight: 700; color: var(--blue-deep); font-family: var(--mono);
}
.map-coord-readout.muted { color: var(--ink-faint); font-family: var(--font); font-weight: 600; }
.coord-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.coord-field { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; font-weight: 700; color: var(--ink-faint); }
.coord-alt { grid-column: 1; }
.coord-actions { grid-column: 2; display: flex; flex-direction: column; gap: 6px; align-items: stretch; justify-content: flex-end; }
.coord-actions .btn { width: 100%; text-decoration: none; }
.coord-note { margin-top: 10px; }
.fl-input.invalid { border-color: var(--red); box-shadow: 0 0 0 3px rgba(192,73,47,.12); }
.field-err { color: var(--red); font-size: 11px; font-weight: 600; }
@media (max-width: 720px) {
  .coord-layout { grid-template-columns: 1fr; }
  .coord-grid { grid-template-columns: 1fr; }
  .coord-alt, .coord-actions { grid-column: auto; }
}
</style>

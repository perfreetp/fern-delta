<template>
  <div
    class="photo-group-block"
    :class="{ dragover: dragOver }"
    @dragover.prevent="dragOver = true"
    @dragleave.prevent="dragOver = false"
    @drop.prevent="onDrop"
  >
    <div class="photo-grid">
      <div v-for="(p, i) in photos" :key="p.id" class="photo-cell">
        <template v-if="p.status === 'error'">
          <div class="photo-error">
            <Icon name="alert-triangle" :size="22" />
            <span>{{ p.name }}<br />附件上传失败</span>
            <button class="btn btn-sm btn-danger" :disabled="retryingId === p.id" @click="retry(p)">
              {{ retryingId === p.id ? '重试中…' : '重试上传' }}
            </button>
          </div>
        </template>
        <template v-else-if="p.status === 'uploading' || !p.url">
          <div class="photo-error" style="background:var(--bg-soft);color:var(--ink-soft)">
            <Icon name="photo" :size="22" />
            <span>{{ p.name }}<br />正在转存本地附件…</span>
          </div>
        </template>
        <template v-else>
          <img :src="p.url" :alt="p.name" loading="lazy" @click="openLightbox(i)" />
          <span class="photo-name" :title="p.name">{{ p.name }}</span>
          <div class="photo-ops" v-if="!readonly">
            <button title="左移" @click.stop="move(i, -1)"><Icon name="chevron-left" :size="14" /></button>
            <button title="右移" @click.stop="move(i, 1)"><Icon name="chevron-right" :size="14" /></button>
            <button class="danger" title="移除照片" @click.stop="remove(p.id)"><Icon name="trash" :size="14" /></button>
          </div>
        </template>
      </div>

      <button v-if="!readonly" type="button" class="photo-add" :disabled="uploading" @click="pickFiles">
        <Icon name="upload" :size="26" />
        <b style="font-size:13.5px">{{ uploading ? '正在上传…' : '添加照片' }}</b>
        <span style="font-size:11.5px">点击选择 / 拖拽到此处 / 粘贴自动归集</span>
      </button>
    </div>
    <input ref="fileRef" type="file" accept="image/*" multiple hidden @change="onFileChange" />

    <Teleport to="body">
      <div v-if="lightboxIndex >= 0" class="lightbox" @click.self="closeLightbox">
        <button class="lb-close" @click="closeLightbox"><Icon name="close" :size="22" /></button>
        <button v-if="lightPhotos.length > 1" class="lb-nav lb-prev" @click="lbStep(-1)"><Icon name="chevron-left" :size="26" /></button>
        <img :src="lightPhotos[lightboxIndex]?.url" :alt="lightPhotos[lightboxIndex]?.name" @click.stop />
        <button v-if="lightPhotos.length > 1" class="lb-nav lb-next" @click="lbStep(1)"><Icon name="chevron-right" :size="26" /></button>
        <div class="lb-caption">{{ lightPhotos[lightboxIndex]?.name }}（{{ lightboxIndex + 1 }} / {{ lightPhotos.length }}）</div>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import { ref, computed, onBeforeUnmount } from 'vue'
import Icon from '../Icon.vue'
import { api } from '../../core/api.js'
import { toast } from '../../core/toast.js'
import { uid } from '../../core/docFactory.js'
import { reuploadPhotoEntry } from '../../core/pasteClean.js'

const props = defineProps({
  blockAttrs: { type: Object, required: true },
  readonly: { type: Boolean, default: false },
  blockId: { type: String, required: true },
  controller: { type: Object, required: true },
})

const fileRef = ref(null)
const uploading = ref(false)
const dragOver = ref(false)
const retryingId = ref('')
const lightboxIndex = ref(-1)

const photos = computed(() => props.blockAttrs.photos || [])
const lightPhotos = computed(() => photos.value.filter((p) => p.url && p.status !== 'error'))

function patchPhotos(next, discrete = true) {
  props.controller.patchAttrs(props.blockId, { photos: next }, { discrete })
}

function pickFiles() {
  fileRef.value?.click()
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = () => reject(r.error || new Error('读取失败'))
    r.readAsDataURL(file)
  })
}

async function uploadFiles(fileList) {
  const files = Array.from(fileList || []).filter((f) => f.type && f.type.startsWith('image/'))
  if (!files.length) {
    toast('请选择图片文件', 'warn')
    return
  }
  uploading.value = true
  let ok = 0
  let fail = 0
  for (const f of files) {
    const tempId = uid('ph')
    patchPhotos([...photos.value, { id: tempId, name: f.name, url: '', mime: f.type || 'image/png', size: f.size || 0, status: 'uploading' }])
    try {
      const dataUrl = await readAsDataUrl(f)
      const up = await api.uploadDataUrl({ name: f.name, mime: f.type || 'image/png', dataUrl })
      const list = photos.value.map((p) => p.id === tempId
        ? { id: up.id || tempId, name: up.name || f.name, url: up.url, mime: up.mime || f.type, size: up.size || f.size, status: 'ok' }
        : p)
      patchPhotos(list)
      ok++
    } catch (e) {
      const list = photos.value.map((p) => p.id === tempId
        ? { ...p, status: 'error', error: e.message }
        : p)
      patchPhotos(list)
      fail++
    }
  }
  uploading.value = false
  if (ok) toast(`已转存 ${ok} 张照片到本地附件`, 'success')
  if (fail) toast(`${fail} 张照片上传失败，可在卡片中重试`, 'error', 5000)
}

function onFileChange(e) {
  uploadFiles(e.target.files)
  e.target.value = ''
}
function onDrop(e) {
  dragOver.value = false
  if (props.readonly) return
  uploadFiles(e.dataTransfer.files)
}

function removePhoto(id) {
  patchPhotos(photos.value.filter((p) => p.id !== id))
  toast('已移除照片（可撤销恢复）', 'info', 2200)
}

function move(index, dir) {
  const target = index + dir
  if (target < 0 || target >= photos.value.length) return
  const next = [...photos.value]
  ;[next[index], next[target]] = [next[target], next[index]]
  patchPhotos(next)
}

async function retry(p) {
  retryingId.value = p.id
  try {
    const updated = await reuploadPhotoEntry(p)
    patchPhotos(photos.value.map((x) => (x.id === p.id ? updated : x)))
    toast('照片已重新上传', 'success')
  } catch (e) {
    toast(`重试失败：${e.message}`, 'error', 5000)
  } finally {
    retryingId.value = ''
  }
}

function openLightbox(i) {
  // i 是 photos 下标；映射到 lightPhotos 下标
  const p = photos.value[i]
  const li = lightPhotos.value.findIndex((x) => x.id === p.id)
  lightboxIndex.value = li >= 0 ? li : 0
  document.addEventListener('keydown', onLightKey)
}
function closeLightbox() {
  lightboxIndex.value = -1
  document.removeEventListener('keydown', onLightKey)
}
function lbStep(d) {
  const n = lightPhotos.value.length
  lightboxIndex.value = (lightboxIndex.value + d + n) % n
}
function onLightKey(e) {
  if (e.key === 'Escape') closeLightbox()
  if (e.key === 'ArrowLeft') lbStep(-1)
  if (e.key === 'ArrowRight') lbStep(1)
}
onBeforeUnmount(() => document.removeEventListener('keydown', onLightKey))
</script>

<style scoped>
.photo-group-block.dragover .photo-grid { outline: 2.5px dashed var(--green); outline-offset: 6px; border-radius: 12px; }
</style>

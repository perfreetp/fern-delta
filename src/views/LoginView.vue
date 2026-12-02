<template>
  <div class="login-page">
    <section class="login-hero">
      <div class="hero-brand">
        <span class="brand-mark"><Icon name="leaf" :size="21" /></span>
        野考日志 · FieldLog
      </div>
      <h1>把野外考察的<br />每一个发现，结构化记录下来</h1>
      <p class="lead">
        Vue 3 + ProseMirror 驱动的块级考察日志：物种卡片、坐标点位、照片组、样方统计表随插随用；
        粘贴 Word / 网页自动清洗；老师逐块批注，队员提交归档。
      </p>
      <div class="hero-features">
        <div class="hero-feature"><b>🧩 自定义块</b>物种 / 坐标 / 照片 / 样方表，斜杠 + 拼音首字母插入</div>
        <div class="hero-feature"><b>🧹 粘贴清洗</b>去样式字体空段，表格还原，图片转本地附件</div>
        <div class="hero-feature"><b>↩️ 完整撤销</b>插入 / 删除 / 属性修改逐级回退</div>
        <div class="hero-feature"><b>💬 锚点批注</b>老师批注定位到具体块，带批注人与时间</div>
      </div>
      <svg class="hero-art" viewBox="0 0 400 300" fill="none" aria-hidden="true">
        <circle cx="300" cy="70" r="34" fill="#fff" opacity="0.85" />
        <path d="M0 240 L90 150 L150 205 L220 120 L300 210 L360 160 L400 200 L400 300 L0 300 Z" fill="#ffffff" opacity="0.28" />
        <path d="M0 270 L110 200 L180 250 L260 180 L340 255 L400 220 L400 300 L0 300 Z" fill="#ffffff" opacity="0.4" />
        <path d="M60 250 q10 -40 20 0 M90 252 q8 -30 16 0" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity="0.7" />
        <circle cx="120" cy="90" r="26" stroke="#fff" stroke-width="3" opacity="0.7" />
        <path d="M120 74 L127 90 L120 106 L113 90 Z" fill="#fff" opacity="0.8" />
      </svg>
    </section>

    <section class="login-panel">
      <div class="login-card-wrap">
        <h2>选择角色进入</h2>
        <p class="sub">两个内置演示账号，数据保存在本机 SQLite；角色决定可执行的操作。</p>

        <button
          v-for="u in users"
          :key="u.id"
          class="role-card"
          :class="{ teacher: u.role === 'teacher' }"
          :disabled="loggingId === u.id"
          @click="enter(u)"
        >
          <span class="avatar avatar-lg" :style="{ background: u.color }">{{ u.name.slice(0, 1) }}</span>
          <span class="role-info">
            <b>
              {{ u.name }}
              <span class="pill" :class="u.role === 'teacher' ? 'pill-teacher' : 'pill-member'">
                {{ u.role === 'teacher' ? '带队老师' : '考察队员' }}
              </span>
            </b>
            <p>{{ u.title }}</p>
            <p style="margin-top:6px;font-size:12.5px">
              {{ u.role === 'teacher'
                ? '审阅已提交日志，锚定块发表批注，不能改正文，可导出 Markdown'
                : '撰写草稿、插入各类考察块、清洗粘贴内容，完成后提交老师审阅' }}
            </p>
          </span>
          <span class="enter">
            {{ loggingId === u.id ? '进入中…' : '进入工作台' }}
            <Icon name="chevron-right" :size="17" />
          </span>
        </button>

        <div class="login-foot">
          本地演示环境 · 日志正文以结构化 JSON 存入 SQLite<br />
          推荐使用 Chrome / Edge 最新版
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import { api } from '../core/api.js'
import { setUser } from '../core/auth.js'
import { toast } from '../core/toast.js'

const router = useRouter()
const users = ref([])
const loggingId = ref('')

onMounted(async () => {
  try {
    users.value = await api.users()
  } catch (e) {
    toast('无法连接本地服务，请确认已启动服务器（npm start）', 'error', 6000)
    // 兜底内置账号，便于纯前端构建预览
    users.value = [
      { id: 'u_member', name: '林野', role: 'member', title: '考察队员 · 生命科学学院 2023 级', color: '#2f9e6e' },
      { id: 'u_teacher', name: '陈砚', role: 'teacher', title: '带队老师 · 生态学系', color: '#3b6fd4' },
    ]
  }
})

async function enter(u) {
  loggingId.value = u.id
  try {
    let user = u
    try {
      user = await api.login(u.id)
    } catch {
      /* 服务不可用时使用本地账号信息 */
    }
    setUser(user)
    toast(`欢迎回来，${user.name}（${user.role === 'teacher' ? '带队老师' : '考察队员'}）`, 'success')
    router.push({ name: 'logs' })
  } finally {
    loggingId.value = ''
  }
}
</script>

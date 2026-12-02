import { reactive, computed } from 'vue'

const STORAGE_KEY = 'fieldlog.user.v1'

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

// 轻量认证状态：两个内置演示账号（队员 / 带队老师）
export const auth = reactive({
  user: load(),
})

export const isMember = computed(() => auth.user?.role === 'member')
export const isTeacher = computed(() => auth.user?.role === 'teacher')

export function setUser(user) {
  auth.user = user
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(user))
  } catch {
    /* 隐私模式等场景忽略持久化失败 */
  }
}

export function logout() {
  auth.user = null
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

export const ROLE_LABEL = { member: '考察队员', teacher: '带队老师' }

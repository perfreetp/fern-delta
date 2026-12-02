import { createRouter, createWebHashHistory } from 'vue-router'
import { auth } from './core/auth.js'

import LoginView from './views/LoginView.vue'
import LogListView from './views/LogListView.vue'
import EditorView from './views/EditorView.vue'
import ReviewView from './views/ReviewView.vue'

export const router = createRouter({
  // hash 路由：构建产物可由任意静态服务器/本地文件方式托管，刷新不 404
  history: createWebHashHistory(),
  routes: [
    { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
    { path: '/logs', name: 'logs', component: LogListView },
    { path: '/editor/:id', name: 'editor', component: EditorView },
    { path: '/review/:id', name: 'review', component: ReviewView },
    { path: '/', redirect: '/logs' },
    { path: '/:pathMatch(.*)*', redirect: '/logs' },
  ],
})

router.beforeEach((to) => {
  if (to.meta.public) {
    if (auth.user) return { name: 'logs' }
    return true
  }
  if (!auth.user) return { name: 'login' }
  // 角色与界面匹配：老师进审阅页，队员进编辑页
  if (to.name === 'editor' && auth.user.role === 'teacher') {
    return { name: 'review', params: to.params }
  }
  if (to.name === 'review' && auth.user.role === 'member') {
    return { name: 'editor', params: to.params }
  }
  return true
})

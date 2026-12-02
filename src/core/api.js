// 后端 API 客户端（同源 /api，开发期由 Vite 代理到 8787）
import { auth } from './auth.js'

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) }
  if (auth.user?.id) headers['x-user-id'] = auth.user.id
  if (options.body && !(options.body instanceof FormData) && typeof options.body !== 'string') {
    headers['content-type'] = 'application/json'
    options.body = JSON.stringify(options.body)
  }
  const res = await fetch(path, { ...options, headers })
  const ctype = res.headers.get('content-type') || ''
  const data = ctype.includes('application/json') ? await res.json() : await res.text()
  if (!res.ok) {
    const msg = (data && data.error) || `请求失败（${res.status}）`
    const err = new Error(msg)
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

export const api = {
  users: () => request('/api/users'),
  login: (userId) => request('/api/auth/login', { method: 'POST', body: { userId } }),

  listLogs: () => request('/api/logs'),
  getLog: (id) => request(`/api/logs/${encodeURIComponent(id)}`),
  createLog: (title) => request('/api/logs', { method: 'POST', body: { title } }),
  saveLog: (id, payload) => request(`/api/logs/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  submitLog: (id) => request(`/api/logs/${encodeURIComponent(id)}/submit`, { method: 'POST' }),
  reopenLog: (id) => request(`/api/logs/${encodeURIComponent(id)}/reopen`, { method: 'POST' }),
  deleteLog: (id) => request(`/api/logs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  addAnnotation: (logId, payload) =>
    request(`/api/logs/${encodeURIComponent(logId)}/annotations`, { method: 'POST', body: payload }),
  deleteAnnotation: (id) => request(`/api/annotations/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  species: (q = '') => request(`/api/species?q=${encodeURIComponent(q)}`),

  // 以 dataURL 上传图片（粘贴 / 文件选择统一走这里）
  uploadDataUrl: ({ name, mime, dataUrl }) =>
    request('/api/attachments', { method: 'POST', body: { name, mime, dataUrl } }),
  // 服务端代抓远程图片（跨域图片本地化）
  fetchRemoteImage: (url) => request('/api/attachments/fetch-url', { method: 'POST', body: { url } }),
}

export function attachmentUrl(file) {
  return `/uploads/${encodeURIComponent(file)}`
}

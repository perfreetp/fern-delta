import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react'
import * as XLSX from 'xlsx'
import { buildSeedMaterials } from './lib/seed'
import { ROLES, uid, todayStamp, downloadBlob } from './lib/utils'

const LS_MATERIALS = 'crc-review-console:materials:v1'
const LS_ROLE = 'crc-review-console:role:v1'
const IDB_NAME = 'crc-review-db'
const IDB_STORE = 'blobs'

const StoreCtx = createContext(null)

function openIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbPut(key, blob) {
  const db = await openIdb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite')
    tx.objectStore(IDB_STORE).put(blob, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function idbGet(key) {
  const db = await openIdb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly')
    const req = tx.objectStore(IDB_STORE).get(key)
    req.onsuccess = () => resolve(req.result || null)
    req.onerror = () => reject(req.error)
  })
}

async function idbDelete(key) {
  const db = await openIdb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite')
    tx.objectStore(IDB_STORE).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

function loadMaterials() {
  try {
    const raw = localStorage.getItem(LS_MATERIALS)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length) return parsed
    }
  } catch {
    /* 数据损坏时回退种子 */
  }
  return buildSeedMaterials()
}

function loadRole() {
  try {
    return localStorage.getItem(LS_ROLE) === 'referee' ? 'referee' : 'director'
  } catch {
    return 'director'
  }
}

export function StoreProvider({ children }) {
  const [materials, setMaterials] = useState(loadMaterials)
  const [role, setRoleState] = useState(loadRole)
  const [toasts, setToasts] = useState([])
  const toastSeq = useRef(0)

  // 持久化资料元数据（不含文件 Blob，Blob 在 IndexedDB）
  useEffect(() => {
    try {
      localStorage.setItem(LS_MATERIALS, JSON.stringify(materials))
    } catch (e) {
      console.warn('资料元数据持久化失败', e)
    }
  }, [materials])

  useEffect(() => {
    try {
      localStorage.setItem(LS_ROLE, role)
    } catch {
      /* noop */
    }
  }, [role])

  const pushToast = useCallback((message, type = 'info', duration = 3800) => {
    const id = ++toastSeq.current
    setToasts((ts) => [...ts.slice(-4), { id, message, type }])
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), duration)
  }, [])

  const dismissToast = useCallback((id) => {
    setToasts((ts) => ts.filter((t) => t.id !== id))
  }, [])

  const setRole = useCallback((r) => setRoleState(r), [])

  const currentUser = ROLES[role]

  const updateMaterial = useCallback((id, patch) => {
    setMaterials((ms) => ms.map((m) => (m.id === id ? { ...m, ...patch } : m)))
  }, [])

  const addFiles = useCallback(
    async (fileList) => {
      const files = Array.from(fileList || [])
      if (!files.length) return 0
      let added = 0
      for (const file of files) {
        const name = file.name || '未命名文件'
        const lower = name.toLowerCase()
        const kind = lower.endsWith('.pdf') ? 'pdf' : ['.xlsx', '.xls', '.csv'].some((ext) => lower.endsWith(ext)) ? 'sheet' : null
        if (!kind) {
          pushToast(`不支持的文件类型：${name}（仅支持 PDF / XLSX / XLS / CSV）`, 'error', 5000)
          continue
        }
        const id = uid('m')
        try {
          await idbPut(id, file)
        } catch (e) {
          pushToast(`文件保存失败：${name}（${e?.message || e}）`, 'error')
          continue
        }
        const material = {
          id,
          kind,
          title: name.replace(/\.[^.]+$/, ''),
          fileName: name,
          sample: null,
          project: '未分类',
          match: '新上传资料 · 待分配项目',
          pages: kind === 'pdf' ? null : null,
          rows: kind === 'sheet' ? null : null,
          size: file.size,
          status: 'pending',
          uploadedBy: `${currentUser.name}（${currentUser.title}）`,
          uploadedAt: Date.now(),
          createdAt: Date.now(),
          lastModifier: null,
          lastModifiedAt: null,
          damagedPages: [],
          annotations: [],
        }
        setMaterials((ms) => [material, ...ms])
        added++
      }
      if (added) pushToast(`已加入 ${added} 份资料，打开后按需解析`, 'success')
      return added
    },
    [currentUser, pushToast],
  )

  const addAnnotation = useCallback(
    (materialId, ann) => {
      const annWithMeta = {
        ...ann,
        id: uid('a'),
        author: currentUser.name,
        role: role,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }
      setMaterials((ms) =>
        ms.map((m) => {
          if (m.id !== materialId) return m
          return {
            ...m,
            annotations: [...m.annotations, annWithMeta],
            status: m.status === 'pending' ? 'annotated' : m.status,
            lastModifier: `${currentUser.name}（${currentUser.title}）`,
            lastModifiedAt: Date.now(),
          }
        }),
      )
      return annWithMeta
    },
    [currentUser, role],
  )

  const deleteAnnotation = useCallback(
    (materialId, annId) => {
      setMaterials((ms) =>
        ms.map((m) => {
          if (m.id !== materialId) return m
          const annotations = m.annotations.filter((a) => a.id !== annId)
          const latest = [...annotations].sort((a, b) => b.updatedAt - a.updatedAt)[0]
          return {
            ...m,
            annotations,
            lastModifier: latest ? `${latest.author}（${latest.role === 'referee' ? '裁判' : '主管'}）` : m.lastModifier,
            lastModifiedAt: latest ? latest.updatedAt : m.lastModifiedAt,
          }
        }),
      )
      pushToast('批注已删除', 'success')
    },
    [pushToast],
  )

  const setStatus = useCallback(
    (materialId, status) => {
      setMaterials((ms) =>
        ms.map((m) =>
          m.id === materialId
            ? {
                ...m,
                status,
                lastModifier: `${currentUser.name}（${currentUser.title}）`,
                lastModifiedAt: Date.now(),
              }
            : m,
        ),
      )
      const label = { pending: '待审', annotated: '已标注', archived: '已归档' }[status] || status
      pushToast(`资料状态已更新为「${label}」`, 'success')
    },
    [currentUser, pushToast],
  )

  const removeMaterial = useCallback(
    async (materialId) => {
      const m = materials.find((x) => x.id === materialId)
      if (m?.sample) {
        // 样例文件位于 public，无需删除 Blob
      } else {
        try {
          await idbDelete(materialId)
        } catch {
          /* noop */
        }
      }
      setMaterials((ms) => ms.filter((x) => x.id !== materialId))
      pushToast('资料已删除', 'success')
    },
    [materials, pushToast],
  )

  // 导出审阅清单（SheetJS 生成 xlsx，带表头与筛选后的资料行）
  const exportChecklist = useCallback(
    (list, scopeLabel = '全部资料') => {
      const rows = list.map((m, i) => ({
        序号: i + 1,
        资料名称: m.title,
        类型: m.kind === 'pdf' ? '对战手册 PDF' : '战绩明细表',
        项目: m.project,
        赛事场次: m.match,
        状态: { pending: '待审', annotated: '已标注', archived: '已归档' }[m.status] || m.status,
        规模: m.kind === 'pdf' ? `${m.pages ?? '—'} 页` : `${m.rows ?? '—'} 行`,
        文件大小: m.size ? `${(m.size / 1024 / 1024).toFixed(2)} MB` : '—',
        批注数量: m.annotations?.length || 0,
        损坏页: (m.damagedPages || []).length ? `第 ${m.damagedPages.join('、')} 页` : '无',
        最后修改人: m.lastModifier || '—',
        最后修改时间: m.lastModifiedAt ? new Date(m.lastModifiedAt).toLocaleString('zh-CN') : '—',
        上传人: m.uploadedBy || '—',
        上传时间: m.uploadedAt ? new Date(m.uploadedAt).toLocaleString('zh-CN') : '—',
        清单范围: scopeLabel,
        导出时间: new Date().toLocaleString('zh-CN'),
      }))
      const ws = XLSX.utils.json_to_sheet(rows)
      ws['!cols'] = [
        { wch: 6 }, { wch: 38 }, { wch: 14 }, { wch: 12 }, { wch: 30 },
        { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 14 }, { wch: 16 },
        { wch: 20 }, { wch: 18 }, { wch: 20 }, { wch: 16 }, { wch: 20 },
      ]
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, '审阅清单')
      const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
      downloadBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `营地对抗审阅清单_${todayStamp()}.xlsx`)
      pushToast(`已导出审阅清单（${rows.length} 份资料）`, 'success')
    },
    [pushToast],
  )

  const value = useMemo(
    () => ({
      materials,
      role,
      currentUser,
      toasts,
      pushToast,
      dismissToast,
      setRole,
      addFiles,
      updateMaterial,
      addAnnotation,
      deleteAnnotation,
      setStatus,
      removeMaterial,
      exportChecklist,
    }),
    [materials, role, currentUser, toasts, pushToast, dismissToast, setRole, addFiles, updateMaterial, addAnnotation, deleteAnnotation, setStatus, removeMaterial, exportChecklist],
  )

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
}

export function useStore() {
  const ctx = useContext(StoreCtx)
  if (!ctx) throw new Error('useStore must be used within StoreProvider')
  return ctx
}

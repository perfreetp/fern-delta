import React, { useEffect, useRef, useState } from 'react'
import { useBuilder } from '../../store/builderStore'
import { countNodes } from '../../lib/tree'
import { Icon } from '../Icons'

const TemplateMenu: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const templates = useBuilder((s) => s.templates)
  const activeId = useBuilder((s) => s.activeTemplateId)
  const setActiveTemplate = useBuilder((s) => s.setActiveTemplate)
  const addTemplate = useBuilder((s) => s.addTemplate)
  const duplicateTemplate = useBuilder((s) => s.duplicateTemplate)
  const renameTemplate = useBuilder((s) => s.renameTemplate)
  const deleteTemplate = useBuilder((s) => s.deleteTemplate)
  const setTemplateStatus = useBuilder((s) => s.setTemplateStatus)
  const toast = useBuilder((s) => s.toast)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [onClose])

  const startRename = (id: string, name: string) => {
    setRenamingId(id)
    setDraftName(name)
  }
  const commitRename = () => {
    if (renamingId && draftName.trim()) renameTemplate(renamingId, draftName)
    setRenamingId(null)
  }

  return (
    <div className="tpl-menu" ref={menuRef} onMouseDown={(e) => e.stopPropagation()}>
      {templates.map((t) => (
        <div
          key={t.id}
          className={`tpl-menu__item ${t.id === activeId ? 'is-active' : ''}`}
          onClick={() => {
            if (renamingId === t.id) return
            setActiveTemplate(t.id)
            onClose()
          }}
        >
          <span className={`tpl-menu__dot tpl-menu__dot--${t.status}`} />
          <div style={{ flex: 1, minWidth: 0 }}>
            {renamingId === t.id ? (
              <input
                autoFocus
                className="prop-input"
                style={{ height: 28, padding: '3px 8px' }}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename()
                  if (e.key === 'Escape') setRenamingId(null)
                }}
                onBlur={commitRename}
              />
            ) : (
              <>
                <div className="tpl-menu__name">{t.name}</div>
                <div className="tpl-menu__meta">
                  {t.status === 'published' ? '已发布 · 专家端可套用' : '草稿 · 仅搭建器可见'} · {countNodes(t.nodes)} 节点
                </div>
              </>
            )}
          </div>
          {t.id === activeId && renamingId !== t.id ? <Icon.check size={15} style={{ color: 'var(--primary)', flex: 'none' }} /> : null}
          <span className="tpl-menu__ops" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="tpl-op"
              title={t.status === 'published' ? '撤回为草稿' : '发布（专家端可见）'}
              onClick={() => setTemplateStatus(t.id, t.status === 'published' ? 'draft' : 'published')}
            >
              {t.status === 'published' ? <Icon.draft size={14} /> : <Icon.publish size={14} />}
            </button>
            <button type="button" className="tpl-op" title="重命名" onClick={() => startRename(t.id, t.name)}>
              <Icon.edit size={13} />
            </button>
            <button type="button" className="tpl-op" title="复制模板" onClick={() => duplicateTemplate(t.id)}>
              <Icon.copy size={13} />
            </button>
            <button
              type="button"
              className="tpl-op danger"
              title="删除模板"
              onClick={() => {
                if (templates.length <= 1) {
                  toast('至少保留一个模板', 'error')
                  return
                }
                if (window.confirm(`确定删除模板「${t.name}」？该操作不可撤销。`)) deleteTemplate(t.id)
              }}
            >
              <Icon.trash size={13} />
            </button>
          </span>
        </div>
      ))}
      <button type="button" className="tpl-menu__new" onClick={() => { addTemplate(); onClose() }}>
        <Icon.plus size={15} /> 新建模板（草稿）
      </button>
    </div>
  )
}

export const TopBar: React.FC<{ onExport: () => void }> = ({ onExport }) => {
  const view = useBuilder((s) => s.view)
  const setView = useBuilder((s) => s.setView)
  const canvasMode = useBuilder((s) => s.canvasMode)
  const tpl = useBuilder((s) => s.templates.find((t) => t.id === s.activeTemplateId))
  const canUndo = useBuilder((s) => s.historyPast.length > 0)
  const canRedo = useBuilder((s) => s.historyFuture.length > 0)
  const undo = useBuilder((s) => s.undo)
  const redo = useBuilder((s) => s.redo)
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <header className="topbar">
      <div className="topbar__brand">
        <span className="topbar__logo"><Icon.stethoscope size={20} /></span>
        <div>
          <div className="topbar__title">病理会诊报告低代码平台</div>
          <div className="topbar__subtitle">Pathology Consultation Report Builder</div>
        </div>
      </div>

      <div className="topbar__divider" />

      <div className="tpl-switcher-wrap">
        <div className="tpl-switcher">
          <button
            type="button"
            className="tpl-select"
            style={{ display: 'flex', alignItems: 'center', gap: 8, width: 'auto', maxWidth: 260, cursor: 'pointer', backgroundImage: 'none', paddingRight: 12 }}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tpl?.name ?? '选择模板'}</span>
            <span className={`status-pill status-pill--${tpl?.status === 'published' ? 'published' : 'draft'}`} style={{ padding: '2px 7px' }}>
              <span className="dot" />{tpl?.status === 'published' ? '已发布' : '草稿'}
            </span>
            <Icon.chevronDown size={13} style={{ opacity: 0.8 }} />
          </button>
        </div>
        {menuOpen ? <TemplateMenu onClose={() => setMenuOpen(false)} /> : null}
      </div>

      <div className="topbar__spacer" />

      {view === 'builder' && canvasMode === 'edit' ? (
        <div className="topbar__actions">
          <button type="button" className="tb-icon-btn" title="撤销（Ctrl+Z）" disabled={!canUndo} onClick={undo}><Icon.undo size={16} /></button>
          <button type="button" className="tb-icon-btn" title="重做（Ctrl+Y）" disabled={!canRedo} onClick={redo}><Icon.redo size={16} /></button>
        </div>
      ) : null}

      <div className="topbar__actions">
        <button
          type="button"
          className={`tb-btn ${view === 'expert' ? 'tb-btn--primary' : ''}`}
          onClick={() => setView(view === 'builder' ? 'expert' : 'builder')}
        >
          {view === 'expert' ? <><Icon.arrowLeft size={15} /> 返回搭建器</> : <><Icon.user size={15} /> 专家端</>}
        </button>
        {view === 'builder' ? (
          <button type="button" className="tb-btn tb-btn--success" onClick={onExport}>
            <Icon.download size={15} /> 导出页面
          </button>
        ) : null}
      </div>
    </header>
  )
}

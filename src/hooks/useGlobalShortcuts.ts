import { useEffect } from 'react'
import { useBuilder } from '../store/builderStore'

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

/** 全局键盘快捷键（仅搭建器编排态、焦点不在表单控件时生效） */
export function useGlobalShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = useBuilder.getState()
      if (st.view !== 'builder' || st.canvasMode !== 'edit') return
      const editable = isEditableTarget(e.target)
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()

      // Esc：取消选择（拖拽中的 Esc 由 DnD 控制器处理）
      if (e.key === 'Escape' && !editable) {
        st.select(null)
        return
      }
      if (editable) return

      const sel = st.selectedId
      if (mod && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) st.redo()
        else st.undo()
        return
      }
      if (mod && key === 'y') {
        e.preventDefault()
        st.redo()
        return
      }
      if (mod && key === 'c' && sel) {
        e.preventDefault()
        st.copyNode(sel)
        return
      }
      if (mod && key === 'v') {
        e.preventDefault()
        st.pasteNode()
        return
      }
      if (mod && key === 'd' && sel) {
        e.preventDefault()
        st.duplicateNode(sel)
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
        e.preventDefault()
        st.deleteNode(sel)
        return
      }
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && sel) {
        e.preventDefault()
        st.moveNodeSibling(sel, e.key === 'ArrowUp' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}

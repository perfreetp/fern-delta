import React, { useEffect, useState } from 'react'
import { useBuilder } from './store/builderStore'
import { createSeedTemplates } from './data/seedTemplates'
import { useBuilderDnd } from './components/builder/useDnd'
import { TopBar } from './components/builder/TopBar'
import { LeftPanel } from './components/builder/LeftPanel'
import { EditCanvas, PreviewStage } from './components/builder/CanvasArea'
import { PropertyPanel } from './components/builder/PropertyPanel'
import { ExportDialog } from './components/builder/ExportDialog'
import { ExpertView } from './components/ExpertView'
import { Toaster } from './components/Toaster'
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts'

export default function App() {
  const view = useBuilder((s) => s.view)
  const canvasMode = useBuilder((s) => s.canvasMode)
  const dnd = useBuilderDnd()
  const [exportOpen, setExportOpen] = useState(false)
  useGlobalShortcuts()

  // 极端情况下本地存档为空时补入种子模板
  useEffect(() => {
    const st = useBuilder.getState()
    if (!st.templates || st.templates.length === 0) {
      const seeds = createSeedTemplates()
      useBuilder.setState({
        templates: seeds,
        activeTemplateId: seeds[0].id,
        expandedIds: seeds[0].nodes.filter((n) => n.type === 'container').map((n) => n.id),
      })
    }
  }, [])

  return (
    <div className="app-shell">
      <TopBar onExport={() => setExportOpen(true)} />

      {view === 'builder' ? (
        <div className="workspace">
          {canvasMode === 'edit' ? <LeftPanel dnd={dnd} /> : null}
          {canvasMode === 'edit' ? (
            <EditCanvas dnd={dnd} />
          ) : (
            <PreviewStage onExport={() => setExportOpen(true)} />
          )}
          {canvasMode === 'edit' ? <PropertyPanel /> : null}
        </div>
      ) : (
        <ExpertView />
      )}

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      <Toaster />
    </div>
  )
}

import React from 'react'
import { useBuilder } from '../store/builderStore'
import { Icon } from './Icons'

export const Toaster: React.FC = () => {
  const toasts = useBuilder((s) => s.toasts)
  return (
    <div className="toast-stack">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast--${t.kind}`}>
          {t.kind === 'success' ? <Icon.check size={15} /> : t.kind === 'error' ? <Icon.x size={15} /> : <Icon.spark size={15} />}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  )
}

import { Component, useEffect, useState } from 'react'
import { Swords, ClipboardCheck, Gavel, CheckCircle2, AlertTriangle, Info, X, LayoutList, ListChecks } from 'lucide-react'
import { StoreProvider, useStore } from './store'
import ListPage from './pages/ListPage'
import ChecklistPage from './pages/ChecklistPage'
import PdfPage from './pages/PdfPage'
import SheetPage from './pages/SheetPage'

// 路由级错误边界：单个页面异常不应白屏整个审阅台
class RouteErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }
  static getDerivedStateFromError(error) {
    return { error }
  }
  componentDidCatch(error, info) {
    console.error('RouteErrorBoundary:', error, info)
  }
  render() {
    if (this.state.error) {
      return (
        <div className="page-wrap">
          <div className="empty-state card" style={{ padding: '60px 24px' }}>
            <AlertTriangle size={42} />
            <h2>该页面出现异常</h2>
            <p style={{ maxWidth: 520, margin: '8px auto 18px', wordBreak: 'break-all' }}>
              {String(this.state.error?.message || this.state.error)}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button type="button" className="btn btn-ghost" onClick={() => this.setState({ error: null })}>重试渲染</button>
              <a className="btn btn-primary" href="#/">返回资料列表</a>
            </div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// ---------- 极简哈希路由（#/、#/pdf/:id?page=n、#/sheet/:id、#/checklist） ----------
function parseHash() {
  const raw = window.location.hash.replace(/^#/, '') || '/'
  const [path, qs = ''] = raw.split('?')
  const parts = path.split('/').filter(Boolean)
  const query = Object.fromEntries(new URLSearchParams(qs))
  return { parts, query }
}

function useHashRoute() {
  const [route, setRoute] = useState(parseHash)
  useEffect(() => {
    const onChange = () => {
      setRoute(parseHash())
      // 切换路由后回到主滚动容器顶部（PDF/表格页内部自行管理滚动）
      const main = document.querySelector('.app-main')
      if (main) main.scrollTop = 0
    }
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}

export function navigate(hash) {
  if (window.location.hash === hash) {
    // 同 hash 也强制触发一次（例如重复点击当前页）
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    window.location.hash = hash
  }
}

// ---------- 顶栏：品牌 + 导航 + 身份切换 ----------
function Header({ route }) {
  const { role, setRole } = useStore()
  const isList = route.parts.length === 0
  const isChecklist = route.parts[0] === 'checklist'

  return (
    <header className="app-header">
      <div className="header-inner">
        <a className="brand" href="#/" aria-label="返回资料列表">
          <span className="brand-mark">
            <Swords size={21} strokeWidth={2.2} />
          </span>
          <span className="brand-text">
            <strong>营地对抗竞技</strong>
            <small>对战资料审阅台</small>
          </span>
        </a>

        <nav className="main-nav">
          <a href="#/" className={isList ? 'nav-item active' : 'nav-item'}>
            <LayoutList size={16} />
            资料列表
          </a>
          <a href="#/checklist" className={isChecklist ? 'nav-item active' : 'nav-item'}>
            <ListChecks size={16} />
            审阅清单
          </a>
        </nav>

        <div className="header-right">
          <div className="role-switch" role="tablist" aria-label="身份切换">
            <button
              type="button"
              role="tab"
              aria-selected={role === 'director'}
              className={role === 'director' ? 'role-btn active director' : 'role-btn'}
              onClick={() => setRole('director')}
              title="赛事主管：筛选、导出清单、归档与状态管理"
            >
              <ClipboardCheck size={15} />
              <span>赛事主管</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === 'referee'}
              className={role === 'referee' ? 'role-btn active referee' : 'role-btn'}
              onClick={() => setRole('referee')}
              title="裁判：在手册页面框选区域添加批注"
            >
              <Gavel size={15} />
              <span>裁判</span>
            </button>
          </div>
          <div className="user-chip">
            <span className={`user-avatar ${role}`}>{role === 'director' ? '沈' : '林'}</span>
            <span className="user-meta">
              <strong>{role === 'director' ? '沈策' : '林铎'}</strong>
              <small>{role === 'director' ? '赛事主管' : '当值裁判'}</small>
            </span>
          </div>
        </div>
      </div>
    </header>
  )
}

function ToastStack() {
  const { toasts, dismissToast } = useStore()
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          <span className="toast-icon">
            {t.type === 'success' ? <CheckCircle2 size={18} /> : t.type === 'error' ? <AlertTriangle size={18} /> : <Info size={18} />}
          </span>
          <span className="toast-msg">{t.message}</span>
          <button type="button" className="toast-close" onClick={() => dismissToast(t.id)} aria-label="关闭提示">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

function NotFound() {
  return (
    <div className="page-wrap">
      <div className="empty-state card">
        <AlertTriangle size={40} />
        <h2>页面不存在</h2>
        <p>你访问的资料或页面可能已被移除。</p>
        <a className="btn btn-primary" href="#/">返回资料列表</a>
      </div>
    </div>
  )
}

function Shell() {
  const route = useHashRoute()
  const [, force] = useState(0)
  useEffect(() => {
    // 路由变化时确保新页面渲染（route 本身已是 state，这里仅占位）
    force((x) => x + 1)
  }, [route])

  let page
  if (route.parts.length === 0) page = <ListPage />
  else if (route.parts[0] === 'checklist') page = <ChecklistPage />
  else if (route.parts[0] === 'pdf') page = <PdfPage id={route.parts[1]} initialPage={Number(route.query.page) || 1} />
  else if (route.parts[0] === 'sheet') page = <SheetPage id={route.parts[1]} />
  else page = <NotFound />

  return (
    <div className="app-shell">
      <Header route={route} />
      <main className="app-main">
        <RouteErrorBoundary key={route.parts.join('/') || 'list'}>{page}</RouteErrorBoundary>
      </main>
      <ToastStack />
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}

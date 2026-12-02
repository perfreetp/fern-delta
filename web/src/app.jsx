// 应用根：AppProvider（全局状态/同步引擎）+ 哈希路由 + 登录与角色守卫。
import { createEffect, Switch, Match } from 'solid-js';
import { AppProvider, useApp } from './store';
import { useRoute, navigate } from './lib/router';
import Layout from './components/Layout';
import Login from './pages/Login';
import Home from './pages/Home';
import Points from './pages/Points';
import PointEdit from './pages/PointEdit';
import Review from './pages/Review';
import { IconShield, IconHome } from './components/icons';

function NoRole() {
  return (
    <div class="card" style={{ 'max-width': 560, margin: '40px auto', textAlign: 'center', padding: 40 }}>
      <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'var(--purple-soft)', color: 'var(--purple)', display: 'grid', 'place-items': 'center', margin: '0 auto 16px' }}>
        <IconShield size={30} />
      </div>
      <h2 style={{ 'font-size': 20, 'margin-bottom': 8 }}>审核台仅对审核员开放</h2>
      <p class="muted mb-16">当前账号是讲解员角色。如需审核发布，请退出后使用审核员账号（reviewer / review123）登录。</p>
      <button class="btn btn-primary" onClick={() => navigate('/')}><IconHome size={16} /> 返回首页</button>
    </div>
  );
}

function Router() {
  const app = useApp();
  const route = useRoute();

  createEffect(() => {
    const u = app.user();
    const p = route().path;
    if (!u && p !== '/login') navigate('/login');
    if (u && p === '/login') navigate('/');
  });

  return (
    <Switch>
      <Match when={!app.user()}>
        <Login />
      </Match>
      <Match when={app.user()}>
        <Layout>
          <Switch>
            <Match when={route().path === '/'}><Home /></Match>
            <Match when={route().path === '/points'}><Points /></Match>
            <Match when={route().path.startsWith('/point/')}><PointEdit /></Match>
            <Match when={route().path.startsWith('/review')}>
              {app.user()?.role === 'reviewer' ? <Review /> : <NoRole />}
            </Match>
            <Match when={true}><Home /></Match>
          </Switch>
        </Layout>
      </Match>
    </Switch>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Router />
    </AppProvider>
  );
}

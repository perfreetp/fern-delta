// 登录页：讲解员 / 审核员双角色；提供演示账号一键填入。
import { createSignal, Show } from 'solid-js';
import { useApp } from '../store';
import { navigate } from '../lib/router';
import { IconAlert, IconShield, IconUser, IconArrowRight } from '../components/icons';

export default function Login() {
  const app = useApp();
  const [username, setUsername] = createSignal('guide');
  const [password, setPassword] = createSignal('guide123');
  const [error, setError] = createSignal('');
  const [loading, setLoading] = createSignal(false);

  async function doLogin(e) {
    e?.preventDefault();
    setError('');
    if (!username().trim() || !password()) {
      setError('请输入用户名和密码');
      return;
    }
    setLoading(true);
    try {
      const u = await app.login(username().trim(), password());
      app.pushToast('success', `欢迎回来，${u.name}（${u.role === 'reviewer' ? '审核员' : '讲解员'}）`);
      navigate(u.role === 'reviewer' ? '/review' : '/');
    } catch (e) {
      setError(e.message || '登录失败');
    } finally {
      setLoading(false);
    }
  }

  function fill(u, p, role) {
    setUsername(u);
    setPassword(p);
    setError('');
  }

  return (
    <div class="login-wrap">
      <form class="login-card" onSubmit={doLogin}>
        <div class="login-logo" style={{ background: 'linear-gradient(135deg,#2563eb,#0e7490)' }}>
          <svg width="38" height="38" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3 3 8h18L12 3Z" fill="#fff" />
            <rect x="5" y="9" width="2.4" height="9" rx="1" fill="#fff" />
            <rect x="10.8" y="9" width="2.4" height="9" rx="1" fill="#fff" />
            <rect x="16.6" y="9" width="2.4" height="9" rx="1" fill="#fff" />
            <rect x="3.5" y="18" width="17" height="2.4" rx="1" fill="#fff" />
          </svg>
        </div>
        <h1 class="login-title">展厅讲解离线工作台</h1>
        <p class="login-sub">点位描述与多语种讲解词 · 离线编辑 · 同步队列 · 审核发布</p>

        <Show when={error()} fallback={null}>
          <div class="login-error"><IconAlert size={16} /><span>{error()}</span></div>
        </Show>

        <div class="field">
          <label class="field-label" for="username">用户名</label>
          <input
            id="username"
            class="input"
            value={username()}
            onInput={(e) => setUsername(e.currentTarget.value)}
            autocomplete="username"
            placeholder="guide / reviewer"
          />
        </div>
        <div class="field">
          <label class="field-label" for="password">密码</label>
          <input
            id="password"
            class="input"
            type="password"
            value={password()}
            onInput={(e) => setPassword(e.currentTarget.value)}
            autocomplete="current-password"
            placeholder="请输入密码"
          />
        </div>

        <button class="btn btn-primary btn-block" type="submit" disabled={loading()}>
          {loading() ? <span class="spinner" /> : <IconArrowRight size={17} />}
          {loading() ? '登录中…' : '登录'}
        </button>

        <div class="demo-accounts">
          <button type="button" class="demo-btn" onClick={() => fill('guide', 'guide123', 'guide')}>
            <span class="avatar guide" style={{ width: 34, height: 34 }}><IconUser size={17} /></span>
            <span>
              <span class="who">讲解员 · 林晓</span><br />
              <span class="cred">guide / guide123 — 编辑点位与语种版本</span>
            </span>
          </button>
          <button type="button" class="demo-btn" onClick={() => fill('guide2', 'guide123', 'guide')}>
            <span class="avatar guide" style={{ width: 34, height: 34, background: 'linear-gradient(135deg,#0d9488,#0891b2)' }}><IconUser size={17} /></span>
            <span>
              <span class="who">讲解员 · 王悦（用于制造“两边都改”的冲突）</span><br />
              <span class="cred">guide2 / guide123</span>
            </span>
          </button>
          <button type="button" class="demo-btn" onClick={() => fill('reviewer', 'review123', 'reviewer')}>
            <span class="avatar reviewer" style={{ width: 34, height: 34 }}><IconShield size={17} /></span>
            <span>
              <span class="who">审核员 · 陈砚</span><br />
              <span class="cred">reviewer / review123 — 发布与退回</span>
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}

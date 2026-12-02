// 冲突处理弹窗：同一点位同一语种两边都改过 → 逐字段 + 逐行对比，
// 讲解员对每个字段选择“保留服务端 / 保留我的 / 手工合并”，提交后生成以服务端版本为基准的解决操作。
import { createSignal, Show } from 'solid-js';
import { useApp } from '../store';
import { Modal } from './ui';
import { FieldDiff } from './DiffView';
import { IconAlert, IconCheck, IconDatabase, IconEdit, IconMerge } from './icons';
import { fmtDateTime } from '../lib/format';

function FieldBlock(props) {
  return (
    <div class="field-block">
      <div class="field-block-head">
        <span class="fb-name">{props.label}</span>
        <span class="chip chip-danger"><span class="dot" />{props.diffHint}</span>
        <div class="choice-seg" role="group" aria-label={`${props.label}取舍`}>
          <button type="button" classList={{ active: props.choice() === 'server' }} onClick={() => props.setChoice('server')} title="采用服务端最新内容">
            <IconDatabase size={14} /> 保留服务端
          </button>
          <button type="button" classList={{ active: props.choice() === 'mine' }} onClick={() => props.setChoice('mine')} title="采用我离线修改的内容">
            <IconEdit size={14} /> 保留我的
          </button>
          <button type="button" classList={{ active: props.choice() === 'merge' }} onClick={() => props.setChoice('merge')} title="手动合并两边内容">
            <IconMerge size={14} /> 手工合并
          </button>
        </div>
      </div>

      <div style={{ padding: '12px 15px 0' }}>
        <div style={{ 'max-height': props.compact ? '240px' : '340px', overflow: 'auto', 'border-radius': '10px' }}>
          <FieldDiff oldText={props.serverText} newText={props.mineText} oldLabel="服务端最新" newLabel="我的本地版本" />
        </div>
      </div>

      <Show when={props.choice() === 'merge'}>
        <div class="merge-editor">
          <div class="merge-quick">
            <span class="tiny muted" style={{ 'align-self': 'center' }}>合并编辑（整合两边文字）：</span>
            <button type="button" class="btn btn-xs btn-ghost" onClick={() => props.setMergeText(props.serverText)}>
              <IconDatabase size={13} /> 填入服务端
            </button>
            <button type="button" class="btn btn-xs btn-ghost" onClick={() => props.setMergeText(props.mineText)}>
              <IconEdit size={13} /> 填入我的
            </button>
          </div>
          <textarea class="textarea" value={props.mergeText()} onInput={(e) => props.setMergeText(e.currentTarget.value)} spellcheck={false} />
          <div class="char-count">{props.mergeText().length} 字</div>
        </div>
      </Show>
    </div>
  );
}

function ConflictForm() {
  const app = useApp();
  // 每次弹窗打开都会重新挂载（Modal 内 Show 关闭即卸载），信号初始值安全。
  const op = () => app.ops().find((o) => o.opId === app.conflictOpId());
  const record = op();
  const server = record?.conflict?.server || { title: '', body: '', version: '?' };

  const [titleChoice, setTitleChoice] = createSignal('mine');
  const [bodyChoice, setBodyChoice] = createSignal('mine');
  const [titleMerge, setTitleMerge] = createSignal(server.title || '');
  const [bodyMerge, setBodyMerge] = createSignal(server.body || '');
  const [submitting, setSubmitting] = createSignal(false);

  const finalTitle = () => {
    const c = titleChoice();
    if (c === 'server') return server.title || '';
    if (c === 'mine') return record?.title || '';
    return titleMerge() || '';
  };
  const finalBody = () => {
    const c = bodyChoice();
    if (c === 'server') return server.body || '';
    if (c === 'mine') return record?.body || '';
    return bodyMerge() || '';
  };

  async function submit(allServer = false) {
    if (!record) {
      app.pushToast('error', '冲突记录已不存在，请刷新队列');
      app.closeConflict();
      return;
    }
    const ft = allServer ? server.title : finalTitle();
    const fb = allServer ? server.body : finalBody();
    if (!ft.trim() || !fb.trim()) {
      app.pushToast('error', '标题和正文都不能为空');
      return;
    }
    setSubmitting(true);
    try {
      app.resolveConflict(record, ft, fb, allServer ? 'server' : 'merge');
    } catch (e) {
      app.pushToast('error', '提交合并失败：' + (e.message || e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div class="conflict-intro">
        <IconAlert size={17} />
        <div>
          <b>同一个点位的{record?.langName || record?.lang}讲解词，两边都做了修改。</b>
          <div class="small" style={{ 'margin-top': '3px' }}>
            服务端当前为 v{server.version}；你的改动基于 v{record?.baseVersion}，于 {fmtDateTime(record?.createdAt)} 保存在本机。
            请逐字段对比后选择保留哪一侧，或手工合并。<b>未处理完的冲突会一直标红，系统不会静默覆盖任何一方。</b>
          </div>
        </div>
      </div>

      <FieldBlock
        label="点位标题"
        compact
        serverText={server.title}
        mineText={record?.title || ''}
        diffHint="标题不一致"
        choice={titleChoice}
        setChoice={setTitleChoice}
        mergeText={titleMerge}
        setMergeText={setTitleMerge}
      />
      <FieldBlock
        label="讲解词正文"
        serverText={server.body}
        mineText={record?.body || ''}
        diffHint="正文存在差异"
        choice={bodyChoice}
        setChoice={setBodyChoice}
        mergeText={bodyMerge}
        setMergeText={setBodyMerge}
      />

      <div class="small muted">
        提交后会生成一条以服务端 v{server.version} 为基准的解决操作，按队列顺序幂等重放；若选择“全部保留服务端”，则仅关闭冲突、不产生新版本。
      </div>

      <div class="conflict-footer-bar">
        <span class="tiny muted" style={{ display: 'inline-flex', 'align-items': 'center', gap: 6 }}>
          <IconAlert size={14} /> 冲突条目处理完成前保持红色标记
        </span>
        <span style={{ flex: 1 }} />
        <button type="button" class="btn btn-ghost" onClick={() => submit(true)} disabled={submitting()}>
          <IconDatabase size={16} /> 全部保留服务端
        </button>
        <button type="button" class="btn btn-primary" onClick={() => submit(false)} disabled={submitting()}>
          {submitting() ? <span class="spinner" /> : <IconCheck size={16} />}
          提交合并选择
        </button>
      </div>
    </div>
  );
}

export default function ConflictModal() {
  const app = useApp();
  const op = () => app.ops().find((o) => o.opId === app.conflictOpId());
  const open = () => Boolean(op() && op().status === 'conflict');

  return (
    <Modal
      open={open()}
      size="lg"
      title="讲解内容冲突 · 逐条对比合并"
      sub={op() ? `${op().pointTitle || `点位 ${op().pointId}`} · ${op().langName || op().lang}` : ''}
      onClose={app.closeConflict}
    >
      <Show when={open()}>{() => <ConflictForm />}</Show>
    </Modal>
  );
}

// 逐条对比视图：基于 LCS 的左右对齐行；冲突弹窗与审核详情共用。
import { For, Show } from 'solid-js';
import { diffRows } from '../lib/diff';

export function DiffView(props) {
  const rows = () => diffRows(props.oldText || '', props.newText || '');
  const oldLabel = () => props.oldLabel || '服务端 / 已发布';
  const newLabel = () => props.newLabel || '我的修改';

  return (
    <div class="diff-grid" style={props.compact ? { 'font-size': '12.5px' } : undefined}>
      <div class="diff-col server">
        <div class="diff-col-head">{oldLabel()}</div>
        <div>
          <For each={rows()}>
            {(r, idx) => (
              <Show when={r.kind !== 'add'}>
                <div class={`diff-line kind-${r.kind === 'change' ? 'change' : r.kind}`}>
                  <span class="ln">{idx() + 1}</span>
                  <span class="tx">{r.left || ' '}</span>
                </div>
              </Show>
            )}
          </For>
        </div>
      </div>
      <div class="diff-col mine">
        <div class="diff-col-head">{newLabel()}</div>
        <div>
          <For each={rows()}>
            {(r, idx) => (
              <Show when={r.kind !== 'del'}>
                <div class={`diff-line kind-${r.kind === 'change' ? 'change' : r.kind}`}>
                  <span class="ln">{idx() + 1}</span>
                  <span class="tx">{r.right || ' '}</span>
                </div>
              </Show>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}

// 单字段的双栏对照（标题等单行也适用），带行号对齐
export function FieldDiff(props) {
  const rows = () => diffRows(props.oldText || '', props.newText || '');
  return (
    <div class="diff-grid" style={{ 'border': '1px solid var(--border)', 'border-radius': '10px', overflow: 'hidden' }}>
      <div class="diff-col server">
        <div class="diff-col-head">{props.oldLabel || '服务端最新'}</div>
        <For each={rows()}>
          {(r) => (
            <Show when={r.kind !== 'add'}>
              <div class={`diff-line kind-${r.kind === 'change' ? 'change' : r.kind}`}><span class="tx">{r.left || ' '}</span></div>
            </Show>
          )}
        </For>
      </div>
      <div class="diff-col mine">
        <div class="diff-col-head">{props.newLabel || '我的版本'}</div>
        <For each={rows()}>
          {(r) => (
            <Show when={r.kind !== 'del'}>
              <div class={`diff-line kind-${r.kind === 'change' ? 'change' : r.kind}`}><span class="tx">{r.right || ' '}</span></div>
            </Show>
          )}
        </For>
      </div>
    </div>
  );
}

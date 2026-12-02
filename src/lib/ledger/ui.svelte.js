/**
 * 跨组件 UI 状态（Svelte 5 runes 单例）。
 * - selection: 网格选区，坐标为“筛选后行下标 / 可见列下标”
 * - drawerRowId: 详情侧栏当前行
 * - toasts: 轻量提示
 * - confirm: 自定义确认对话框
 */

class UiState {
  /** @type {{ar:number, ac:number, fr:number, fc:number}} 锚点(按下起点)与焦点(拖动/Shift) */
  selection = $state({ ar: 0, ac: 0, fr: 0, fc: 0 });
  drawerRowId = $state(null);
  toasts = $state([]);
  confirmState = $state(null);
  /** 列设置弹层开关 */
  columnsPanelOpen = $state(false);
  /** 导入/导出菜单开关 */
  exportMenuOpen = $state(false);
  /** Grid 实际渲染的行数（虚拟窗口大小），供状态栏显示 */
  renderedRows = $state(0);
  /** 网格挂载后由 Grid 注册的“滚动到单元格”函数，供工具栏等外部触发 */
  revealHandler = null;

  setSelection(ar, ac, fr = ar, fc = ac) {
    this.selection.ar = ar;
    this.selection.ac = ac;
    this.selection.fr = fr;
    this.selection.fc = fc;
  }

  /** 归一化选区矩形 */
  get rect() {
    const s = this.selection;
    return {
      r0: Math.min(s.ar, s.fr),
      r1: Math.max(s.ar, s.fr),
      c0: Math.min(s.ac, s.fc),
      c1: Math.max(s.ac, s.fc)
    };
  }

  get activeCell() {
    // 活动单元格 = 锚点（Excel 行为：拖动后带粗边框的是起点）
    return { r: this.selection.ar, c: this.selection.ac };
  }

  openDrawer(rowId) {
    this.drawerRowId = rowId;
  }

  closeDrawer() {
    this.drawerRowId = null;
  }

  toast(message, type = 'info', ttl = 2600) {
    const id = `t${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.toasts.push({ id, message, type });
    if (ttl > 0) {
      setTimeout(() => this.dismissToast(id), ttl);
    }
    return id;
  }

  dismissToast(id) {
    const i = this.toasts.findIndex((t) => t.id === id);
    if (i >= 0) this.toasts.splice(i, 1);
  }

  askConfirm({ title = '确认操作', message = '', confirmText = '确定', cancelText = '取消', danger = false }) {
    return new Promise((resolve) => {
      this.confirmState = { title, message, confirmText, cancelText, danger, resolve };
    });
  }

  resolveConfirm(ok) {
    const c = this.confirmState;
    this.confirmState = null;
    if (c) c.resolve(ok);
  }
}

export const ui = new UiState();

/**
 * 撤销/重做栈。
 * 与滚动位置完全分离：栈中只保存数据/列配置命令，绝不保存 scrollTop/scrollLeft。
 *
 * 覆盖三类操作：
 *  1. 单元格编辑   CellEditCommand
 *  2. 粘贴/批量清除 BatchCellCommand（一次粘贴 = 一个历史条目）
 *  3. 列宽调整     ResizeCommand（一次拖拽 = 一个历史条目）
 * 另附列隐藏/锁定的 ColumnMetaCommand。
 */
import { store } from './store.svelte.js';

class HistoryStack {
  /** @type {Array<{label:string, redo:()=>void, undo:()=>void}>} */
  undoStack = [];
  redoStack = [];
  undoDepth = $state(0);
  redoDepth = $state(0);
  /** 最近一次操作标签，供工具栏 title 提示 */
  lastLabel = $state('');
  nextUndoLabel = $state('');
  nextRedoLabel = $state('');

  _sync() {
    this.undoDepth = this.undoStack.length;
    this.redoDepth = this.redoStack.length;
    this.nextUndoLabel = this.undoStack.length ? this.undoStack[this.undoStack.length - 1].label : '';
    this.nextRedoLabel = this.redoStack.length ? this.redoStack[this.redoStack.length - 1].label : '';
  }

  /**
   * 记录并立即执行命令（命令的 redo 负责应用新值）。
   * 对于“变更已实时生效”的操作（如拖拽列宽），命令的 redo 幂等即可。
   */
  push(cmd) {
    this.undoStack.push(cmd);
    this.redoStack.length = 0;
    this.lastLabel = cmd.label;
    this._sync();
    cmd.redo();
  }

  /** 仅记录（变更已通过别的路径应用时使用） */
  record(cmd) {
    this.undoStack.push(cmd);
    this.redoStack.length = 0;
    this.lastLabel = cmd.label;
    this._sync();
  }

  undo() {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    cmd.undo();
    this.redoStack.push(cmd);
    this.lastLabel = `已撤销：${cmd.label}`;
    this._sync();
    return cmd;
  }

  redo() {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    cmd.redo();
    this.undoStack.push(cmd);
    this.lastLabel = `已重做：${cmd.label}`;
    this._sync();
    return cmd;
  }

  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this._sync();
  }
}

export const history = new HistoryStack();

/* ---------------- 命令定义 ---------------- */

/** 单个单元格编辑 */
export class CellEditCommand {
  constructor(rowId, key, oldValue, newValue, label = '编辑单元格') {
    this.label = label;
    this.rowId = rowId;
    this.key = key;
    this.oldValue = oldValue;
    this.newValue = newValue;
  }
  redo() {
    store.setCellValue(this.rowId, this.key, this.newValue, { fromHistory: true });
  }
  undo() {
    store.setCellValue(this.rowId, this.key, this.oldValue, { fromHistory: true });
  }
}

/**
 * 批量单元格变更（粘贴 / 清除）。
 * @param {Array<{rowId:string,key:string,old:*,new:*}>} changes
 */
export class BatchCellCommand {
  constructor(changes, label = '粘贴') {
    this.label = label;
    this.changes = changes;
  }
  redo() {
    store.applyCellChanges(this.changes.map((c) => ({ rowId: c.rowId, key: c.key, value: c.new })), { fromHistory: true });
  }
  undo() {
    store.applyCellChanges(this.changes.map((c) => ({ rowId: c.rowId, key: c.key, value: c.old })), { fromHistory: true });
  }
}

/** 列宽调整（一次拖拽一条） */
export class ResizeCommand {
  constructor(key, oldWidth, newWidth) {
    this.label = `调整列宽：${store.columnTitle(key)}`;
    this.key = key;
    this.oldWidth = oldWidth;
    this.newWidth = newWidth;
  }
  redo() {
    store.setColumnWidth(this.key, this.newWidth, { fromHistory: true });
  }
  undo() {
    store.setColumnWidth(this.key, this.oldWidth, { fromHistory: true });
  }
}

/** 列隐藏 / 锁定切换 */
export class ColumnMetaCommand {
  constructor(key, patch, oldPatch) {
    const action = patch.hidden !== undefined ? (patch.hidden ? '隐藏列' : '显示列') : '锁定列';
    this.label = `${action}：${store.columnTitle(key)}`;
    this.key = key;
    this.patch = patch;
    this.oldPatch = oldPatch;
  }
  redo() {
    store.updateColumnMeta(this.key, this.patch, { fromHistory: true });
  }
  undo() {
    store.updateColumnMeta(this.key, this.oldPatch, { fromHistory: true });
  }
}

// 自定义块的 ProseMirror NodeView：每个块挂载一个 Vue 3 应用（BlockHost）
// Vue 负责块内表单与交互，PM 负责文档结构、历史、选区与事务。
import { createApp, reactive } from 'vue'
import BlockHost from '../components/BlockHost.vue'

export function createBlockNodeView(type, core) {
  return (node, view) => {
    const dom = document.createElement('div')
    dom.className = `fl-node fl-node--${type}`
    dom.dataset.blockId = node.attrs.blockId
    dom.dataset.blockType = type

    const mountEl = document.createElement('div')
    mountEl.className = 'fl-node-mount'
    dom.appendChild(mountEl)

    // 与 PM node.attrs 双向同步的响应式副本
    const blockAttrs = reactive({ ...node.attrs })

    const app = createApp(BlockHost, {
      type,
      blockAttrs,
      blockId: node.attrs.blockId,
      mode: core.mode,
      annMap: core.annMap,
      controller: core.controller,
    })
    app.mount(mountEl)

    return {
      dom,
      update(nextNode) {
        if (nextNode.type !== node.type) return false
        node = nextNode
        Object.assign(blockAttrs, nextNode.attrs)
        dom.dataset.blockId = nextNode.attrs.blockId
        return true
      },
      selectNode() {
        dom.classList.add('is-node-selected')
      },
      deselectNode() {
        dom.classList.remove('is-node-selected')
      },
      destroy() {
        app.unmount()
      },
      // 表单控件 / 弹层内部事件交给 Vue，PM 不干预（避免抢走输入焦点与按键）
      stopEvent(event) {
        const t = event.target
        // 仅表单控件 / 按钮 / 链接 / 下拉与灯箱内部事件交给 Vue；
        // 卡片空白区域返回 false，让 PM 正常处理块选择（NodeSelection）
        return !!(t && t.closest && t.closest(
          'input,textarea,select,button,a,label,.sp-search-dropdown,.lightbox',
        ))
      },
      // Vue 自行管理块内 DOM，PM 的 mutation observer 不要回写
      ignoreMutation() {
        return true
      },
    }
  }
}

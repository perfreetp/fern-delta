/* 病理会诊报告 · 导出页面运行时（零依赖 vanilla JS，与搭建器 React 渲染同构）
 * 读取 <script id="report-payload" type="application/json"> 中的
 * { templateName, nodes, data, bindings } 并渲染到 #report-root。
 */
(function () {
  'use strict'

  var payloadEl = document.getElementById('report-payload')
  var root = document.getElementById('report-root')
  if (!payloadEl || !root) return
  var payload
  try {
    payload = JSON.parse(payloadEl.textContent)
  } catch (e) {
    root.innerHTML = '<p style="color:#b91c1c">导出数据解析失败：' + e.message + '</p>'
    return
  }

  var data = payload.data || {}

  function getPath(obj, path) {
    if (!path) return undefined
    return String(path).split('.').reduce(function (cur, key) {
      if (cur == null || typeof cur !== 'object') return undefined
      return cur[key]
    }, obj)
  }

  function resolveText(binding, fallback) {
    if (binding == null) return fallback == null ? '' : String(fallback)
    var path = typeof binding === 'string' ? binding : binding.path
    var format = typeof binding === 'object' ? binding.format : undefined
    var raw = getPath(data, path)
    var value = raw == null ? '' : String(raw)
    if (format) return format.replace(/\{value\}/g, value)
    return value || (fallback == null ? '' : String(fallback))
  }

  function resolveArray(binding, fallback) {
    if (binding) {
      var path = typeof binding === 'string' ? binding : binding.path
      var raw = getPath(data, path)
      if (Array.isArray(raw) && raw.length) return raw
    }
    return Array.isArray(fallback) ? fallback : []
  }

  function evalCondition(c) {
    var raw = getPath(data, c.field)
    var s = raw == null ? '' : Array.isArray(raw) ? '[' + raw.length + '项]' : String(raw)
    var v = c.value == null ? '' : String(c.value)
    switch (c.op) {
      case 'equals': return s === v
      case 'notEquals': return s !== v
      case 'contains': return s.indexOf(v) >= 0
      case 'notContains': return s.indexOf(v) < 0
      case 'gt': { var a = Number(raw), b = Number(v); return isFinite(a) && isFinite(b) ? a > b : s > v }
      case 'lt': { var a2 = Number(raw), b2 = Number(v); return isFinite(a2) && isFinite(b2) ? a2 < b2 : s < v }
      case 'exists': return raw != null && raw !== '' && s !== ''
      case 'empty': return s === ''
    }
    return true
  }

  function conditionsVisible(conds) {
    if (!conds || !conds.length) return true
    return conds.every(evalCondition)
  }

  function h(tag, attrs, children) {
    var el = document.createElement(tag)
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var val = attrs[k]
        if (val == null || val === false) return
        if (k === 'style' && typeof val === 'object') {
          Object.keys(val).forEach(function (sk) {
            if (val[sk] != null && val[sk] !== '') el.style[sk] = val[sk]
          })
        } else if (k === 'className') {
          el.className = val
        } else if (k === 'text') {
          el.textContent = val
        } else if (k.slice(0, 5) === 'data-') {
          el.setAttribute(k, val)
        } else {
          el.setAttribute(k, val)
        }
      })
    }
    if (children != null) {
      (Array.isArray(children) ? children : [children]).forEach(function (ch) {
        if (ch == null || ch === false) return
        if (typeof ch === 'string' || typeof ch === 'number') el.appendChild(document.createTextNode(String(ch)))
        else el.appendChild(ch)
      })
    }
    return el
  }

  function spacing(p) {
    return {
      marginTop: (p.marginTop != null ? p.marginTop : 0) + 'px',
      marginBottom: (p.marginBottom != null ? p.marginBottom : 0) + 'px'
    }
  }

  function alignOf(p, dft) {
    return { textAlign: p.align || dft || 'left' }
  }

  function tagClass(result) {
    var neg = /阴性|－|-/.test(result) && !/阳性/.test(result)
    return 'rp-tag' + (neg ? ' neg' : '')
  }

  function imagePlaceholder(label) {
    var wrap = h('div', { className: 'rp-slide__placeholder' }, [
      h('svg', { viewBox: '0 0 24 24', width: '34', height: '34', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6' }, [
        h('rect', { x: '3', y: '4', width: '18', height: '16', rx: '2' }),
        h('circle', { cx: '8.5', cy: '9.5', r: '1.5' }),
        h('path', { d: 'M21 16l-5-5L5 20' })
      ]),
      h('span', { text: label || '切片图片' })
    ])
    return wrap
  }

  function renderNode(node) {
    if (!conditionsVisible(node.visibleWhen)) return null
    var p = node.props || {}
    var b = node.bindings || {}

    switch (node.type) {
      case 'title':
        return h('h1', {
          className: 'rp-title',
          style: Object.assign(spacing(p), alignOf(p, 'left'), {
            fontSize: (p.fontSize || 22) + 'px',
            fontWeight: String(p.fontWeight || 700),
            color: p.color || '#0f2f4d',
            lineHeight: String(p.lineHeight || 1.4)
          }),
          text: resolveText(b.text, p.text || '标题')
        })

      case 'paragraph':
        return h('p', {
          className: 'rp-paragraph',
          style: Object.assign(spacing(p), alignOf(p, 'justify'), {
            fontSize: (p.fontSize || 14) + 'px',
            fontWeight: String(p.fontWeight || 400),
            color: p.color || '#1f2937',
            lineHeight: String(p.lineHeight || 1.9)
          }),
          text: resolveText(b.text, p.text)
        })

      case 'diagnosis': {
        var label = resolveText(b.label, p.label || '病理诊断结论')
        var text = resolveText(b.text, p.text)
        return h('div', { className: 'rp-diagnosis', style: spacing(p) }, [
          h('div', { className: 'rp-diagnosis__label', style: { fontSize: ((p.fontSize || 15) + 1) + 'px' }, text: label }),
          h('p', {
            className: 'rp-diagnosis__text',
            style: Object.assign(alignOf(p, 'left'), {
              fontSize: (p.fontSize || 15) + 'px',
              fontWeight: String(p.fontWeight || 600),
              color: p.color || '#7f1d1d',
              lineHeight: String(p.lineHeight || 1.9)
            }),
            text: text
          })
        ])
      }

      case 'ihc-table': {
        var rows = resolveArray(b.rows, p.rows || [])
        var caption = resolveText(b.caption, p.caption)
        var tableChildren = []
        if (caption) tableChildren.push(h('div', { className: 'rp-ihc__caption' }, [document.createTextNode(caption)]))
        var thead = h('thead', {}, h('tr', {}, [
          h('th', { style: { width: '22%' }, text: '标志物' }),
          h('th', { style: { width: '34%' }, text: '表达结果' }),
          h('th', { style: { width: '24%' }, text: '阳性定位' }),
          h('th', { style: { width: '20%' }, text: '强度' })
        ]))
        var tbodyRows
        if (!rows.length) {
          tbodyRows = h('tr', {}, h('td', { colSpan: '4', style: { textAlign: 'center', color: '#94a3b8', padding: '22px' }, text: '暂无免疫组化数据（绑定 ihcResults 字段）' }))
        } else {
          tbodyRows = rows.map(function (r) {
            return h('tr', {}, [
              h('td', { className: 'rp-marker', text: r.marker }),
              h('td', {}, h('span', { className: tagClass(r.result), text: r.result })),
              h('td', { text: r.location || '—' }),
              h('td', { text: r.intensity || '—' })
            ])
          })
        }
        return h('div', { className: 'rp-ihc', style: Object.assign(spacing(p), { fontSize: (p.fontSize || 13) + 'px' }) },
          tableChildren.concat([h('table', {}, [thead, h('tbody', {}, tbodyRows)])]))
      }

      case 'image-grid': {
        var imgs = resolveArray(b.images, p.images || [])
        var cap = resolveText(b.caption, p.caption)
        var cols = Math.min(6, Math.max(1, p.columns || 2))
        var gap = p.gap != null ? p.gap : 12
        var head = []
        if (cap) head.push(h('div', { className: 'rp-images__caption', style: { fontSize: ((p.fontSize || 12) + 2) + 'px' }, text: cap + '（' + imgs.length + ' 张）' }))
        var grid = h('div', {
          className: 'rp-images__grid',
          style: { gridTemplateColumns: 'repeat(' + cols + ', minmax(0, 1fr))', gap: gap + 'px' }
        })
        var cards
        if (!imgs.length) {
          cards = Array.from({ length: cols }).map(function (_, i) {
            return h('figure', { className: 'rp-slide' }, [
              h('div', { className: 'rp-slide__imgwrap' }, imagePlaceholder('切片 ' + (i + 1)))
            ])
          })
        } else {
          cards = imgs.map(function (img, i) {
            var wrap = h('div', { className: 'rp-slide__imgwrap' })
            if (img.url) wrap.appendChild(h('img', { src: img.url, alt: img.caption || ('切片 ' + (i + 1)) }))
            else wrap.appendChild(imagePlaceholder(img.caption || ('切片 ' + (i + 1))))
            var figCap = h('figcaption', { className: 'rp-slide__cap' }, [
              h('span', { text: img.caption || ('切片 ' + (i + 1)) }),
              img.magnification ? h('span', { className: 'rp-slide__mag', text: img.magnification }) : null
            ])
            return h('figure', { className: 'rp-slide' }, [wrap, figCap])
          })
        }
        cards.forEach(function (c) { grid.appendChild(c) })
        return h('div', { className: 'rp-images', style: spacing(p) }, head.concat([grid]))
      }

      case 'signature': {
        var name = resolveText(b.text, p.text)
        var title = resolveText(b.title, p.title)
        var date = resolveText(b.date, p.date)
        var sigUrl = typeof p.signature === 'string' ? p.signature : ''
        if (b.signature) {
          var sp = typeof b.signature === 'string' ? b.signature : b.signature.path
          var rawSig = getPath(data, sp)
          if (typeof rawSig === 'string' && rawSig) sigUrl = rawSig
        }
        var align = p.align || 'right'
        var kids = []
        if (p.showSignatureImage !== false) {
          if (sigUrl) kids.push(h('img', { className: 'rp-signature__img', src: sigUrl, alt: '签名' }))
          else kids.push(h('div', { className: 'rp-signature__img--placeholder', text: '签名图片（绑定 pathologist.signature）' }))
        }
        if (name) kids.push(h('p', { className: 'rp-signature__line', style: { fontWeight: '600' }, text: name + (title ? '　' + title : '') }))
        if (date) kids.push(h('p', { className: 'rp-signature__line rp-signature__date', text: '报告日期：' + date }))
        return h('div', {
          className: 'rp-signature',
          style: Object.assign(spacing(p), {
            alignItems: align === 'left' ? 'flex-start' : align === 'center' ? 'center' : 'flex-end',
            fontSize: (p.fontSize || 14) + 'px',
            color: p.color || '#1f2937',
            lineHeight: String(p.lineHeight || 2)
          })
        }, kids)
      }

      case 'container': {
        var ccols = Math.min(6, Math.max(1, p.columns || 1))
        var cgap = p.gap != null ? p.gap : 16
        var cpad = p.padding || 0
        var bg = p.bg || 'transparent'
        var radius = p.radius || 0
        var container = h('div', {
          className: 'rp-container ' + (ccols > 1 ? 'rp-container--grid' : 'rp-container--stack'),
          style: Object.assign(spacing(p), {
            gridTemplateColumns: ccols > 1 ? 'repeat(' + ccols + ', minmax(0, 1fr))' : undefined,
            gap: cgap + 'px',
            padding: cpad ? cpad + 'px' : undefined,
            background: bg && bg !== 'transparent' ? bg : undefined,
            borderRadius: radius ? radius + 'px' : undefined,
            border: bg && bg !== '#ffffff' && bg !== 'transparent' ? '1px solid #e2e8f0' : 'none'
          })
        })
        ;(node.children || []).forEach(function (child) {
          var rendered = renderNode(child)
          if (rendered) container.appendChild(rendered)
        })
        return container
      }
    }
    return null
  }

  var report = h('div', { className: 'rp-report' })
  ;(payload.nodes || []).forEach(function (node) {
    var rendered = renderNode(node)
    if (rendered) report.appendChild(rendered)
  })
  var paper = h('div', { className: 'rp-paper' }, [report])
  root.appendChild(paper)

  // 导出元信息（页面底部极淡的来源标记，打印时隐藏）
  if (payload.templateName) {
    var meta = h('div', {
      style: 'max-width:820px;margin:18px auto 0;text-align:center;color:#94a3b8;font-size:11px;font-family:sans-serif'
    }, [
      document.createTextNode('本页面由病理会诊报告低代码搭建器导出 · 模板：' + payload.templateName +
        ' · 绑定清单见同目录 bindings.json / bindings.md')
    ])
    root.appendChild(meta)
  }
})()

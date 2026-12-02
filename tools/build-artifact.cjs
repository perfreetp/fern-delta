// 把 index.html 打包成 Artifact 发布用的片段文件 artifact.html（库与 sim.js 全部内联），
// 同时生成 tools/artifact-preview.html（标准文档骨架包裹，供 puppeteer 验证内联产物）。
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const title = html.match(/<title>([\s\S]*?)<\/title>/)[1];
const iconLink = (html.match(/<link rel="icon"[^>]*>/) || [''])[0];
const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
let bodyInner = html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1];

function inlineScript(rel) {
  let code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  // 防止库代码中出现 </script> 提前闭合内联脚本
  code = code.replace(/<\/script/gi, '<\\/script');
  return '<script>\n/* === inlined ' + rel + ' === */\n' + code + '\n<\/script>';
}

const replacements = [
  ['<script src="vendor/pixi.min.js"></script>', 'vendor/pixi.min.js'],
  ['<script src="vendor/pixi-viewport.umd.js"></script>', 'vendor/pixi-viewport.umd.js'],
  ['<script src="sim.js"></script>', 'sim.js'],
];
for (const [from, rel] of replacements) {
  if (!bodyInner.includes(from)) throw new Error('missing script tag: ' + from);
  // 用函数返回替换内容，避免内联代码中的 $& / $1 等被当作 replace 替换模式
  bodyInner = bodyInner.replace(from, () => inlineScript(rel));
}
if (/<script src=/.test(bodyInner)) throw new Error('external script remains');

// Artifact 契约片段：<title>/<style> 置顶，其余为 body 内容（发布器会包裹骨架）
const fragment = [
  '<title>' + title + '</title>',
  iconLink,
  '<style>' + css + '</style>',
  bodyInner.trim(),
  '',
].join('\n');
fs.writeFileSync(path.join(ROOT, 'artifact.html'), fragment, 'utf8');

// 本地验证用：标准 doctype 骨架（模拟发布器包裹后的标准模式）
const preview = [
  '<!DOCTYPE html>',
  '<html lang="zh-CN">',
  '<head><meta charset="UTF-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
  '<title>' + title + '</title>',
  iconLink,
  '<style>' + css + '</style>',
  '</head><body>',
  bodyInner.trim(),
  '</body></html>',
  '',
].join('\n');
fs.writeFileSync(path.join(__dirname, 'artifact-preview.html'), preview, 'utf8');

console.log('artifact.html', (fs.statSync(path.join(ROOT, 'artifact.html')).size / 1024).toFixed(0) + ' KB');
console.log('artifact-preview.html', (fs.statSync(path.join(__dirname, 'artifact-preview.html')).size / 1024).toFixed(0) + ' KB');

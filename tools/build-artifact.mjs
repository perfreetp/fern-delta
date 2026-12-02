/* 构建 Artifact 用的单文件页面：node tools/build-artifact.mjs
 * 读取 index.html / css / js / 本地 Fabric，内联打包为 dist/observer.html
 * （产物为页面片段：<title>+<style>+标记+脚本，由 Artifact 发布器包裹骨架）。 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const safeInline = (js) => js.replace(/<\/script>/gi, '<\\/script>');

const index = read('index.html');
const css = read('css/app.css');
const fabric = read('assets/fabric.min.js');
const appFiles = ['js/motion-data.js', 'js/skeleton.js', 'js/stage-view.js', 'js/inspector.js', 'js/app.js'];
const appJs = appFiles.map(f => `<!-- ${f} -->\n<script>\n${safeInline(read(f))}\n</script>`).join('\n');

// 提取 <body> 中、Fabric 脚本引用之前的页面标记（即 .app 主结构）
const bodyMatch = index.match(/<body[^>]*>([\s\S]*?)<!-- Fabric\.js/);
if (!bodyMatch) throw new Error('无法从 index.html 提取 body 标记');
const markup = bodyMatch[1].trim();

const out = `<!-- 动捕重定向观察器 · 自包含 Artifact 构建（由 tools/build-artifact.mjs 生成） -->
<title>动捕重定向观察器</title>
<style>
${css}
</style>
${markup}
<script>
${safeInline(fabric)}
</script>
${appJs}
`;

mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
writeFileSync(path.join(ROOT, 'dist', 'observer.html'), out, 'utf8');
console.log('dist/observer.html built:', (Buffer.byteLength(out) / 1024).toFixed(1), 'KB');

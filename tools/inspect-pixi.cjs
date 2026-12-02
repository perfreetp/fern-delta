const fs = require('fs');
const vp = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi-viewport.umd.js', 'utf8');
let i = vp.indexOf('toWorld(');
console.log('--- vp toWorld impl ---');
console.log(vp.slice(i - 40, i + 500).replace(/\s+/g, ' '));

const px = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi.min.js', 'utf8');
for (const name of ['CanvasSource', 'class BlurFilter', 'BlurFilter=', 'ScaleMode', 'NEAREST', 'class Graphics', 'CanvasTexture']) {
  console.log(name, '=>', px.split(name).length - 1);
}
// BlurFilter options hint
const b = px.indexOf('BlurFilter');
console.log('--- blur context ---');
console.log(px.slice(b, b + 300).replace(/\s+/g, ' '));
// ScaleMode export values
const sm = px.indexOf('NEAREST=');
console.log('--- scale mode ---');
console.log(px.slice(Math.max(0, sm - 200), sm + 200).replace(/\s+/g, ' '));

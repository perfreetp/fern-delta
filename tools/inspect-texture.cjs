const fs = require('fs');
const px = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi.min.js', 'utf8');
// Find CanvasSource class definition region (exported as some minified var). Search for 'canvas' resource handling with putImageData-like flags.
for (const pat of ['class extends', 'update(){', 'update() {']) {
  console.log(pat, 'count', px.split(pat).length - 1);
}
// Locate the CanvasSource implementation by searching for "CanvasSource" string usages
let i = px.indexOf('CanvasSource');
while (i >= 0 && i < px.length) {
  const ctx = px.slice(Math.max(0, i - 80), i + 120).replace(/\s+/g, ' ');
  if (ctx.includes('class') || ctx.includes('function') || ctx.includes('constructor')) {
    console.log('DEF?', i, ctx);
    break;
  }
  i = px.indexOf('CanvasSource', i + 1);
}
// Search for method that marks source dirty for canvas: look for 'source.update' patterns not possible (minified).
// Check Texture.from existence and autoDetectSource
console.log('Texture.from count', px.split('Texture.from').length - 1);
console.log('"from(" near Texture export...');
// Find BlurFilter constructor options keys
const bi = px.indexOf('BlurFilter=');
console.log(px.slice(bi, bi + 900).replace(/\s+/g, ' ').slice(0, 900));

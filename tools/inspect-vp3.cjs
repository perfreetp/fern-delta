const fs = require('fs');
const c = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi-viewport.umd.js', 'utf8');
for (const n of ['toWorld(', 'toScreen(', 'getScreenPosition', 'worldWidth', 'screenWidth', 'forceHitArea', 'disableOnContextMenu', 'stopPropagation']) {
  console.log(n, '=>', c.split(n).length - 1);
}
const i = c.indexOf('L=class');
console.log('--- Viewport class head ---');
console.log(c.slice(i, i + 1600).replace(/\s+/g, ' '));

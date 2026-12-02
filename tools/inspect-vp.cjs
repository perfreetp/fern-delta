const fs = require('fs');
const c = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi-viewport.umd.js', 'utf8');
const names = ['wheel(', 'drag(', 'pinch(', 'decelerate(', 'clampZoom(', 'clamp(', 'fit(', 'fitWidth(', 'fitHeight(', 'moveCenter(', 'setZoom(', 'zoom(', 'zoomTo(', 'getZoom', 'resize(', 'plugins', 'eventMode', 'hitArea'];
for (const n of names) {
  const count = c.split(n).length - 1;
  console.log(n, '=>', count);
}
// find Viewport class region
const idx = c.indexOf('e.Viewport=');
console.log('--- around e.Viewport= ---');
console.log(c.slice(idx, idx + 400));
// constructor signature: find 'constructor(e)' near Viewport
const ci = c.indexOf('screenWidth');
console.log('--- screenWidth context ---');
console.log(c.slice(Math.max(0, ci - 500), ci + 600).replace(/\n/g, ' '));

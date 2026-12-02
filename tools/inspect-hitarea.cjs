const fs = require('fs');
const c = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi-viewport.umd.js', 'utf8');
for (const pat of ['hitArea', 'forceHitArea']) {
  console.log('===== ' + pat + ' =====');
  let i = -1;
  let n = 0;
  while ((i = c.indexOf(pat, i + 1)) >= 0 && n < 20) {
    n++;
    console.log('@' + i + ':', c.slice(Math.max(0, i - 110), i + 130).replace(/\s+/g, ' '));
    console.log('---');
  }
}
// Check PIXI.Rectangle export in pixi bundle
const px = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi.min.js', 'utf8');
const m = px.match(/d\.Rectangle=[A-Za-z0-9_$]+/);
console.log('PIXI Rectangle export:', m ? m[0] : 'NOT FOUND');
const m2 = px.match(/Rectangle=class[^\n]{0,200}/);
console.log('Rectangle class snippet:', m2 ? m2[0].slice(0, 220) : 'n/a');

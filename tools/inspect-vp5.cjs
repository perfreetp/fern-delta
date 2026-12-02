const fs = require('fs');
const c = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi-viewport.umd.js', 'utf8');
for (const pat of ['set worldWidth', 'set worldHeight', 'get worldWidth', 'resize(e', 'resize(t', 'resize(screenWidth', 'moveCenter(', 'setZoom(']) {
  let i = c.indexOf(pat);
  console.log('PAT', JSON.stringify(pat), 'at', i);
  if (i >= 0) console.log('   ', c.slice(i, i + 260).replace(/\s+/g, ' '));
}
// animate plugin / method?
console.log('animate count', c.split('animate').length - 1);
const ai = c.indexOf('animate(');
console.log(c.slice(Math.max(0, ai - 100), ai + 300).replace(/\s+/g, ' '));

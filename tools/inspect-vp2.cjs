const fs = require('fs');
const c = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi-viewport.umd.js', 'utf8');
// Find Viewport class L definition
for (const pat of ['L=class', 'class L ', 'var L=', 'let L=']) {
  const i = c.indexOf(pat);
  console.log('PAT', JSON.stringify(pat), 'at', i);
}
const i = c.indexOf('eventMode');
console.log('--- eventMode context ---');
console.log(c.slice(Math.max(0, i - 900), i + 300).replace(/\s+/g, ' '));
// find constructor of viewport: look for 'screenWidth:' option destructuring
const j = c.indexOf('screenWidth:');
console.log('--- options destructuring ---');
console.log(c.slice(Math.max(0, j - 700), j + 500).replace(/\s+/g, ' '));

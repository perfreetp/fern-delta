const fs = require('fs');
const px = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi.min.js', 'utf8');
for (const pat of ['Jt=class', 'class Jt', 'Jt=']) {
  const i = px.indexOf(pat);
  console.log(pat, '->', i);
  if (i >= 0) console.log(px.slice(i, i + 1400).replace(/\s+/g, ' '));
}
// Texture class static from: search 'from(e)' static within Texture; find 'Texture=' export assignment
const ti = px.indexOf('d.Texture=');
console.log('d.Texture= at', ti);
if (ti >= 0) console.log(px.slice(ti - 200, ti + 200).replace(/\s+/g, ' '));

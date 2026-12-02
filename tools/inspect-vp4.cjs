const fs = require('fs');
const c = fs.readFileSync('D:/ccfb/runs/46374/workspace/vendor/pixi-viewport.umd.js', 'utf8');
// find default options object I= near Viewport
const re = /(?:var |let |const )?I=\{[^}]{0,600}\}/g;
let m;
while ((m = re.exec(c))) {
  console.log('DEFAULT I:', m[0].slice(0, 700));
  console.log('---');
}
// search 'events:' occurrences with context
for (const mm of c.matchAll(/events:/g)) {
  const s = Math.max(0, mm.index - 160);
  console.log('events@', mm.index, ':', c.slice(s, mm.index + 120).replace(/\s+/g, ' '));
  console.log('===');
}

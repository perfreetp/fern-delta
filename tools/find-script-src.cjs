const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let bodyInner = html.match(/<body[^>]*>([\s\S]*)<\/body>/)[1];
const tags = ['<script src="vendor/pixi.min.js"></script>', '<script src="vendor/pixi-viewport.umd.js"></script>', '<script src="sim.js"></script>'];
for (const t of tags) console.log('tag present:', bodyInner.includes(t), t);
// find all <script src occurrences in original body
const re = /<script[^>]*src=[^>]*>/g;
let m;
while ((m = re.exec(bodyInner))) console.log('SCRIPT TAG:', JSON.stringify(m[0]));
// check libs for the literal
for (const f of ['vendor/pixi.min.js', 'vendor/pixi-viewport.umd.js', 'sim.js']) {
  const c = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const i = c.indexOf('<script src=');
  console.log(f, 'contains <script src= at', i);
  if (i >= 0) console.log(c.slice(Math.max(0, i - 120), i + 120));
}

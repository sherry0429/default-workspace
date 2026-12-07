const fs = require('node:fs');
const path = require('node:path');
const root = process.env.DSH_INSTALL_DIR;
const base = path.join(root, '..', '..', '@deepseek-ai');
const names = process.argv.slice(2);
const out = [];
function walk(dir, depth, acc) {
  if (depth > 3) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries.slice(0, 200)) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, depth + 1, acc);
    else acc.push(p);
  }
}
for (const name of names) {
  const dir = path.join(base, name);
  const files = [];
  walk(dir, 0, files);
  out.push({ name, dir, files: files.map(f => path.relative(dir, f)) });
}
fs.writeFileSync(path.join(__dirname, 'package-files.json'), JSON.stringify(out, null, 2));

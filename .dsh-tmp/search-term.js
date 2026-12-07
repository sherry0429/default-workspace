const fs = require('node:fs');
const path = require('node:path');
const root = process.env.DSH_INSTALL_DIR;
const base = path.join(root, '..', '..', '@deepseek-ai');
const term = process.argv[2] || 'agent/created';
const out = [];
function walk(dir, depth, acc) {
  if (depth > 4) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries.slice(0, 300)) {
    if (e.name === 'node_modules' || e.name === 'lib' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, depth + 1, acc);
    else if (/\.(ts|tsx|js)$/.test(e.name)) acc.push(p);
  }
}
for (const name of fs.readdirSync(base)) {
  const dir = path.join(base, name);
  let stat;
  try { stat = fs.statSync(dir); } catch { continue; }
  if (!stat.isDirectory()) continue;
  const files = [];
  walk(dir, 0, files);
  for (const f of files) {
    let s;
    try { s = fs.statSync(f); } catch { continue; }
    if (s.size > 1024 * 1024) continue;
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      if (line.includes(term)) out.push({ pkg: name, file: path.relative(dir, f), line: i + 1, text: line.trim().slice(0, 220) });
    });
  }
}
fs.writeFileSync(path.join(__dirname, 'search-term.json'), JSON.stringify(out, null, 2));

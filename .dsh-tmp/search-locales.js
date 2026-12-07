const fs = require('node:fs');
const path = require('node:path');
const root = process.env.DSH_INSTALL_DIR;
const base = path.join(root, '..', '..', '@deepseek-ai');
const terms = process.argv.slice(2);
const out = [];
function walk(dir, depth, acc) {
  if (depth > 4) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries.slice(0, 300)) {
    if (e.name === 'node_modules' || e.name === 'lib' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, depth + 1, acc);
    else if (/\.(ts|tsx|js|json|md)$/.test(e.name)) acc.push(p);
  }
}
for (const name of fs.readdirSync(base)) {
  if (!name.startsWith('dsh-client-ui')) continue;
  const dir = path.join(base, name);
  const files = [];
  walk(dir, 0, files);
  for (const f of files) {
    let stat;
    try { stat = fs.statSync(f); } catch { continue; }
    if (stat.size > 1024 * 1024) continue;
    const text = fs.readFileSync(f, 'utf8');
    const lines = text.split(/\r?\n/);
    for (const term of terms) {
      lines.forEach((line, i) => {
        if (line.includes(term)) out.push({ pkg: name, file: path.relative(dir, f), line: i + 1, text: line.trim().slice(0, 160) });
      });
    }
  }
}
fs.writeFileSync(path.join(__dirname, 'search.json'), JSON.stringify(out, null, 2));

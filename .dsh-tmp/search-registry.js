const fs = require('node:fs');
const path = require('node:path');
const root = process.env.DSH_INSTALL_DIR;
const base = path.join(root, '..', '..', '@deepseek-ai');
const names = process.argv.slice(2);
const out = [];
function walk(dir, depth, acc) {
  if (depth > 4) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries.slice(0, 300)) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, depth + 1, acc);
    else if (/\.(ts|tsx|js|json|md)$/.test(e.name)) acc.push(p);
  }
}
for (const name of names) {
  const dir = path.join(base, name);
  const files = [];
  walk(dir, 0, files);
  for (const f of files) {
    let stat;
    try { stat = fs.statSync(f); } catch { continue; }
    if (stat.size > 1024 * 1024) continue;
    const text = fs.readFileSync(f, 'utf8');
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
      if (line.includes('workspaceRegistry') || line.includes('workspace_registry') || line.includes('workspace-registry')) {
        out.push({ pkg: name, file: path.relative(dir, f), line: i + 1, text: line.trim().slice(0, 200) });
      }
    });
  }
}
fs.writeFileSync(path.join(__dirname, 'search2.json'), JSON.stringify(out, null, 2));
